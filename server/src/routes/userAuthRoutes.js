import express from 'express';
import {
  registerUser,
  loginUser,
  getUserMe,
  logoutUser,
} from '../controllers/userAuthController.js';
import { protect } from '../middleware/authMiddleware.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Public registration & login for regular end-users
router.post('/register', authLimiter, registerUser);
router.post('/login', authLimiter, loginUser);

// Authenticated session routes for end-users
router.get('/me', protect, getUserMe);
router.post('/logout', protect, logoutUser);

export default router;
