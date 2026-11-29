import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RevokedToken, { hashToken } from '../models/RevokedToken.js';
import { isDatabaseConnected } from '../config/db.js';
import { getJWTCookieName } from './csrfMiddleware.js';

/**
 * Protect routes: verifies Bearer JWT token from Authorization header or cookie.
 * Verifies token signature, checks token revocation denylist, and validates user claims.
 * Attaches authenticated user object (without password) and raw token to req.
 */
export const protect = async (req, res, next) => {
  let token;
  const jwtCookieName = getJWTCookieName();

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer ')
  ) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && (req.cookies[jwtCookieName] || req.cookies.dt_token)) {
    token = req.cookies[jwtCookieName] || req.cookies.dt_token;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. No authentication token provided.',
      code: 'NO_TOKEN',
    });
  }

  try {
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'super_secret_jwt_key_change_in_production_dividend_tracker'
    );

    // 1. Server-side token invalidation check: has this token been revoked?
    if (isDatabaseConnected()) {
      const isRevoked = await RevokedToken.findOne({ tokenHash: hashToken(token) });
      if (isRevoked) {
        return res.status(401).json({
          success: false,
          message: 'This authentication token has been invalidated (logged out). Please sign in again.',
          code: 'TOKEN_REVOKED',
        });
      }

      // 2. Load fresh user record
      const user = await User.findById(decoded.id).select('-password');
      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'The user belonging to this authentication token no longer exists.',
          code: 'USER_NOT_FOUND',
        });
      }

      // 3. Password reset invalidation: check if password was changed after token issuance
      if (user.passwordChangedAt && decoded.iat) {
        const tokenIssuedAtMs = decoded.iat * 1000;
        const passwordChangedAtMs = user.passwordChangedAt.getTime();
        if (tokenIssuedAtMs < passwordChangedAtMs) {
          return res.status(401).json({
            success: false,
            message: 'User credentials recently changed. Please sign in again.',
            code: 'PASSWORD_CHANGED',
          });
        }
      }

      req.user = user;
    } else {
      // In offline/detached state, use claims from verified token
      req.user = {
        _id: decoded.id,
        id: decoded.id,
        role: decoded.role,
        email: decoded.email,
        name: decoded.name || 'Administrator',
      };
    }

    req.token = token;
    req.tokenExp = decoded.exp ? new Date(decoded.exp * 1000) : null;

    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Authentication token has expired. Please log in again.',
        code: 'TOKEN_EXPIRED',
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Invalid or malformed authentication token.',
      code: 'INVALID_TOKEN',
    });
  }
};

/**
 * Restricts access to authorized administrators only (role === 'admin').
 */
export const adminOnly = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Forbidden. Administrator privileges required to access this resource.',
      code: 'ADMIN_ONLY',
    });
  }
  next();
};
