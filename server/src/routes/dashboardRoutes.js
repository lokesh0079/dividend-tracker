import express from 'express';
import { getDashboardStats } from '../controllers/dividendController.js';

const router = express.Router();

router.get('/stats', getDashboardStats);

export default router;
