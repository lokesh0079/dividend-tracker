import crypto from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * Strong backend-only CSRF HMAC signing secret
 */
const getCSRFSecret = () =>
  process.env.CSRF_SECRET ||
  (process.env.JWT_SECRET
    ? `${process.env.JWT_SECRET}_csrf_secret_salt_2026`
    : 'super_secret_csrf_signing_key_dividend_tracker_2026');

/**
 * Determine cookie name adhering to __Host- prefix in production
 * RFC 6265bis requirements for __Host-:
 * 1. Must start with __Host-
 * 2. Must be set with Secure attribute (HTTPS)
 * 3. Must NOT contain a Domain attribute
 * 4. Must set Path=/
 */
export function getCookieName(baseName) {
  const isProd = process.env.NODE_ENV === 'production';
  return isProd ? `__Host-${baseName}` : baseName;
}

export function getJWTCookieName() {
  return getCookieName('dt_token');
}

export function getCSRFCookieName() {
  return getCookieName('dt_csrf');
}

/**
 * Cookie options for the readable CSRF token
 * Note: Domain attribute is deliberately omitted to support __Host- prefix in production
 */
export function getCSRFCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? 'strict' : 'lax');
  return {
    httpOnly: false, // Double-submit pattern: client reads and passes in X-CSRF-Token header
    secure: isProd || sameSite === 'none', // Requires HTTPS in production or SameSite=None
    sameSite,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000, // 24 hours matching token expiration
  };
}

/**
 * Generate a cryptographically secure, signed, and session-bound CSRF token
 * Format: [randomHex].[timestamp].[sessionBinding].[hmacSignature]
 *
 * @param {string} sessionBinding - 'anonymous' for pre-auth/login or user._id for authenticated sessions
 * @returns {string} Signed CSRF token
 */
export function generateCSRFToken(sessionBinding = 'anonymous', timestampOverride = null) {
  const randomBytes = crypto.randomBytes(32).toString('hex');
  const timestamp = timestampOverride ? String(timestampOverride) : Date.now().toString();
  const binding = String(sessionBinding || 'anonymous');
  const payload = `${randomBytes}.${timestamp}.${binding}`;
  const signature = crypto
    .createHmac('sha256', getCSRFSecret())
    .update(payload)
    .digest('hex');

  return `${payload}.${signature}`;
}

/**
 * Verify CSRF token signature and expiration
 *
 * @param {string} token
 * @returns {object|null} Verification result or null if invalid
 */
export function verifyCSRFTokenSignature(token) {
  if (typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 4) return null;

  const [randomBytes, timestampStr, sessionBinding, signature] = parts;
  if (!randomBytes || !timestampStr || !sessionBinding || !signature) return null;

  const payload = `${randomBytes}.${timestampStr}.${sessionBinding}`;
  const expectedSignature = crypto
    .createHmac('sha256', getCSRFSecret())
    .update(payload)
    .digest('hex');

  const sigBuffer = Buffer.from(signature, 'utf-8');
  const expectedSigBuffer = Buffer.from(expectedSignature, 'utf-8');

  // Constant-time signature comparison eliminates timing side-channel attacks
  if (
    sigBuffer.length !== expectedSigBuffer.length ||
    !crypto.timingSafeEqual(sigBuffer, expectedSigBuffer)
  ) {
    return null;
  }

  const timestamp = parseInt(timestampStr, 10);
  const maxAge = 24 * 60 * 60 * 1000; // 24-hour expiration window
  if (isNaN(timestamp) || Date.now() - timestamp > maxAge || timestamp > Date.now() + 60000) {
    return { expired: true, sessionBinding };
  }

  return {
    valid: true,
    randomBytes,
    timestamp,
    sessionBinding,
  };
}

/**
 * Explicit trusted-origin allowlist
 */
export function getTrustedOrigins() {
  const isProd = process.env.NODE_ENV === 'production';
  const origins = [];
  if (process.env.CLIENT_URL) {
    origins.push(process.env.CLIENT_URL.trim());
  }
  if (!isProd) {
    origins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  if (process.env.ALLOWED_ORIGINS) {
    process.env.ALLOWED_ORIGINS.split(',').forEach((o) => {
      const trimmed = o.trim();
      if (trimmed) origins.push(trimmed);
    });
  }
  return [...new Set(origins.filter(Boolean))];
}

/**
 * Validate request Origin and Referer headers against trusted-origin allowlist
 */
export function validateRequestOrigin(req) {
  const trusted = getTrustedOrigins();
  const origin = req.headers['origin'];
  const referer = req.headers['referer'];

  // If Origin header is present, validate strictly against allowlist
  if (origin) {
    if (!trusted.includes(origin)) {
      return { valid: false, reason: 'origin' };
    }
    return { valid: true };
  }

  // If Referer header is present and Origin is missing, validate parsed origin
  if (referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (!trusted.includes(refererOrigin)) {
        return { valid: false, reason: 'referer' };
      }
    } catch {
      return { valid: false, reason: 'referer' };
    }
    return { valid: true };
  }

  // Non-browser or direct server-to-server calls where Origin/Referer are absent
  return { valid: true };
}

