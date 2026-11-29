import crypto from 'node:crypto';
import axios from 'axios';
import mongoose from 'mongoose';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import Watchlist from '../models/Watchlist.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import CorporateActionScanCheckpoint from '../models/CorporateActionScanCheckpoint.js';
import CorporateActionRetryItem from '../models/CorporateActionRetryItem.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import distributedLockService, { generateOwnerId } from './distributedLockService.js';
import notificationService from './notificationService.js';
import {
  parseUpstoxCorporateAction,
  diffCorporateAction,
} from './corporateActionParser.js';
import { isDatabaseConnected } from '../config/db.js';

export const CA_SCAN_LOCK_NAME = 'upstox_corporate_actions_scan';
const UPSTOX_CA_URL_BASE = 'https://api.upstox.com/v2/fundamentals';

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

export class CorporateActionsScanner {
  constructor(options = {}) {
    this.httpClient = options.httpClient || axios;
    this.getToken = options.getToken || (() => (process.env.UPSTOX_ANALYTICS_TOKEN || '').trim());
    // Endpoint-specific rate limits for GET /v2/fundamentals/{isin}/corporate-actions are UNCONFIRMED;
    // use conservative configurable pacing by default.
    this.requestDelayMs = Number(options.requestDelayMs ?? process.env.UPSTOX_CA_REQUEST_DELAY_MS ?? 250);
    this.universeBatchSize = Number(options.universeBatchSize ?? process.env.UPSTOX_CA_UNIVERSE_BATCH_SIZE ?? 250);
    this.priorityIntervalMinutes = Number(options.priorityIntervalMinutes ?? process.env.UPSTOX_CA_PRIORITY_INTERVAL_MINUTES ?? 30);
    this.universeIntervalMinutes = Number(options.universeIntervalMinutes ?? process.env.UPSTOX_CA_UNIVERSE_INTERVAL_MINUTES ?? 10);
    this.maxRetries = Number(options.maxRetries ?? 3);
    this.baseBackoffMs = Number(options.baseBackoffMs ?? 1000);
    this.retryQueueBaseBackoffMs = Number(
      options.retryQueueBaseBackoffMs ?? process.env.UPSTOX_CA_RETRY_BASE_BACKOFF_MS ?? 5 * 60 * 1000
    );
    this.retryQueueMaxBackoffMs = Number(
      options.retryQueueMaxBackoffMs ?? process.env.UPSTOX_CA_RETRY_MAX_BACKOFF_MS ?? 60 * 60 * 1000
    );
    this.universeRetryBatchSize = Number(
      options.universeRetryBatchSize ?? process.env.UPSTOX_CA_RETRY_BATCH_SIZE ?? 50
    );
    this.leaseDurationMs = Number(options.leaseDurationMs ?? 10 * 60 * 1000);
    this.sleepFn = options.sleepFn || sleep;
    this.isScanning = false;
    this.currentlyRunningRequests = 0;
  }

  async getPriorityIsins() {
    const portfolios = await Portfolio.find({}, { userId: 1, 'holdings.stockSymbol': 1, 'holdings.exchange': 1 }).lean();
    const exSymPairs = [];
    for (const p of portfolios) {
      for (const h of p.holdings || []) {
        if (h.stockSymbol) {
          exSymPairs.push({ symbol: h.stockSymbol.toUpperCase(), exchange: h.exchange || 'NSE' });
        }
      }
    }

    const isinSet = new Set();
    if (exSymPairs.length > 0) {
      const stocks = await Stock.find(
        { $or: exSymPairs, isActive: { $ne: false }, isSuspended: { $ne: true }, isin: { $ne: null } },
        { isin: 1 }
      ).lean();
      for (const s of stocks) {
        if (s.isin) isinSet.add(s.isin.toUpperCase());
      }
    }

    // Include all watchlisted ISINs
    const watchlistIsins = await Watchlist.distinct('isin', { isin: { $nin: [null, ''] } });
    for (const wIsin of watchlistIsins) {
      if (wIsin) isinSet.add(String(wIsin).toUpperCase());
    }

    return [...isinSet].sort();
  }

