import express from 'express';
import {
  getAdminDividends,
  getAdminDividendById,
  createAdminDividend,
  updateAdminDividend,
  deleteAdminDividend,
  publishAdminDividend,
  unpublishAdminDividend,
} from '../controllers/adminDividendController.js';
import {
  triggerAdminSync,
  getAdminSyncStatus,
  getAdminSyncLogs,
} from '../controllers/adminSyncController.js';
import {
  getAdminConflicts,
  getAdminConflictById,
  resolveAdminConflict,
} from '../controllers/adminConflictController.js';
import {
  getAdminMonitoring,
  getAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  getUpstoxTokenHealth,
} from '../controllers/adminMonitoringController.js';
import { protect, adminOnly } from '../middleware/authMiddleware.js';

const router = express.Router();

// Enforce JWT authentication and administrator role on ALL admin endpoints
router.use(protect, adminOnly);

// Administrator Dividend CRUD operations
router.route('/dividends')
  .get(getAdminDividends)
  .post(createAdminDividend);

router.route('/dividends/:id')
  .get(getAdminDividendById)
  .put(updateAdminDividend)
  .delete(deleteAdminDividend);

// Publication lifecycle operations
router.patch('/dividends/:id/publish', publishAdminDividend);
router.patch('/dividends/:id/unpublish', unpublishAdminDividend);

// Automated Sync Operations
router.post('/sync/trigger', triggerAdminSync);
router.get('/sync/status', getAdminSyncStatus);
router.get('/sync/logs', getAdminSyncLogs);

// Conflict Detection & Resolution Operations
router.get('/conflicts', getAdminConflicts);
router.get('/conflicts/:id', getAdminConflictById);
router.patch('/conflicts/:id/resolve', resolveAdminConflict);

// Background Job Monitoring & Administrator Notifications
router.get('/monitoring', getAdminMonitoring);
router.get('/notifications', getAdminNotifications);
router.patch('/notifications/read-all', markAllAdminNotificationsRead);
router.patch('/notifications/:id/read', markAdminNotificationRead);

// Upstox Integration Health
router.get('/upstox/token-health', getUpstoxTokenHealth);

export default router;
