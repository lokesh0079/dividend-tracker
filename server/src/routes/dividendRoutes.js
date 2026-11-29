import express from 'express';
import {
  getDividends,
  getUpcomingDividends,
  getHistoryDividends,
  getCalendarDividends,
  getDividendById,
} from '../controllers/dividendController.js';

const router = express.Router();

// Specific routes before param route
router.get('/upcoming', getUpcomingDividends);
router.get('/history', getHistoryDividends);
router.get('/calendar', getCalendarDividends);
router.get('/', getDividends);
router.get('/:id', getDividendById);

export default router;
