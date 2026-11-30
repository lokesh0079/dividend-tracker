/**
 * Sync Scheduler & Execution Service
 * Coordinates automated corporate dividend synchronization across registered adapters.
 * Uses MongoDB-backed distributed locks (leases) so multiple Node.js instances cannot
 * run overlapping synchronization jobs. Includes retry with exponential backoff,
 * abandoned job recovery, idempotent execution logging, and admin notifications.
 */
import DataSyncLog from '../models/DataSyncLog.js';
import adapterRegistry from '../adapters/adapterRegistry.js';
import ingestionService from './ingestionService.js';
import distributedLockService, { generateOwnerId } from './distributedLockService.js';
import notificationService from './notificationService.js';
import corporateActionsScanner from './corporateActionsScanner.js';
import officialExchangeActionsService from './officialExchangeActionsService.js';
import amfiMutualFundService from './amfiMutualFundService.js';
import MutualFund from '../models/MutualFund.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { isDatabaseConnected } from '../config/db.js';

export const SYNC_LOCK_NAME = 'dividend_sync_global';

class SyncScheduler {
  constructor() {
    this.isSyncing = false;
    this.activeJobId = null;
    this.timer = null;
    this.caPriorityTimer = null;
    this.caUniverseTimer = null;
    this.schedulerEnabled = process.env.ENABLE_AUTO_SYNC === 'true';
    this.intervalMinutes = 60;
    this.maxRetries = 2;
    this.retryDelayMs = 1000;
    this.leaseDurationMs = 5 * 60 * 1000; // 5-minute distributed lease
    this.instanceId = generateOwnerId('scheduler');
    this.lastAdapterHealth = new Map();
  }

  /**
   * Configure retry / lease parameters (useful for testing and tuning).
   */
  configure({ maxRetries, retryDelayMs, leaseDurationMs } = {}) {
    if (typeof maxRetries === 'number') this.maxRetries = maxRetries;
    if (typeof retryDelayMs === 'number') this.retryDelayMs = retryDelayMs;
    if (typeof leaseDurationMs === 'number') this.leaseDurationMs = leaseDurationMs;
  }

  /**
   * Safe crash & abandoned job recovery on startup or before acquiring an expired lease.
   * Cleans up lingering 'In_Progress' sync states whose lease has expired or server restarted.
   */
  async recoverFromInterruption() {
    if (!isDatabaseConnected()) return 0;

    try {
      const lockStatus = await distributedLockService.getLockStatus(SYNC_LOCK_NAME);
      if (lockStatus.locked) {
        // Another instance genuinely holds an active unexpired lease; do not disturb its In_Progress job
        return 0;
      }

      const stuckJobs = await DataSyncLog.find({ status: 'In_Progress' });
      if (stuckJobs.length > 0) {
        console.log(`[SyncScheduler] Recovering ${stuckJobs.length} abandoned/interrupted sync job(s)...`);
        for (const job of stuckJobs) {
          job.status = 'Failed';
          job.syncCompletedAt = new Date();
          job.errorMessage = 'Abandoned/Interrupted: Distributed lease expired or server restarted during synchronization.';
          job.logDetails = {
            ...(job.logDetails || {}),
            recoveredAt: new Date(),
            abandonedJobRecovered: true,
          };
          await job.save();
        }
      }
      return stuckJobs.length;
    } catch (err) {
      console.error('[SyncScheduler] Interruption recovery error:', err.message);
      return 0;
    } finally {
      if (process.env.UPSTOX_ANALYTICS_TOKEN && process.env.ENABLE_UPSTOX_CA_SCAN !== 'false') {
        corporateActionsScanner.recoverMissedScans().catch((err) => {
          console.error('[SyncScheduler] Corporate actions missed-scan recovery error:', err.message);
        });
      }
      if (process.env.ENABLE_OFFICIAL_CA_FEED !== 'false') {
        officialExchangeActionsService.syncUpcomingDividends().catch((err) => {
          console.error('[SyncScheduler] Official exchange CA sync error:', err.message);
        });
      }
      if (process.env.ENABLE_AMFI_MF_SYNC !== 'false') {
        MutualFund.countDocuments()
          .then((count) => {
            if (count === 0) {
              return amfiMutualFundService.syncFromAmfi();
            }
            return null;
          })
          .catch((err) => {
            console.error('[SyncScheduler] AMFI MF initial sync error:', err.message);
          });
      }
    }
  }

