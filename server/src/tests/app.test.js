import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { getTrustedOrigins, getCSRFCookieOptions } from '../middleware/csrfMiddleware.js';

describe('Dividend Tracker API - Health & Guard Tests', () => {
  it('GET /api/health should return 200 with service information and DB status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('healthy');
    expect(res.body.service).toBe('Dividend Tracker API');
    expect(res.body.marketFocus).toContain('NSE & BSE');
    expect(res.body.database).toBeDefined();
  });

  it('GET /api/dividends handles disconnected database gracefully with 503', async () => {
    const res = await request(app).get('/api/dividends');
    // When DB is disconnected in unit tests without mongoServer, returns 503 Service Unavailable
    expect([200, 503]).toContain(res.status);
    if (res.status === 503) {
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Database service is currently unavailable');
    }
  });

  it('GET /unknown-route should return 404 with error message', async () => {
    const res = await request(app).get('/api/unknown-endpoint-xyz');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Resource Not Found');
  });

  it('verifies security headers (helmet)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-dns-prefetch-control']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects untrusted CORS origin and excludes localhost from production trusted origins', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevClient = process.env.CLIENT_URL;
    const prevAllowed = process.env.ALLOWED_ORIGINS;
    try {
      process.env.NODE_ENV = 'production';
      process.env.CLIENT_URL = 'https://app.dividendtracker.in';
      process.env.ALLOWED_ORIGINS = 'https://www.dividendtracker.in';
      const origins = getTrustedOrigins();
      expect(origins).toEqual(['https://app.dividendtracker.in', 'https://www.dividendtracker.in']);
      expect(origins).not.toContain('http://localhost:5173');
      const cookieOpts = getCSRFCookieOptions();
      expect(cookieOpts.secure).toBe(true);
      expect(cookieOpts.sameSite).toBe('strict');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevClient === undefined) delete process.env.CLIENT_URL;
      else process.env.CLIENT_URL = prevClient;
      if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
      else process.env.ALLOWED_ORIGINS = prevAllowed;
    }

    const corsBlocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-phishing.example.com');
    expect(corsBlocked.headers['access-control-allow-origin']).toBeUndefined();

    const blockedWrite = await request(app)
      .post('/api/user/auth/login')
      .set('Origin', 'https://evil-phishing.example.com')
      .send({ email: 'x@example.com', password: 'Password123!' });
    expect(blockedWrite.status).toBe(403);
    expect(blockedWrite.headers['access-control-allow-origin']).toBeUndefined();
  });
});
