import express from 'express';
import {
  login,
  getMe,
  logout,
  getAdminOverview,
  getCSRFToken,
} from '../controllers/authController.js';
import { protect, adminOnly } from '../middleware/authMiddleware.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Public auth endpoints
router.get('/csrf-token', getCSRFToken);
router.post('/login', authLimiter, login);

// Authenticated session endpoints
router.get('/me', protect, getMe);
router.post('/logout', protect, logout);

// Protected admin metrics
router.get('/admin-overview', protect, adminOnly, getAdminOverview);

export default router;
