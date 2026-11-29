/**
 * User Authentication Controller
 * Provides separate, secure end-user registration and login.
 * Issues HttpOnly session cookies, binds signed CSRF tokens, and applies bcrypt hashing.
 * Guarantees regular users receive role 'user' and can never access administrator endpoints.
 */
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RevokedToken, { hashToken } from '../models/RevokedToken.js';
import { isDatabaseConnected } from '../config/db.js';
import {
  generateCSRFToken,
  getCSRFCookieOptions,
  getJWTCookieName,
  getCSRFCookieName,
} from '../middleware/csrfMiddleware.js';
import { getJWTCookieOptions } from './authController.js';

const getJWTSecret = () =>
  process.env.JWT_SECRET || 'super_secret_jwt_key_change_in_production_dividend_tracker';

/**
 * Register a new end-user
 * POST /api/user/auth/register
 */
export const registerUser = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { name, email, password, inviteCode } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Name is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!email || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!password || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Optional private-beta invite gate (enforced when BETA_INVITE_CODE or BETA_ALLOWED_EMAILS is set)
    const configuredInvite = (process.env.BETA_INVITE_CODE || '').trim();
    const allowedEmailsRaw = (process.env.BETA_ALLOWED_EMAILS || '').trim();
    if (configuredInvite || allowedEmailsRaw) {
      const allowedSet = new Set(
        allowedEmailsRaw
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      );
      const emailAllowed = allowedSet.size > 0 && allowedSet.has(normalizedEmail);
      const codeAllowed = configuredInvite && String(inviteCode || '').trim() === configuredInvite;
      if (!emailAllowed && !codeAllowed) {
        return res.status(403).json({
          success: false,
          message: 'Private beta registration requires a valid invite code or an invited email address.',
          code: 'BETA_INVITE_REQUIRED',
        });
      }
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists. Please sign in.',
        code: 'USER_EXISTS',
      });
    }

    // STRICT ROLE ENFORCEMENT: Public registration ALWAYS assigns role 'user'
    const newUser = new User({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: 'user', // Cannot be elevated via registration payload
    });

    await newUser.save();

    // Issue JWT Token
    const token = jwt.sign(
      {
        id: newUser._id,
        email: newUser.email,
        role: newUser.role,
        name: newUser.name,
      },
      getJWTSecret(),
      { expiresIn: '7d' }
    );

    // Set HttpOnly session cookie
    const jwtCookieName = getJWTCookieName();
    const csrfCookieName = getCSRFCookieName();

    res.cookie(jwtCookieName, token, getJWTCookieOptions());
    if (jwtCookieName !== 'dt_token') {
      res.cookie('dt_token', token, getJWTCookieOptions());
    }

    // Issue session-bound CSRF token
    const csrfToken = generateCSRFToken(newUser._id.toString());
    res.cookie(csrfCookieName, csrfToken, getCSRFCookieOptions());
    if (csrfCookieName !== 'dt_csrf') {
      res.cookie('dt_csrf', csrfToken, getCSRFCookieOptions());
    }

    return res.status(201).json({
      success: true,
      message: 'Account registered successfully.',
      csrfToken,
      user: {
        id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * End-user login
 * POST /api/user/auth/login
 */
export const loginUser = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    user.lastLogin = new Date();
    await user.save({ validateModifiedOnly: true });

    // Issue JWT Token
    const token = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      getJWTSecret(),
      { expiresIn: '7d' }
    );

    const jwtCookieName = getJWTCookieName();
    const csrfCookieName = getCSRFCookieName();

    res.cookie(jwtCookieName, token, getJWTCookieOptions());
    if (jwtCookieName !== 'dt_token') {
      res.cookie('dt_token', token, getJWTCookieOptions());
    }

    const csrfToken = generateCSRFToken(user._id.toString());
    res.cookie(csrfCookieName, csrfToken, getCSRFCookieOptions());
    if (csrfCookieName !== 'dt_csrf') {
      res.cookie('dt_csrf', csrfToken, getCSRFCookieOptions());
    }

    return res.status(200).json({
      success: true,
      message: 'Logged in successfully.',
      csrfToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * End-user session verification
 * GET /api/user/auth/me
 */
export const getUserMe = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      user: {
        id: req.user._id || req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * End-user logout
 * POST /api/user/auth/logout
 */
export const logoutUser = async (req, res, next) => {
  try {
    const jwtCookieName = getJWTCookieName();
    const csrfCookieName = getCSRFCookieName();
    const rawToken = req.token || req.cookies?.[jwtCookieName] || req.cookies?.dt_token;

    if (rawToken && isDatabaseConnected()) {
      const tokenHash = hashToken(rawToken);
      const expiresAt = req.tokenExp || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await RevokedToken.findOneAndUpdate(
        { tokenHash },
        {
          tokenHash,
          userId: req.user?._id || req.user?.id,
          revokedAt: new Date(),
          expiresAt,
        },
        { upsert: true, returnDocument: 'after' }
      );
    }

    res.clearCookie(jwtCookieName, getJWTCookieOptions());
    res.clearCookie(csrfCookieName, getCSRFCookieOptions());
    res.clearCookie('dt_token', getJWTCookieOptions());
    res.clearCookie('dt_csrf', getCSRFCookieOptions());

    return res.status(200).json({
      success: true,
      message: 'Signed out successfully.',
    });
  } catch (error) {
    next(error);
  }
};