  async getUniverseIsins() {
    const isins = await Stock.distinct('isin', {
      isActive: { $ne: false },
      isSuspended: { $ne: true },
      isin: { $nin: [null, ''] },
    });
    return isins.map((i) => String(i).toUpperCase().trim()).filter(Boolean).sort();
  }

  async fetchCorporateActionsForIsin(isin, token) {
    const url = `${UPSTOX_CA_URL_BASE}/${encodeURIComponent(isin)}/corporate-actions`;
    let attempt = 0;

    while (true) {
      let response;
      this.currentlyRunningRequests += 1;
      try {
        response = await this.httpClient.get(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          timeout: 10000,
          validateStatus: () => true,
        });
      } catch (netErr) {
        if (attempt >= this.maxRetries) {
          netErr.status = netErr?.status ?? null;
          netErr.retryable = true;
          netErr.retryAfterMs = null;
          netErr.retryAfterRaw = null;
          throw netErr;
        }
        const expBackoff = this.baseBackoffMs * Math.pow(2, attempt);
        attempt += 1;
        await this.sleepFn(expBackoff);
        continue;
      } finally {
        this.currentlyRunningRequests = Math.max(0, this.currentlyRunningRequests - 1);
      }

      if (response.status >= 200 && response.status < 300) {
        const data = response.data?.data;
        return Array.isArray(data) ? data : [];
      }

      if (response.status === 404) {
        return [];
      }

      const rawRetryAfter = response.headers?.['retry-after'] ?? null;
      const retryAfterMs = parseRetryAfterMs(rawRetryAfter);
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= this.maxRetries) {
        const err = new Error(`Corporate actions request for ${isin} failed with HTTP ${response.status}`);
        err.status = response.status;
        err.retryable = retryable;
        err.retryAfterMs = retryAfterMs;
        err.retryAfterRaw = rawRetryAfter !== null && rawRetryAfter !== undefined ? String(rawRetryAfter) : null;
        throw err;
      }

