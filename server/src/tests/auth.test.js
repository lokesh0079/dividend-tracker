import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../app.js';
import User from '../models/User.js';
import Dividend from '../models/Dividend.js';
import Stock from '../models/Stock.js';
import RevokedToken from '../models/RevokedToken.js';
import {
  generateCSRFToken,
  getJWTCookieName,
  getCSRFCookieName,
} from '../middleware/csrfMiddleware.js';

let mongoServer;
const TEST_JWT_SECRET = 'test_jwt_secret_for_auth_verification_stage_4';

// Helper to obtain fresh CSRF token and cookie for testing state-changing requests
async function getCSRF(authCookie = null) {
  const req = request(app).get('/api/auth/csrf-token');
  if (authCookie) {
    req.set('Cookie', authCookie);
  }
  const res = await req;
  const csrfCookieName = getCSRFCookieName();
  const csrfCookie = res.headers['set-cookie']?.find((c) =>
    c.startsWith(`${csrfCookieName}=`) || c.startsWith('dt_csrf=')
  );
  return {
    token: res.body.csrfToken,
    cookie: csrfCookie ? csrfCookie.split(';')[0] : `${csrfCookieName}=${res.body.csrfToken}`,
  };
}

beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';

  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);

  await User.init();
  await Dividend.init();
  await Stock.init();
  await RevokedToken.init();
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await User.deleteMany({});
  await Dividend.deleteMany({});
  await Stock.deleteMany({});
  await RevokedToken.deleteMany({});

  // Seed standard admin user
  const admin = new User({
    name: 'Verified Administrator',
    email: 'admin@dividendtracker.in',
    password: 'AdminPassword2026!',
    role: 'admin',
  });
  await admin.save();

  // Seed second admin user for cross-session testing
  const admin2 = new User({
    name: 'Secondary Administrator',
    email: 'admin2@dividendtracker.in',
    password: 'Admin2Password2026!',
    role: 'admin',
  });
  await admin2.save();

  // Seed standard normal user (non-admin)
  const regularUser = new User({
    name: 'Regular Public User',
    email: 'user@public.in',
    password: 'UserPassword2026!',
    role: 'user',
  });
  await regularUser.save();
});