  /**
   * Execute synchronization for one or all adapters.
   * Acquires a MongoDB distributed lease before executing to prevent cross-process overlap.
   */
  async executeSync(options = {}) {
    const {
      sourceId = null,
      triggeredBy = 'System Scheduler',
      mockData = null,
      ownerId = generateOwnerId('sync'),
      leaseDurationMs = this.leaseDurationMs,
      maxRetries = this.maxRetries,
      retryDelayMs = this.retryDelayMs,
    } = options;

    if (this.isSyncing) {
      const error = new Error('A synchronization job is already actively in progress.');
      error.code = 'SYNC_IN_PROGRESS';
      throw error;
    }

    const targetAdapters = sourceId
      ? [adapterRegistry.get(sourceId)].filter(Boolean)
      : adapterRegistry.getEnabled();

    if (targetAdapters.length === 0) {
      const error = new Error(sourceId ? `Adapter '${sourceId}' not found.` : 'No available source adapters configured.');
      error.code = 'NO_ADAPTERS';
      throw error;
    }

    // Acquire MongoDB-backed distributed lock
    const lockResult = await distributedLockService.acquireLock(
      SYNC_LOCK_NAME,
      ownerId,
      leaseDurationMs,
      { triggeredBy, sourceId }
    );

    if (!lockResult.acquired) {
      const error = new Error(
        lockResult.reason === 'DB_OFFLINE'
          ? 'Database offline; cannot acquire distributed synchronization lock.'
          : 'A synchronization job is already actively in progress on another worker.'
      );
      error.code = lockResult.reason === 'DB_OFFLINE' ? 'DB_OFFLINE' : 'SYNC_IN_PROGRESS';
      throw error;
    }

    // Recover any abandoned In_Progress logs left by a crashed previous lease holder
    await this.recoverFromInterruption();

    this.isSyncing = true;
    const startTime = new Date();
    const sourceLabel = sourceId || `All Sources (${targetAdapters.map((a) => a.sourceId).join(', ')})`;

    // Create In_Progress Log
    const syncLog = new DataSyncLog({
      source: sourceLabel,
      syncStartedAt: startTime,
      status: 'In_Progress',
      recordsFetched: 0,
      recordsInserted: 0,
      recordsUpdated: 0,
      conflictsFound: 0,
      logDetails: {
        triggeredBy,
        ownerId,
        targetAdapters: targetAdapters.map((a) => a.sourceId),
      },
    });
    await syncLog.save();
    this.activeJobId = syncLog._id;
    await distributedLockService.attachJobId(SYNC_LOCK_NAME, ownerId, syncLog._id);

    let totalFetched = 0;
    let totalInserted = 0;
    let totalDuplicates = 0;
    let totalConflicts = 0;
    let totalRetries = 0;
    const sourceErrors = [];
    const executionDetails = [];

    try {
      for (const adapter of targetAdapters) {
        let adapterSuccess = false;
        let attempt = 0;
        let retriesForAdapter = 0;
        let fetchResult = null;

        // Renew lease before each adapter
        await distributedLockService.renewLock(SYNC_LOCK_NAME, ownerId, leaseDurationMs);

        while (attempt <= maxRetries && !adapterSuccess) {
          try {
            attempt++;
            fetchResult = await adapter.fetchAndNormalize({
              mockData: mockData && (mockData[adapter.sourceId] || mockData),
            });
            adapterSuccess = true;
          } catch (fetchErr) {
            if (attempt > maxRetries) {
              sourceErrors.push({
                sourceId: adapter.sourceId,
                error: fetchErr.message,
                attempts: attempt,
                retries: retriesForAdapter,
              });
            } else {
              retriesForAdapter++;
              totalRetries++;
              const delay = retryDelayMs * Math.pow(2, attempt - 1);
              await new Promise((resolve) => setTimeout(resolve, delay));
            }
          }
        }

        // Detect adapter availability transitions for admin notification
        const prevHealthy = this.lastAdapterHealth.get(adapter.sourceId);
        const nowHealthy = adapterSuccess;
        if (prevHealthy !== undefined && prevHealthy !== nowHealthy) {
          await notificationService.notifyAdmins({
            type: NOTIFICATION_TYPES.ADAPTER_STATUS_CHANGED,
            severity: nowHealthy ? 'success' : 'error',
            title: `Source Adapter ${nowHealthy ? 'Recovered' : 'Unavailable'}: ${adapter.sourceId}`,
            message: nowHealthy
              ? `Source adapter ${adapter.sourceId} has recovered and completed synchronization.`
              : `Source adapter ${adapter.sourceId} failed after ${attempt} attempt(s).`,
            link: '/admin/monitoring',
            metadata: { sourceId: adapter.sourceId, healthy: nowHealthy },
          });
        }
        this.lastAdapterHealth.set(adapter.sourceId, nowHealthy);

        if (fetchResult) {
          totalFetched += fetchResult.totalFetched;
          let adapterInserted = 0;
          let adapterDuplicates = 0;
          let adapterConflicts = 0;

          for (const normalized of fetchResult.normalizedRecords) {
            try {
              const ingestRes = await ingestionService.ingestRecord(normalized);
              if (ingestRes.action === 'INSERTED') {
                totalInserted++;
                adapterInserted++;
              } else if (ingestRes.action === 'DUPLICATE_SKIPPED') {
                totalDuplicates++;
                adapterDuplicates++;
              } else if (ingestRes.action === 'CONFLICT_DETECTED') {
                totalConflicts++;
                adapterConflicts++;
              }
            } catch (ingestErr) {
              console.error(`[SyncScheduler] Error ingesting ${normalized.stockSymbol}:`, ingestErr.message);
            }
          }

          executionDetails.push({
            sourceId: adapter.sourceId,
            fetched: fetchResult.totalFetched,
            valid: fetchResult.validCount,
            rejected: fetchResult.rejectedCount,
            inserted: adapterInserted,
            duplicates: adapterDuplicates,
            conflicts: adapterConflicts,
            retries: retriesForAdapter,
          });
        }
      }

      // Finalize Sync Log
      syncLog.syncCompletedAt = new Date();
      syncLog.recordsFetched = totalFetched;
      syncLog.recordsInserted = totalInserted;
      syncLog.recordsUpdated = totalDuplicates;
      syncLog.conflictsFound = totalConflicts;

      if (sourceErrors.length === 0) {
        syncLog.status = 'Success';
      } else if (sourceErrors.length < targetAdapters.length) {
        syncLog.status = 'Partial';
        syncLog.errorMessage = `Partial sync: ${sourceErrors.map((e) => `${e.sourceId}: ${e.error}`).join('; ')}`;
      } else {
        syncLog.status = 'Failed';
        syncLog.errorMessage = `All sources failed: ${sourceErrors.map((e) => `${e.sourceId}: ${e.error}`).join('; ')}`;
      }

      const durationMs = syncLog.syncCompletedAt.getTime() - syncLog.syncStartedAt.getTime();
      syncLog.logDetails = {
        triggeredBy,
        ownerId,
        durationMs,
        totalRetries,
        duplicatesSkipped: totalDuplicates,
        executionDetails,
        sourceErrors,
      };

      await syncLog.save();

      // Emit Admin Operational Notifications
      if (syncLog.status === 'Failed') {
        await notificationService.notifyAdmins({
          type: NOTIFICATION_TYPES.SYNC_FAILED,
          severity: 'error',
          title: 'Dividend Synchronization Failed',
          message: syncLog.errorMessage || 'All target source adapters failed during synchronization.',
          link: '/admin/sync',
          metadata: { logId: syncLog._id, sourceErrors },
        });
      } else if (syncLog.status === 'Partial') {
        await notificationService.notifyAdmins({
          type: NOTIFICATION_TYPES.SYNC_PARTIAL,
          severity: 'warning',
          title: 'Dividend Synchronization Completed with Partial Errors',
          message: syncLog.errorMessage,
          link: '/admin/sync',
          metadata: { logId: syncLog._id, sourceErrors },
        });
      }

      if (totalConflicts > 0) {
        await notificationService.notifyAdmins({
          type: NOTIFICATION_TYPES.CONFLICT_DETECTED,
          severity: 'warning',
          title: `${totalConflicts} Corporate-Action Conflict(s) Detected`,
          message: `Synchronization detected ${totalConflicts} conflicting corporate-action field(s) requiring administrator review.`,
          link: '/admin/sync',
          metadata: { logId: syncLog._id, conflictsFound: totalConflicts },
        });
      }

      if (totalInserted > 0) {
        await notificationService.notifyAdmins({
          type: NOTIFICATION_TYPES.PENDING_REVIEW,
          severity: 'info',
          title: `${totalInserted} New Automated Announcement(s) Awaiting Review`,
          message: `${totalInserted} newly ingested dividend announcement(s) were saved as Drafts awaiting verification and publication.`,
          link: '/admin/dividends?status=Draft',
          metadata: { logId: syncLog._id, recordsInserted: totalInserted },
        });
      }

      return {
        logId: syncLog._id,
        status: syncLog.status,
        durationMs,
        totalRetries,
        summary: {
          totalFetched,
          newInserted: totalInserted,
          duplicatesSkipped: totalDuplicates,
          conflictsDetected: totalConflicts,
        },
        errors: sourceErrors,
        details: executionDetails,
      };
    } catch (unexpectedError) {
      syncLog.status = 'Failed';
      syncLog.syncCompletedAt = new Date();
      syncLog.errorMessage = unexpectedError.message;
      syncLog.logDetails = {
        ...(syncLog.logDetails || {}),
        durationMs: syncLog.syncCompletedAt.getTime() - syncLog.syncStartedAt.getTime(),
        totalRetries,
      };
      await syncLog.save();

      await notificationService.notifyAdmins({
        type: NOTIFICATION_TYPES.SYNC_FAILED,
        severity: 'error',
        title: 'Synchronization Crashed Unexpectedly',
        message: unexpectedError.message,
        link: '/admin/monitoring',
        metadata: { logId: syncLog._id },
      });

      throw unexpectedError;
    } finally {
      this.isSyncing = false;
      this.activeJobId = null;
      await distributedLockService.releaseLock(SYNC_LOCK_NAME, ownerId).catch(() => {});
    }
  }

