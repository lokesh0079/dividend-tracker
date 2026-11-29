import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Dividend from '../models/Dividend.js';
import Stock from '../models/Stock.js';
import DataSyncLog from '../models/DataSyncLog.js';
import DividendConflict from '../models/DividendConflict.js';
import RevokedToken, { hashToken } from '../models/RevokedToken.js';
import { isDatabaseConnected, getDatabaseStatus } from '../config/db.js';
import {
  generateCSRFToken,
  getCSRFCookieOptions,
  getJWTCookieName,
  getCSRFCookieName,
} from '../middleware/csrfMiddleware.js';

/**
 * Cookie options for the HttpOnly JWT session cookie
 */
export const getJWTCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? 'strict' : 'lax');
  return {
    httpOnly: true, // Prevents JavaScript access (immunizes against XSS token theft)
    secure: isProd || sameSite === 'none', // Requires HTTPS in production environment or SameSite=None
    sameSite, // Cross-origin isolation
    path: '/',
    // Note: Domain attribute is deliberately omitted to support __Host- prefix in production
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days matching JWT expiration
  };
};

/**
 * Generate signed JWT token
 */
export const generateToken = (user) => {
  return jwt.sign(
    {
      id: user._id || user.id,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    process.env.JWT_SECRET || 'super_secret_jwt_key_change_in_production_dividend_tracker',
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
};

/**
 * Public CSRF token generation endpoint
 * GET /api/auth/csrf-token
 */
export const getCSRFToken = async (req, res, next) => {
  try {
    const jwtCookieName = getJWTCookieName();
    const rawJWT =
      (req.cookies && (req.cookies[jwtCookieName] || req.cookies?.dt_token)) ||
      (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.split(' ')[1]
        : null);

    let sessionBinding = 'anonymous';
    if (rawJWT) {
      try {
        const decoded = jwt.verify(
          rawJWT,
          process.env.JWT_SECRET || 'super_secret_jwt_key_change_in_production_dividend_tracker'
        );
        if (decoded?.id) {
          sessionBinding = String(decoded.id);
        }
      } catch {
        sessionBinding = 'anonymous';
      }
    }

    const csrfToken = generateCSRFToken(sessionBinding);
    res.cookie(getCSRFCookieName(), csrfToken, getCSRFCookieOptions());
    res.status(200).json({
      success: true,
      csrfToken,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Administrator login
 * POST /api/auth/login
 */
export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Validate inputs
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide both email address and password.',
      });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address format.',
      });
    }

    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently offline. Administrator authentication is unavailable.',
      });
    }

    // Explicitly select password field (schema marks it as select: false)
    const user = await User.findOne({ email: trimmedEmail }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Role verification: only administrators permitted
    if (user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access forbidden. This portal is restricted to authorized administrators.',
      });
    }

    // Verify bcrypt password hash
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Update last login timestamp
    user.lastLogin = new Date();
    await user.save();

    // Issue JWT token and CSRF token bound to authenticated admin ID
    const token = generateToken(user);
    const csrfToken = generateCSRFToken(user._id.toString());

    // Set secure HttpOnly cookie for session authentication
    res.cookie(getJWTCookieName(), token, getJWTCookieOptions());

    // Set readable cookie for CSRF defense
    res.cookie(getCSRFCookieName(), csrfToken, getCSRFCookieOptions());

    res.status(200).json({
      success: true,
      message: 'Administrator authentication successful.',
      csrfToken,
      token, // Preserved for backwards-compatible test scripts & headless runners
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        lastLogin: user.lastLogin,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Current authenticated admin user details
 * GET /api/auth/me
 */
export const getMe = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      user: {
        id: req.user._id || req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        lastLogin: req.user.lastLogin || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Logout & Server-Side Token Revocation
 * POST /api/auth/logout
 */
export const logout = async (req, res, next) => {
  try {
    const jwtCookieName = getJWTCookieName();
    const csrfCookieName = getCSRFCookieName();
    const rawToken = req.token || req.cookies?.[jwtCookieName] || req.cookies?.dt_token;

    if (rawToken && isDatabaseConnected()) {
      const tokenHash = hashToken(rawToken);
      const expiresAt = req.tokenExp || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      // Persist revocation entry with TTL index matching token expiry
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

    // Clear session cookies (both canonical Host-prefixed in prod and standard in dev)
    res.clearCookie(jwtCookieName, getJWTCookieOptions());
    res.clearCookie(csrfCookieName, getCSRFCookieOptions());
    res.clearCookie('dt_token', getJWTCookieOptions());
    res.clearCookie('dt_csrf', getCSRFCookieOptions());

    res.status(200).json({
      success: true,
      message: 'Logged out successfully. Authentication token has been invalidated server-side.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Administrator dashboard metrics & system overview
 * GET /api/auth/admin-overview
 */
export const getAdminOverview = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(200).json({
        success: true,
        source: 'Disconnected State Cache',
        databaseStatus: getDatabaseStatus(),
        data: {
          totalAnnouncements: 0,
          publishedCount: 0,
          draftCount: 0,
          pendingReviewCount: 0,
          conflictCount: 0,
          stocksTracked: 0,
          recentlyAdded: [],
          lastSync: null,
        },
      });
    }

    const [
      totalAnnouncements,
      publishedCount,
      draftCount,
      pendingReviewCount,
      conflictCount,
      stocksTracked,
      recentlyAdded,
      lastSync,
    ] = await Promise.all([
      Dividend.countDocuments({ isArchived: { $ne: true } }),
      Dividend.countDocuments({ publicationStatus: 'Published', isArchived: { $ne: true } }),
      Dividend.countDocuments({ publicationStatus: 'Draft', isArchived: { $ne: true } }),
      Dividend.countDocuments({ verificationStatus: 'Pending_Review', isArchived: { $ne: true } }),
      DividendConflict.countDocuments({ status: 'Pending' }),
      Stock.countDocuments({}),
      Dividend.find({ isArchived: { $ne: true } }).sort({ createdAt: -1 }).limit(5).lean(),
      DataSyncLog.findOne().sort({ syncStartedAt: -1 }).lean(),
    ]);

    res.status(200).json({
      success: true,
      databaseStatus: getDatabaseStatus(),
      data: {
        totalAnnouncements,
        publishedCount,
        draftCount,
        pendingReviewCount,
        conflictCount,
        stocksTracked,
        recentlyAdded,
        lastSync: lastSync || {
          status: 'Configured',
          source: 'Exchange Regulatory Filings Feed',
          syncStartedAt: new Date(),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
