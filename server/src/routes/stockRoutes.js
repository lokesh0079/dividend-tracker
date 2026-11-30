import express from 'express';
import { getStocks, getStockBySymbol, searchInvestments } from '../controllers/stockController.js';

const router = express.Router();

router.get('/', getStocks);
router.get('/investments', searchInvestments);
router.get('/:symbol', getStockBySymbol);

export default router;
