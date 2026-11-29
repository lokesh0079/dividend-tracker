import express from 'express';
import {
  getPrices,
  getQuote,
  getIndices,
  getHistory,
  getSnapshots,
  getMarketStatus,
} from '../controllers/marketController.js';

const router = express.Router();

router.get('/prices', getPrices);
router.get('/snapshots', getSnapshots);
router.get('/quote/:symbol', getQuote);
router.get('/history/:symbol', getHistory);
router.get('/indices', getIndices);
router.get('/status', getMarketStatus);

export default router;