describe('Phase 4 - Signed CSRF, Origin Protection & Authentication Test Suite', () => {
  /* ====================================================================
   * 1. SIGNED CSRF & ORIGIN PROTECTION TESTS
   * ==================================================================== */
  it('1. CSRF Rejection: POST request without CSRF token returns 403 Forbidden', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('Missing CSRF protection token');
  });

  it('2. CSRF Rejection: POST request with token mismatch returns 403 Forbidden', async () => {
    const csrf = await getCSRF();
    const forgedToken = generateCSRFToken('anonymous');

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', forgedToken) // Mismatched header
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('CSRF token mismatch');
  });

  it('3. CSRF Rejection: Invalid HMAC signature returns 403 Forbidden', async () => {
    const csrf = await getCSRF();
    const parts = csrf.token.split('.');
    // Corrupt the HMAC signature
    const corruptedToken = `${parts[0]}.${parts[1]}.${parts[2]}.badsignature1234567890abcdef1234567890abcdef1234567890abcdef12345678`;

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', `${getCSRFCookieName()}=${corruptedToken}`)
      .set('X-CSRF-Token', corruptedToken)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('Invalid CSRF token signature');
  });

  it('4. CSRF Rejection: Forged cookie/header pair created with external secret returns 403 Forbidden', async () => {
    // Generate token signed with an unauthorized external key
    const forgedToken = '1111111111111111111111111111111111111111111111111111111111111111.' +
      Date.now() +
      '.anonymous.2222222222222222222222222222222222222222222222222222222222222222';

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', `${getCSRFCookieName()}=${forgedToken}`)
      .set('X-CSRF-Token', forgedToken)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('Invalid CSRF token signature');
  });

  it('5. CSRF Rejection: Cross-session CSRF token reuse across different user sessions is rejected', async () => {
    // Admin 1 logs in and receives token bound to Admin 1
    const preAuthCsrf = await getCSRF();
    const loginRes1 = await request(app)
      .post('/api/auth/login')
      .set('Cookie', preAuthCsrf.cookie)
      .set('X-CSRF-Token', preAuthCsrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const admin1Token = loginRes1.body.token;
    const admin1CsrfToken = loginRes1.body.csrfToken;

    // Admin 2 logs in and receives session for Admin 2
    const loginRes2 = await request(app)
      .post('/api/auth/login')
      .set('Cookie', preAuthCsrf.cookie)
      .set('X-CSRF-Token', preAuthCsrf.token)
      .send({
        email: 'admin2@dividendtracker.in',
        password: 'Admin2Password2026!',
      });

    const admin2JwtCookie = loginRes2.headers['set-cookie']
      ?.find((c) => c.startsWith(`${getJWTCookieName()}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];

    // Attacker attempts to use Admin 1's CSRF token inside Admin 2's session
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `${admin2JwtCookie}; ${getCSRFCookieName()}=${admin1CsrfToken}`)
      .set('X-CSRF-Token', admin1CsrfToken);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('does not match authenticated user session');
  });

  it('6. CSRF Rejection: Pre-authentication anonymous CSRF token rejected on authenticated endpoints', async () => {
    const preAuthCsrf = await getCSRF();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', preAuthCsrf.cookie)
      .set('X-CSRF-Token', preAuthCsrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const jwtCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${getJWTCookieName()}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];

    // Attempting to use anonymous pre-auth CSRF token for authenticated logout
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `${jwtCookie}; ${preAuthCsrf.cookie}`)
      .set('X-CSRF-Token', preAuthCsrf.token);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('does not match authenticated user session');
  });

  it('7. CSRF Rejection: Expired CSRF token (> 24 hours) returns 403 Forbidden', async () => {
    // Generate token with timestamp from 25 hours ago
    const pastTimestamp = Date.now() - 25 * 60 * 60 * 1000;
    const expiredToken = generateCSRFToken('anonymous', pastTimestamp);

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', `${getCSRFCookieName()}=${expiredToken}`)
      .set('X-CSRF-Token', expiredToken)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
    expect(res.body.message).toContain('CSRF token has expired');
  });

  it('8. Origin Protection: State-changing request with untrusted Origin returns 403 Forbidden', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://malicious-attacker-domain.com')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('UNTRUSTED_ORIGIN');
    expect(res.body.message).toContain('Untrusted request origin');
  });

  it('9. Origin Protection: State-changing request with untrusted Referer returns 403 Forbidden', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Referer', 'https://malicious-attacker-domain.com/phish')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('UNTRUSTED_ORIGIN');
    expect(res.body.message).toContain('Untrusted request referer');
  });

  it('10. Origin Protection: State-changing request with trusted Origin succeeds', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('11. GET /api/auth/csrf-token issues signed 4-part CSRF token and sets cookie', async () => {
    const res = await request(app).get('/api/auth/csrf-token');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.csrfToken).toBe('string');

    // Format check: [randomHex].[timestamp].[sessionBinding].[signature]
    const parts = res.body.csrfToken.split('.');
    expect(parts.length).toBe(4);
    expect(parts[0].length).toBe(64); // 32 random bytes
    expect(Number(parts[1])).toBeGreaterThan(0); // timestamp
    expect(parts[2]).toBe('anonymous'); // sessionBinding for unauthenticated
    expect(parts[3].length).toBe(64); // HMAC-SHA-256 signature

    const csrfCookie = res.headers['set-cookie']?.find((c) =>
      c.startsWith(`${getCSRFCookieName()}=`) || c.startsWith('dt_csrf=')
    );
    expect(csrfCookie).toBeDefined();
    expect(csrfCookie).toContain(res.body.csrfToken);
  });

  it('12. Safe HTTP methods (GET, HEAD, OPTIONS) do not require CSRF token', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
  });

  /* ====================================================================
   * 2. LOGIN & HTTPONLY COOKIE ISSUANCE
   * ==================================================================== */
  it('13. Successful login: sets HttpOnly JWT cookie and returns user profile without password', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user).toBeDefined();
    expect(res.body.user.email).toBe('admin@dividendtracker.in');
    expect(res.body.user.role).toBe('admin');
    expect(res.body.user.password).toBeUndefined();

    // Verify HttpOnly Cookie issuance
    const cookies = res.headers['set-cookie'];
    const jwtCookieName = getJWTCookieName();
    const jwtCookie = cookies?.find(
      (c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token=')
    );
    expect(jwtCookie).toBeDefined();
    expect(jwtCookie.toLowerCase()).toContain('httponly');
    expect(jwtCookie.toLowerCase()).toContain('path=/');

    // Verify newly issued CSRF token is bound to this user ID
    const userAdmin = await User.findOne({ email: 'admin@dividendtracker.in' });
    const parts = res.body.csrfToken.split('.');
    expect(parts[2]).toBe(userAdmin._id.toString());
  });

  it('14. Incorrect password: returns 401 Unauthorized and does not issue auth cookie', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'WrongPassword!',
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Invalid email or password');

    const jwtCookieName = getJWTCookieName();
    const jwtCookie = res.headers['set-cookie']?.find(
      (c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token=')
    );
    expect(jwtCookie).toBeUndefined();
  });

  it('15. Unknown administrator email: returns 401 Unauthorized', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'nonexistent@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Invalid email or password');
  });

  it('16. Missing or invalid input: returns 400 Bad Request', async () => {
    const csrf = await getCSRF();

    const res1 = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({ email: 'admin@dividendtracker.in' });
    expect(res1.status).toBe(400);

    const res2 = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({ password: 'Password123!' });
    expect(res2.status).toBe(400);
  });

  it('17. Non-admin role login rejection: returns 403 Forbidden', async () => {
    const csrf = await getCSRF();

    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'user@public.in',
        password: 'UserPassword2026!',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Access forbidden');
  });

  /* ====================================================================
   * 3. PROTECTED ROUTES VIA HTTPONLY COOKIE
   * ==================================================================== */
  it('18. GET /api/auth/me validates session using HttpOnly cookie (Page Refresh / Reload)', async () => {
    const csrf = await getCSRF();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const jwtCookieName = getJWTCookieName();
    const jwtCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', jwtCookie);

    expect(meRes.status).toBe(200);
    expect(meRes.body.success).toBe(true);
    expect(meRes.body.user.email).toBe('admin@dividendtracker.in');
    expect(meRes.body.user.role).toBe('admin');
  });

  it('19. Protected route without cookie or token: returns 401 Unauthorized', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('NO_TOKEN');
  });

  it('20. Protected route with malformed cookie: returns 401 Unauthorized', async () => {
    const jwtCookieName = getJWTCookieName();
    const res = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${jwtCookieName}=malformed.cookie.token`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });

  it('21. Protected route with expired cookie: returns 401 TOKEN_EXPIRED', async () => {
    const adminUser = await User.findOne({ email: 'admin@dividendtracker.in' });
    const expiredToken = jwt.sign(
      { id: adminUser._id, role: adminUser.role, email: adminUser.email },
      TEST_JWT_SECRET,
      { expiresIn: '-1s' }
    );

    const jwtCookieName = getJWTCookieName();
    const res = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${jwtCookieName}=${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  it('22. Role-based authorization: regular user cookie cannot access admin-overview (403 Forbidden)', async () => {
    const regularUser = await User.findOne({ email: 'user@public.in' });
    const userToken = jwt.sign(
      { id: regularUser._id, role: regularUser.role, email: regularUser.email },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );

    const jwtCookieName = getJWTCookieName();
    const res = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', `${jwtCookieName}=${userToken}`);

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Administrator privileges required');
  });

  it('23. Authorized admin accesses GET /api/auth/admin-overview via cookie: returns 200 with live metrics', async () => {
    const csrf = await getCSRF();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const jwtCookieName = getJWTCookieName();
    const jwtCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];

    const res = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', jwtCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.totalAnnouncements).toBeDefined();
    expect(res.body.data.publishedCount).toBeDefined();
  });

  /* ====================================================================
   * 4. LOGOUT, SERVER-SIDE REVOCATION & REJECTION TESTS
   * ==================================================================== */
  it('24. POST /api/auth/logout clears cookies, invalidates token server-side, and rejects reuse (401 TOKEN_REVOKED)', async () => {
    // 1. Login
    const csrf = await getCSRF();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const jwtCookieName = getJWTCookieName();
    const csrfCookieName = getCSRFCookieName();

    const jwtCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];
    const loggedInCsrfCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${csrfCookieName}=`) || c.startsWith('dt_csrf='))
      ?.split(';')[0];
    const csrfToken = loginRes.body.csrfToken;

    // 2. Verified access before logout
    const preCheck = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', jwtCookie);
    expect(preCheck.status).toBe(200);

    // 3. Perform logout with session-bound CSRF token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `${jwtCookie}; ${loggedInCsrfCookie}`)
      .set('X-CSRF-Token', csrfToken);

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.message).toContain('invalidated server-side');

    // Verify cookies are cleared
    const clearCookies = logoutRes.headers['set-cookie'];
    const clearedJwt = clearCookies?.find(
      (c) => c.startsWith(`${jwtCookieName}=;`) || c.startsWith('dt_token=;')
    );
    expect(clearedJwt).toBeDefined();

    // 4. Attempt reuse of exact same JWT cookie — MUST be rejected with 401 TOKEN_REVOKED
    const postLogoutRes = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', jwtCookie);

    expect(postLogoutRes.status).toBe(401);
    expect(postLogoutRes.body.code).toBe('TOKEN_REVOKED');
    expect(postLogoutRes.body.message).toContain('invalidated (logged out)');
  });

  /* ====================================================================
   * 5. PASSWORD RESET INVALIDATION TEST
   * ==================================================================== */
  it('25. Password reset invalidates active cookie sessions (401 PASSWORD_CHANGED)', async () => {
    const csrf = await getCSRF();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set('X-CSRF-Token', csrf.token)
      .send({
        email: 'admin@dividendtracker.in',
        password: 'AdminPassword2026!',
      });

    const jwtCookieName = getJWTCookieName();
    const jwtCookie = loginRes.headers['set-cookie']
      ?.find((c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token='))
      ?.split(';')[0];

    const preCheck = await request(app)
      .get('/api/auth/me')
      .set('Cookie', jwtCookie);
    expect(preCheck.status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 50));

    // Reset password
    const admin = await User.findOne({ email: 'admin@dividendtracker.in' });
    admin.password = 'BrandNewPassword2026!';
    await admin.save();

    // Old cookie session must now be rejected
    const postResetRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', jwtCookie);

    expect(postResetRes.status).toBe(401);
    expect(postResetRes.body.code).toBe('PASSWORD_CHANGED');
    expect(postResetRes.body.message).toContain('credentials recently changed');
  });

  /* ====================================================================
   * 6. CONTENT SECURITY POLICY & SECURITY HEADERS
   * ==================================================================== */
  it('26. Security Headers: Helmet Content-Security-Policy (CSP) headers are present on API responses', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    const cspHeader = res.headers['content-security-policy'];
    expect(cspHeader).toBeDefined();
    expect(cspHeader).toContain("default-src 'self'");
    expect(cspHeader).toContain("object-src 'none'");
  });
});