  /**
   * Start scheduled background sync if explicitly enabled in configuration.
   */
  startScheduler(intervalMinutes = 60) {
    this.intervalMinutes = intervalMinutes;
    if (process.env.ENABLE_AUTO_SYNC === 'true') {
      this.schedulerEnabled = true;
      console.log(`[SyncScheduler] Automated background sync enabled (interval: ${intervalMinutes}m).`);
      this.timer = setInterval(() => {
        this.executeSync({ triggeredBy: 'Automated Schedule' }).catch((err) => {
          console.error('[SyncScheduler] Scheduled sync error:', err.message);
        });
      }, intervalMinutes * 60 * 1000);
    } else {
      this.schedulerEnabled = false;
      console.log('[SyncScheduler] Automated background sync is disabled by default in development.');
    }

    if (process.env.UPSTOX_ANALYTICS_TOKEN && process.env.ENABLE_UPSTOX_CA_SCAN !== 'false') {
      const priorityMs = corporateActionsScanner.priorityIntervalMinutes * 60 * 1000;
      const universeMs = corporateActionsScanner.universeIntervalMinutes * 60 * 1000;
      this.caPriorityTimer = setInterval(() => {
        corporateActionsScanner.runScan({ tier: 'PRIORITY', resume: true }).catch((err) => {
          console.error('[SyncScheduler] CA priority scan error:', err.message);
        });
      }, priorityMs);
      this.caUniverseTimer = setInterval(() => {
        corporateActionsScanner.runScan({ tier: 'UNIVERSE', resume: true }).catch((err) => {
          console.error('[SyncScheduler] CA universe scan error:', err.message);
        });
      }, universeMs);
      if (typeof this.caPriorityTimer.unref === 'function') this.caPriorityTimer.unref();
      if (typeof this.caUniverseTimer.unref === 'function') this.caUniverseTimer.unref();
    }
    if (process.env.ENABLE_OFFICIAL_CA_FEED !== 'false') {
      const officialMs = officialExchangeActionsService.intervalMinutes * 60 * 1000;
      this.officialCaTimer = setInterval(() => {
        officialExchangeActionsService.syncUpcomingDividends().catch((err) => {
          console.error('[SyncScheduler] Official exchange CA feed error:', err.message);
        });
      }, officialMs);
      if (typeof this.officialCaTimer.unref === 'function') this.officialCaTimer.unref();
    }
    if (process.env.ENABLE_AMFI_MF_SYNC !== 'false') {
      const amfiMs = amfiMutualFundService.intervalMinutes * 60 * 1000;
      this.amfiMfTimer = setInterval(() => {
        amfiMutualFundService.syncFromAmfi().catch((err) => {
          console.error('[SyncScheduler] AMFI MF sync error:', err.message);
        });
      }, amfiMs);
      if (typeof this.amfiMfTimer.unref === 'function') this.amfiMfTimer.unref();
    }
  }

  stopScheduler() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.caPriorityTimer) {
      clearInterval(this.caPriorityTimer);
      this.caPriorityTimer = null;
    }
    if (this.caUniverseTimer) {
      clearInterval(this.caUniverseTimer);
      this.caUniverseTimer = null;
    }
    if (this.officialCaTimer) {
      clearInterval(this.officialCaTimer);
      this.officialCaTimer = null;
    }
    if (this.amfiMfTimer) {
      clearInterval(this.amfiMfTimer);
      this.amfiMfTimer = null;
    }
  }

  getSchedulerState() {
    return {
      isSyncing: this.isSyncing,
      activeJobId: this.activeJobId,
      schedulerEnabled: this.schedulerEnabled,
      intervalMinutes: this.intervalMinutes,
      maxRetries: this.maxRetries,
      leaseDurationMs: this.leaseDurationMs,
      instanceId: this.instanceId,
      upstoxCaScannerActive: Boolean(this.caPriorityTimer || this.caUniverseTimer),
      isCaScanning: corporateActionsScanner.isScanning,
    };
  }
}

export const syncScheduler = new SyncScheduler();
export default syncScheduler;
