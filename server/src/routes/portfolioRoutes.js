import express from 'express';
import {
  getPortfolio,
  addHolding,
  updateHolding,
  deleteHolding,
  getTransactions,
  addTransaction,
  deleteTransaction,
  getPortfolioDividends,
  getPortfolioNotifications,
  markPortfolioNotificationRead,
  markAllPortfolioNotificationsRead,
  getNotificationPreferences,
  updateNotificationPreferences,
} from '../controllers/portfolioController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Require user authentication for all portfolio operations
router.use(protect);

router.get('/', getPortfolio);
router.post('/holdings', addHolding);
router.put('/holdings/:holdingId', updateHolding);
router.delete('/holdings/:holdingId', deleteHolding);

router.get('/transactions', getTransactions);
router.post('/transactions', addTransaction);
router.delete('/transactions/:transactionId', deleteTransaction);

router.get('/dividends', getPortfolioDividends);

router.get('/notifications', getPortfolioNotifications);
router.get('/notifications/preferences', getNotificationPreferences);
router.put('/notifications/preferences', updateNotificationPreferences);
router.patch('/notifications/read-all', markAllPortfolioNotificationsRead);
router.patch('/notifications/:id/read', markPortfolioNotificationRead);

export default router;