      const expBackoff = this.baseBackoffMs * Math.pow(2, attempt);
      const waitMs = retryAfterMs !== null ? retryAfterMs : expBackoff;
      attempt += 1;
      await this.sleepFn(waitMs);
    }
  }

  async _getSymbolsForIsin(isin) {
    const rows = await Stock.find(
      { isin, isActive: { $ne: false } },
      { symbol: 1, exchange: 1, instrumentKey: 1, name: 1 }
    ).lean();
    return {
      companyName: rows[0]?.name || '',
      symbols: rows.map((r) => ({
        symbol: r.symbol,
        exchange: r.exchange,
        instrumentKey: r.instrumentKey || '',
      })),
    };
  }

  async _notifyUsersForIsin(isin, eventDoc, isUpdate = false, changedFields = []) {
    if (!eventDoc.symbols || eventDoc.symbols.length === 0) return;
    const symbolMatches = eventDoc.symbols.map((s) => ({
      'holdings.stockSymbol': s.symbol,
      'holdings.exchange': s.exchange,
    }));

    const [portfolios, watchlists] = await Promise.all([
      Portfolio.find({ $or: symbolMatches, userId: { $ne: null } }, { userId: 1 }).lean(),
      Watchlist.find({ isin }, { userId: 1 }).lean(),
    ]);

    const userIds = [
      ...new Set([
        ...portfolios.map((p) => String(p.userId)),
        ...watchlists.map((w) => String(w.userId)),
      ]),
    ];
    const exISO = eventDoc.exDate ? new Date(eventDoc.exDate).toISOString().slice(0, 10) : 'TBD';
    const type = isUpdate ? NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED : NOTIFICATION_TYPES.UPCOMING_DIVIDEND;
    const dedupeKey = `upstox_ca:${eventDoc.providerEventKey}:v${eventDoc.revisionNumber}:${eventDoc.eventStatus}`;

    for (const userId of userIds) {
      await notificationService.notifyUser(userId, {
        type,
        severity: eventDoc.eventStatus === 'CANCELLED' ? 'warning' : 'info',
        title: isUpdate
          ? `Upstox Reported Corporate Action Updated (${eventDoc.companyName || isin})`
          : `New Upstox Reported Dividend (${eventDoc.companyName || isin})`,
        message: isUpdate
          ? `Upstox-reported event (${eventDoc.eventStatus}) changed [${changedFields.join(', ')}]; ex-date: ${exISO}. Status: Pending Verification.`
          : `Upstox-reported ${eventDoc.dividendType} dividend (Ex-Date: ${exISO}). Unverified until confirmed against official exchange announcement.`,
        link: '/personal/calendar',
        dedupeKey,
        metadata: {
          isin,
          providerEventKey: eventDoc.providerEventKey,
          verificationStatus: eventDoc.verificationStatus,
          eventStatus: eventDoc.eventStatus,
          revisionNumber: eventDoc.revisionNumber,
        },
      });
    }
  }

  async processCorporateActionsForIsin(isin, rawActions = []) {
    const { companyName, symbols } = await this._getSymbolsForIsin(isin);
    let created = 0;
    let updated = 0;
    let unchanged = 0;

    for (const raw of rawActions) {
      const parsed = parseUpstoxCorporateAction(raw, isin);
      if (!parsed) continue;

      let existing = await PersonalDividendEvent.findOne({ providerEventKey: parsed.providerEventKey });

      // Fallback match by same ISIN + dividendType within +-45 days if ex-date crossed quarter boundary
      if (!existing && parsed.exDate) {
        const minDate = new Date(parsed.exDate.getTime() - 45 * 86400000);
        const maxDate = new Date(parsed.exDate.getTime() + 45 * 86400000);
        existing = await PersonalDividendEvent.findOne({
          isin,
          dividendType: parsed.dividendType,
          exDate: { $gte: minDate, $lte: maxDate },
        });
      }

      if (!existing) {
        const doc = await PersonalDividendEvent.create({
          ...parsed,
          companyName: parsed.companyName || companyName,
          symbols,
          source: 'UPSTOX_REPORTED',
          verificationStatus: 'PENDING_VERIFICATION',
          revisionNumber: 1,
          revisionHistory: [],
        });
        created += 1;
        await this._notifyUsersForIsin(isin, doc, false, []);
        continue;
      }

      const diff = diffCorporateAction(existing, parsed);
      if (!diff.hasMeaningfulChange) {
        existing.lastSeenAt = new Date();
        await existing.save();
        unchanged += 1;
        continue;
      }

      existing.revisionHistory.push({
        revisionNumber: existing.revisionNumber,
        changedAt: new Date(),
        changedFields: diff.changedFields,
        previousValues: diff.previousValues,
        previousRawPayload: existing.rawProviderPayload,
      });
      existing.revisionNumber += 1;
      existing.eventStatus = diff.nextEventStatus;
      existing.exDate = parsed.exDate;
      existing.recordDate = parsed.recordDate;
      existing.announcementDate = parsed.announcementDate;
      existing.dividendAmount = parsed.dividendAmount;
      existing.dividendType = parsed.dividendType;
      existing.purpose = parsed.purpose;
      existing.parseWarnings = parsed.parseWarnings;
      existing.rawProviderPayload = parsed.rawProviderPayload;
      existing.lastSeenAt = new Date();
      // Verification status is NEVER auto-promoted by Upstox updates
      await existing.save();

      updated += 1;
      await this._notifyUsersForIsin(isin, existing, true, diff.changedFields);
    }

    return { created, updated, unchanged };
  }

  async syncLegacyFailedIsins(tier, checkpoint) {
    const legacyEntries = checkpoint?.failedIsins || [];
    if (legacyEntries.length === 0) return;

    for (const entry of legacyEntries) {
      const normIsin = String(entry?.isin || '').toUpperCase().trim();
      if (!normIsin) continue;

      const match = String(entry?.error || '').match(/HTTP\s+(\d{3})/i);
      const parsedStatus = entry?.errorStatus ?? (match ? Number(match[1]) : null);
      const retryable = parsedStatus === 429 || (parsedStatus !== null && parsedStatus >= 500) || parsedStatus === null;

      await CorporateActionRetryItem.updateOne(
        { tier, isin: normIsin },
        {
          $setOnInsert: {
            tier,
            isin: normIsin,
            errorStatus: parsedStatus,
            errorMessage: entry?.error || 'Recorded failure',
            retryable,
            attemptCount: entry?.attemptCount || 1,
            lastAttemptAt: entry?.at ? new Date(entry.at) : new Date(),
            nextRetryAt: entry?.nextRetryAt ? new Date(entry.nextRetryAt) : new Date(),
            retryAfterMs: entry?.retryAfterMs ?? null,
            retryAfterRaw: null,
            resolvedAt: null,
          },
        },
        { upsert: true }
      );
    }
  }

  async _recordIsinFailure(tier, checkpoint, isin, err) {
    const normIsin = String(isin).toUpperCase().trim();
    const now = new Date();
    const errorStatus = Number.isFinite(err?.status) ? err.status : null;
    const retryable =
      err?.retryable !== undefined
        ? Boolean(err.retryable)
        : errorStatus === 429 || (errorStatus !== null && errorStatus >= 500) || errorStatus === null;

    const existing = await CorporateActionRetryItem.findOne({ tier, isin: normIsin }).lean();
    const attemptCount = existing && !existing.resolvedAt ? (existing.attemptCount || 0) + 1 : 1;

    const expBackoff = Math.min(
      this.retryQueueMaxBackoffMs,
      this.retryQueueBaseBackoffMs * Math.pow(2, Math.max(0, attemptCount - 1))
    );
    const waitMs = err?.retryAfterMs != null ? err.retryAfterMs : expBackoff;
    const nextRetryAt = retryable ? new Date(now.getTime() + waitMs) : null;

    await CorporateActionRetryItem.findOneAndUpdate(
      { tier, isin: normIsin },
      {
        $set: {
          errorStatus,
          errorMessage: err?.message || 'Unknown scanner error',
          retryable,
          attemptCount,
          lastAttemptAt: now,
          nextRetryAt,
          retryAfterMs: err?.retryAfterMs ?? null,
          retryAfterRaw: err?.retryAfterRaw ?? null,
          resolvedAt: null,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    // Keep full untruncated unresolved failure list on checkpoint
    const filtered = (checkpoint.failedIsins || []).filter(
      (f) => String(f?.isin || '').toUpperCase().trim() !== normIsin
    );
    filtered.push({
      isin: normIsin,
      error: err?.message || 'Unknown scanner error',
      errorStatus,
      attemptCount,
      retryAfterMs: err?.retryAfterMs ?? null,
      nextRetryAt,
      at: now,
    });
    checkpoint.failedIsins = filtered;
  }

  async _resolveIsinFailure(tier, checkpoint, isin) {
    const normIsin = String(isin).toUpperCase().trim();
    const updated = await CorporateActionRetryItem.findOneAndUpdate(
      { tier, isin: normIsin, resolvedAt: null },
      { $set: { resolvedAt: new Date(), nextRetryAt: null } },
      { returnDocument: 'after' }
    );

    if (checkpoint.failedIsins && checkpoint.failedIsins.length > 0) {
      checkpoint.failedIsins = checkpoint.failedIsins.filter(
        (f) => String(f?.isin || '').toUpperCase().trim() !== normIsin
      );
    }

    return Boolean(updated);
  }

  async _syncCheckpointCounts(tier, checkpoint, totalIsins) {
    const [unresolvedFailuresCount, pendingRetriesCount, resolvedRetriesCount] = await Promise.all([
      CorporateActionRetryItem.countDocuments({ tier, resolvedAt: null }),
      CorporateActionRetryItem.countDocuments({ tier, resolvedAt: null, retryable: true }),
      CorporateActionRetryItem.countDocuments({ tier, resolvedAt: { $ne: null } }),
    ]);

    checkpoint.failedCount = unresolvedFailuresCount;
    checkpoint.unresolvedFailuresCount = unresolvedFailuresCount;
    checkpoint.pendingRetriesCount = pendingRetriesCount;
    checkpoint.resolvedRetriesCount = resolvedRetriesCount;
    checkpoint.currentlyRunningRequests = this.currentlyRunningRequests;

    const completedFull = Boolean(
      checkpoint.completedFullTraversal ||
        (totalIsins > 0 && checkpoint.processedCount >= totalIsins && checkpoint.cursorIndex === 0)
    );
    checkpoint.completedFullTraversal = completedFull;
    const traversed = completedFull ? totalIsins : Math.min(totalIsins, checkpoint.processedCount || 0);
    checkpoint.successfullyScannedCount = Math.max(0, traversed - unresolvedFailuresCount);
  }

  /**
   * Executes a PRIORITY (holdings + watchlist) or UNIVERSE (rotating batch) scan
   * with distributed locking, persistent per-ISIN retry queue, and resumable checkpoints.
   */
  async runScan({ tier = 'PRIORITY', resume = true, ownerId = generateOwnerId('ca_scan') } = {}) {
    if (!isDatabaseConnected()) {
      return { skipped: true, reason: 'DB_OFFLINE' };
    }

    const token = this.getToken();
    if (!token) {
      return { skipped: true, reason: 'NOT_CONFIGURED' };
    }

    if (this.isScanning) {
      return { skipped: true, reason: 'SCAN_IN_PROGRESS' };
    }

    const lockResult = await distributedLockService.acquireLock(
      CA_SCAN_LOCK_NAME,
      ownerId,
      this.leaseDurationMs,
      { tier }
    );
    if (!lockResult.acquired) {
      return { skipped: true, reason: 'LOCK_HELD' };
    }

    this.isScanning = true;
    const runId = `ca_${tier.toLowerCase()}_${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date();

    try {
      const allIsins = tier === 'PRIORITY' ? await this.getPriorityIsins() : await this.getUniverseIsins();
      const totalIsins = allIsins.length;
      const estimatedFullScanMinutes = Number(((totalIsins * this.requestDelayMs) / 60000).toFixed(2));

      let checkpoint = await CorporateActionScanCheckpoint.findOne({ tier });
      if (!checkpoint) {
        checkpoint = await CorporateActionScanCheckpoint.create({ tier });
      }

      await this.syncLegacyFailedIsins(tier, checkpoint);

      let startIndex = 0;
      if (resume && checkpoint.status === 'IN_PROGRESS' && checkpoint.cursorIndex < totalIsins) {
        startIndex = checkpoint.cursorIndex;
      } else if (tier === 'UNIVERSE' && checkpoint.cursorIndex > 0 && checkpoint.cursorIndex < totalIsins) {
        startIndex = checkpoint.cursorIndex;
      }

      const endIndex =
        tier === 'PRIORITY'
          ? totalIsins
          : Math.min(totalIsins, startIndex + this.universeBatchSize);
      const batchIsins = allIsins.slice(startIndex, endIndex);

      checkpoint.runId = runId;
      checkpoint.status = 'IN_PROGRESS';
      checkpoint.totalIsins = totalIsins;
      checkpoint.estimatedFullScanMinutes = estimatedFullScanMinutes;
      checkpoint.lastRunStartedAt = now;
      checkpoint.lastError = null;
      await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
      await checkpoint.save();

      let processedInRun = 0;
      let eventsCreated = 0;
      let eventsUpdated = 0;
      let failedInRun = 0;
      let retriesAttempted = 0;
      let retriesSucceeded = 0;
      let retriesFailed = 0;
      let consecutive429 = 0;
      const attemptedIsins = new Set();

      // Phase A: Process due persistent retries safely before advancing normal cursor
      const retryLimit = tier === 'PRIORITY' ? Math.max(100, totalIsins) : this.universeRetryBatchSize;
      const dueRetries = await CorporateActionRetryItem.find({
        tier,
        resolvedAt: null,
        retryable: true,
        nextRetryAt: { $lte: new Date() },
      })
        .sort({ nextRetryAt: 1, lastAttemptAt: 1 })
        .limit(retryLimit)
        .lean();

      for (let i = 0; i < dueRetries.length; i += 1) {
        const retryItem = dueRetries[i];
        const isin = retryItem.isin;
        attemptedIsins.add(isin);
        retriesAttempted += 1;

        try {
          const rawActions = await this.fetchCorporateActionsForIsin(isin, token);
          const res = await this.processCorporateActionsForIsin(isin, rawActions);
          eventsCreated += res.created;
          eventsUpdated += res.updated;
          checkpoint.eventsCreated += res.created;
          checkpoint.eventsUpdated += res.updated;
          await this._resolveIsinFailure(tier, checkpoint, isin);
          retriesSucceeded += 1;
          consecutive429 = 0;
        } catch (retryErr) {
          if (retryErr?.status === 401 || retryErr?.status === 403) {
            throw retryErr;
          }
          retriesFailed += 1;
          failedInRun += 1;
          await this._recordIsinFailure(tier, checkpoint, isin, retryErr);
          if (retryErr?.status === 429) {
            consecutive429 += 1;
            if (consecutive429 >= 5) {
              checkpoint.status = 'IN_PROGRESS';
              checkpoint.lastError =
                'Upstox HTTP 429 rate-limit cooldown triggered after 5 consecutive 429 responses.';
              checkpoint.nextEligibleAt = new Date(Date.now() + 30 * 60 * 1000);
              await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
              await checkpoint.save();
              return {
                skipped: false,
                rateLimited: true,
                runId,
                tier,
                totalIsins,
                startIndex,
                processedInRun,
                retriesAttempted,
                retriesSucceeded,
                retriesFailed,
                nextCursorIndex: checkpoint.cursorIndex,
                eventsCreated,
                eventsUpdated,
                failedInRun,
                successfullyScannedCount: checkpoint.successfullyScannedCount,
                unresolvedFailuresCount: checkpoint.unresolvedFailuresCount,
                pendingRetriesCount: checkpoint.pendingRetriesCount,
                estimatedFullScanMinutes,
              };
            }
          } else {
            consecutive429 = 0;
          }
        }

        await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
        await checkpoint.save();

        if ((i < dueRetries.length - 1 || batchIsins.length > 0) && this.requestDelayMs > 0) {
          await this.sleepFn(this.requestDelayMs);
        }
      }

      // Phase B: Normal cursor traversal (skipping ISINs already attempted in Phase A)
      for (let i = 0; i < batchIsins.length; i += 1) {
        const isin = batchIsins[i];
        let isinCreated = 0;
        let isinUpdated = 0;

        if (!attemptedIsins.has(isin)) {
          attemptedIsins.add(isin);
          try {
            const rawActions = await this.fetchCorporateActionsForIsin(isin, token);
            const res = await this.processCorporateActionsForIsin(isin, rawActions);
            isinCreated = res.created;
            isinUpdated = res.updated;
            eventsCreated += isinCreated;
            eventsUpdated += isinUpdated;
            const wasResolved = await this._resolveIsinFailure(tier, checkpoint, isin);
            if (wasResolved) retriesSucceeded += 1;
            consecutive429 = 0;
          } catch (isinErr) {
            if (isinErr?.status === 401 || isinErr?.status === 403) {
              throw isinErr; // Fail fast on auth error
            }
            failedInRun += 1;
            await this._recordIsinFailure(tier, checkpoint, isin, isinErr);
            if (isinErr?.status === 429) {
              consecutive429 += 1;
              if (consecutive429 >= 5) {
                checkpoint.status = 'IN_PROGRESS';
                checkpoint.lastError =
                  'Upstox HTTP 429 rate-limit cooldown triggered after 5 consecutive 429 responses.';
                checkpoint.nextEligibleAt = new Date(Date.now() + 30 * 60 * 1000);
                await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
                await checkpoint.save();
                return {
                  skipped: false,
                  rateLimited: true,
                  runId,
                  tier,
                  totalIsins,
                  startIndex,
                  processedInRun,
                  retriesAttempted,
                  retriesSucceeded,
                  retriesFailed,
                  nextCursorIndex: checkpoint.cursorIndex,
                  eventsCreated,
                  eventsUpdated,
                  failedInRun,
                  successfullyScannedCount: checkpoint.successfullyScannedCount,
                  unresolvedFailuresCount: checkpoint.unresolvedFailuresCount,
                  pendingRetriesCount: checkpoint.pendingRetriesCount,
                  estimatedFullScanMinutes,
                };
              }
            } else {
              consecutive429 = 0;
            }
          }
          processedInRun += 1;
        } else {
          processedInRun += 1;
        }

        const nextCursor = startIndex + i + 1;
        checkpoint.lastProcessedIsin = isin;
        checkpoint.cursorIndex = nextCursor >= totalIsins ? 0 : nextCursor;
        if (nextCursor >= totalIsins && totalIsins > 0) {
          checkpoint.completedFullTraversal = true;
        }
        checkpoint.processedCount = checkpoint.completedFullTraversal ? totalIsins : nextCursor;
        checkpoint.eventsCreated += isinCreated;
        checkpoint.eventsUpdated += isinUpdated;
        await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
        await checkpoint.save();

        if (i < batchIsins.length - 1 && this.requestDelayMs > 0) {
          await this.sleepFn(this.requestDelayMs);
        }
      }

      const intervalMin = tier === 'PRIORITY' ? this.priorityIntervalMinutes : this.universeIntervalMinutes;
      checkpoint.status = 'COMPLETED';
      checkpoint.lastRunCompletedAt = new Date();
      checkpoint.nextEligibleAt = new Date(Date.now() + intervalMin * 60 * 1000);
      await this._syncCheckpointCounts(tier, checkpoint, totalIsins);
      await checkpoint.save();

      return {
        skipped: false,
        runId,
        tier,
        totalIsins,
        startIndex,
        processedInRun,
        retriesAttempted,
        retriesSucceeded,
        retriesFailed,
        nextCursorIndex: checkpoint.cursorIndex,
        eventsCreated,
        eventsUpdated,
        failedInRun,
        successfullyScannedCount: checkpoint.successfullyScannedCount,
        unresolvedFailuresCount: checkpoint.unresolvedFailuresCount,
        pendingRetriesCount: checkpoint.pendingRetriesCount,
        completedFullTraversal: checkpoint.completedFullTraversal,
        estimatedFullScanMinutes,
      };
    } catch (err) {
      await CorporateActionScanCheckpoint.updateOne(
        { tier },
        {
          $set: {
            status: 'FAILED',
            lastError: err.message,
            currentlyRunningRequests: 0,
          },
        }
      ).catch(() => {});
      throw err;
    } finally {
      this.currentlyRunningRequests = 0;
      this.isScanning = false;
      await CorporateActionScanCheckpoint.updateOne(
        { tier },
        { $set: { currentlyRunningRequests: 0 } }
      ).catch(() => {});
      await distributedLockService.releaseLock(CA_SCAN_LOCK_NAME, ownerId).catch(() => {});
    }
  }

  /**
   * Missed-scan recovery on startup: resets stale request counters, resumes interrupted
   * IN_PROGRESS runs, or runs overdue tiers whose nextEligibleAt passed during downtime.
   */
  async recoverMissedScans() {
    if (!isDatabaseConnected() || !this.getToken()) return [];
    await CorporateActionScanCheckpoint.updateMany(
      { currentlyRunningRequests: { $gt: 0 } },
      { $set: { currentlyRunningRequests: 0 } }
    ).catch(() => {});

    const results = [];

    for (const tier of ['PRIORITY', 'UNIVERSE']) {
      const cp = await CorporateActionScanCheckpoint.findOne({ tier }).lean();
      const isInterrupted = cp?.status === 'IN_PROGRESS';
      const isOverdue = !cp || !cp.nextEligibleAt || new Date(cp.nextEligibleAt).getTime() <= Date.now();
      if (isInterrupted || isOverdue) {
        const res = await this.runScan({ tier, resume: true });
        results.push({ tier, ...res });
      }
    }
    return results;
  }
}

export const corporateActionsScanner = new CorporateActionsScanner();
export default corporateActionsScanner;
