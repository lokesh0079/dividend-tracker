/**
 * Admin Sync Controller
 * Endpoints for triggering synchronization, querying exchange source health, and viewing sync logs.
 */
import syncScheduler from '../services/syncScheduler.js';
import adapterRegistry from '../adapters/adapterRegistry.js';
import DataSyncLog from '../models/DataSyncLog.js';
import DividendConflict from '../models/DividendConflict.js';
import { isDatabaseConnected } from '../config/db.js';

/**
 * POST /api/admin/sync/trigger
 * Manually trigger corporate actions synchronization.
 */
export const triggerAdminSync = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { sourceId, mockData } = req.body;
    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';

    const result = await syncScheduler.executeSync({
      sourceId,
      mockData: process.env.NODE_ENV !== 'production' ? mockData : null,
      triggeredBy: adminIdentity,
    });

    return res.status(200).json({
      success: true,
      message: 'Synchronization completed successfully.',
      data: result,
    });
  } catch (error) {
    if (error.code === 'SYNC_IN_PROGRESS') {
      return res.status(409).json({
        success: false,
        message: 'A synchronization job is already running. Please wait for it to complete.',
        code: 'SYNC_IN_PROGRESS',
      });
    }
    next(error);
  }
};

/**
 * GET /api/admin/sync/status
 * Get real-time status of sync system, exchange source health, and pending conflict count.
 */
export const getAdminSyncStatus = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const [lastSync, sourceHealth, pendingConflictsCount, totalLogs] = await Promise.all([
      DataSyncLog.findOne().sort({ syncStartedAt: -1 }).lean(),
      adapterRegistry.getHealthStatus(),
      DividendConflict.countDocuments({ status: 'Pending' }),
      DataSyncLog.countDocuments(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        isSyncing: syncScheduler.isSyncing,
        activeJobId: syncScheduler.activeJobId,
        lastSync,
        sourceHealth,
        pendingConflictsCount,
        totalLogs,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/sync/logs
 * Retrieve paginated synchronization execution logs.
 */
export const getAdminSyncLogs = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { page = 1, limit = 15, status } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 15));
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (status && status !== 'All') {
      filter.status = status;
    }

    const [total, logs] = await Promise.all([
      DataSyncLog.countDocuments(filter),
      DataSyncLog.find(filter)
        .sort({ syncStartedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      count: logs.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
      data: logs,
    });
  } catch (error) {
    next(error);
  }
};
