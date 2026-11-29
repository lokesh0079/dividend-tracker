/**
 * Admin Monitoring & Notifications Controller
 * Exposes operational health (separating app health, DB readiness, and background job health),
 * distributed lock status, retry/error metrics, and administrator notifications.
 */
import mongoose from 'mongoose';
import DataSyncLog from '../models/DataSyncLog.js';
import adapterRegistry from '../adapters/adapterRegistry.js';
import syncScheduler, { SYNC_LOCK_NAME } from '../services/syncScheduler.js';
import distributedLockService from '../services/distributedLockService.js';
import notificationService from '../services/notificationService.js';
import { getDatabaseStatus, isDatabaseConnected } from '../config/db.js';
import { checkUpstoxTokenHealth } from '../services/upstoxTokenService.js';

/**
 * GET /api/admin/monitoring
 * Operational monitoring snapshot for scheduler, distributed locks, jobs, and source adapters.
 */
export const getAdminMonitoring = async (req, res, next) => {
  try {
    const dbStatus = getDatabaseStatus();
    const dbConnected = isDatabaseConnected();
    const schedulerState = syncScheduler.getSchedulerState();
    const adapters = await adapterRegistry.getHealthStatus();

    const applicationHealth = {
      status: 'healthy',
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      timestamp: new Date().toISOString(),
    };

    const databaseReadiness = {
      ready: dbConnected,
      state: dbStatus.state,
      databaseName: dbStatus.name,
    };

    let distributedLock = { locked: false, isExpired: false, lock: null };
    let lastSuccessfulRun = null;
    let lastFailedRun = null;
    let currentRunningJobs = [];
    let recentJobs = [];
    let recentErrors = [];

    if (dbConnected) {
      [
        distributedLock,
        lastSuccessfulRun,
        lastFailedRun,
        currentRunningJobs,
        recentJobs,
        recentErrors,
      ] = await Promise.all([
        distributedLockService.getLockStatus(SYNC_LOCK_NAME),
        DataSyncLog.findOne({ status: 'Success' }).sort({ syncStartedAt: -1 }).lean(),
        DataSyncLog.findOne({ status: { $in: ['Failed', 'Partial'] } })
          .sort({ syncStartedAt: -1 })
          .lean(),
        DataSyncLog.find({ status: 'In_Progress' }).sort({ syncStartedAt: -1 }).lean(),
        DataSyncLog.find().sort({ syncStartedAt: -1 }).limit(15).lean(),
        DataSyncLog.find({ status: { $in: ['Failed', 'Partial'] } })
          .sort({ syncStartedAt: -1 })
          .limit(10)
          .lean(),
      ]);
    }

    // Aggregate retry & duration metrics across recent jobs
    const totalRetriesRecent = recentJobs.reduce(
      (sum, j) => sum + Number(j.logDetails?.totalRetries || 0),
      0
    );

    let jobHealthStatus = 'healthy';
    if (!dbConnected) {
      jobHealthStatus = 'offline';
    } else if (
      lastFailedRun &&
      (!lastSuccessfulRun ||
        new Date(lastFailedRun.syncStartedAt) > new Date(lastSuccessfulRun.syncStartedAt))
    ) {
      jobHealthStatus = 'degraded';
    }

    return res.status(200).json({
      success: true,
      data: {
        applicationHealth,
        databaseReadiness,
        backgroundJobHealth: {
          status: jobHealthStatus,
          scheduler: schedulerState,
          distributedLock,
          lastSuccessfulRun,
          lastFailedRun,
          currentRunningJobs,
          totalRetriesRecent,
          recentJobs,
          recentErrors,
          sourceAdapters: adapters,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/notifications
 * List administrator operational notifications with unread count.
 */
export const getAdminNotifications = async (req, res, next) => {
  try {
    const { unreadOnly = 'false', page = 1, limit = 25 } = req.query;
    const data = await notificationService.getAdminNotifications({
      unreadOnly: unreadOnly === 'true',
      page: Number(page),
      limit: Number(limit),
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/notifications/:id/read
 * Mark a specific admin notification as read.
 */
export const markAdminNotificationRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid notification ID.',
        code: 'INVALID_ID',
      });
    }

    const updated = await notificationService.markAdminNotificationRead(id);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
        code: 'NOT_FOUND',
      });
    }

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/notifications/read-all
 * Mark all admin notifications as read.
 */
export const markAllAdminNotificationsRead = async (req, res, next) => {
  try {
    const result = await notificationService.markAllAdminNotificationsRead();
    return res.status(200).json({
      success: true,
      message: 'All administrator notifications marked as read.',
      modifiedCount: result.modifiedCount || 0,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/upstox/token-health
 * Returns Upstox Analytics Token health without exposing token material.
 */
export const getUpstoxTokenHealth = async (req, res, next) => {
  try {
    const health = await checkUpstoxTokenHealth();
    return res.status(200).json({
      success: true,
      data: health,
    });
  } catch (error) {
    next(error);
  }
};