/**
 * CSRF Protection Middleware
 *
 * Implements Signed Session-Bound Double-Submit Cookie + Request Origin Protection:
 * 1. Safe methods (GET, HEAD, OPTIONS) pass through without alteration.
 * 2. Origin/Referer validated against trusted allowlist.
 * 3. Both cookie (dt_csrf / __Host-dt_csrf) and header (X-CSRF-Token) must match in constant time.
 * 4. HMAC-SHA-256 signature is verified in constant time.
 * 5. Token freshness (24h TTL) is validated.
 * 6. Session Binding:
 *    - Authenticated requests: token must be bound to authenticated user's ID.
 *    - Pre-auth requests (login): token must be bound to 'anonymous'.
 */
export function verifyCSRF(req, res, next) {
  // Safe HTTP methods do not alter server state
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  // 1. Request-origin validation
  const originCheck = validateRequestOrigin(req);
  if (!originCheck.valid) {
    const errorMsg =
      originCheck.reason === 'referer'
        ? 'Access denied: Untrusted request referer.'
        : 'Access denied: Untrusted request origin.';
    return res.status(403).json({
      success: false,
      message: errorMsg,
      code: 'UNTRUSTED_ORIGIN',
    });
  }

  // 2. Extract header and cookie tokens
  const headerToken = req.headers['x-csrf-token'] || req.headers['x-xsrf-token'];
  const csrfCookieName = getCSRFCookieName();
  const cookieToken = req.cookies?.[csrfCookieName] || req.cookies?.dt_csrf;

  if (!headerToken || !cookieToken) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Missing CSRF protection token in header or cookie.',
      code: 'EBADCSRFTOKEN',
    });
  }

  if (typeof headerToken !== 'string' || typeof cookieToken !== 'string') {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Malformed CSRF token format.',
      code: 'EBADCSRFTOKEN',
    });
  }

  // 3. Constant-time comparison between cookie token and header token
  const headerBuffer = Buffer.from(headerToken, 'utf-8');
  const cookieBuffer = Buffer.from(cookieToken, 'utf-8');

  if (
    headerBuffer.length !== cookieBuffer.length ||
    !crypto.timingSafeEqual(headerBuffer, cookieBuffer)
  ) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: CSRF token mismatch.',
      code: 'EBADCSRFTOKEN',
    });
  }

  // 4. Verify HMAC-SHA-256 signature & expiration
  const verification = verifyCSRFTokenSignature(headerToken);
  if (!verification) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Invalid CSRF token signature or format.',
      code: 'EBADCSRFTOKEN',
    });
  }

  if (verification.expired) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: CSRF token has expired.',
      code: 'EBADCSRFTOKEN',
    });
  }

  // 5. Verify Session Binding against authenticated JWT if present
  const jwtCookieName = getJWTCookieName();
  const rawJWT =
    (req.cookies && (req.cookies[jwtCookieName] || req.cookies?.dt_token)) ||
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.split(' ')[1]
      : null);

  let authenticatedUserId = null;
  if (rawJWT) {
    try {
      const decoded = jwt.verify(
        rawJWT,
        process.env.JWT_SECRET || 'super_secret_jwt_key_change_in_production_dividend_tracker'
      );
      if (decoded && decoded.id) {
        authenticatedUserId = String(decoded.id);
      }
    } catch {
      // If JWT is invalid/expired, authMiddleware will reject with 401 later
    }
  }

  if (authenticatedUserId) {
    // Authenticated request: CSRF token MUST be bound to this specific user ID
    if (verification.sessionBinding !== authenticatedUserId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: CSRF token does not match authenticated user session.',
        code: 'EBADCSRFTOKEN',
      });
    }
  } else {
    // Unauthenticated operation (such as login): CSRF token MUST be bound to 'anonymous'
    if (verification.sessionBinding !== 'anonymous') {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Pre-authentication CSRF token required for unauthenticated operations.',
        code: 'EBADCSRFTOKEN',
      });
    }
  }

  next();
}

export default verifyCSRF;
