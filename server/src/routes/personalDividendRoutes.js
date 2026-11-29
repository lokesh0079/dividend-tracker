import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  getPersonalDividendCalendar,
  getUnifiedDividends,
  getPersonalScannerStatus,
  getPersonalDividendById,
  verifyPersonalDividendEvent,
} from '../controllers/personalDividendController.js';

const router = express.Router();

// Enforce strict user-level authentication on ALL personal dividend endpoints
router.use(protect);

router.get('/unified', getUnifiedDividends);
router.get('/calendar', getPersonalDividendCalendar);
router.get('/scanner/status', getPersonalScannerStatus);
router.get('/:id', getPersonalDividendById);
router.patch('/:id/verify', verifyPersonalDividendEvent);

export default router;
