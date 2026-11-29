import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import User from '../models/User.js';
import Stock from '../models/Stock.js';
import Dividend from '../models/Dividend.js';
import Portfolio from '../models/Portfolio.js';
import RevokedToken from '../models/RevokedToken.js';
import marketDataService from '../services/marketDataService.js';
import MockMarketDataProvider from '../providers/market/MockMarketDataProvider.js';
import { DATA_CLASSIFICATIONS } from '../providers/market/BaseMarketDataProvider.js';
import {
  getJWTCookieName,
  getCSRFCookieName,
} from '../middleware/csrfMiddleware.js';

let mongoServer;
const TEST_JWT_SECRET = 'test_jwt_secret_for_phase7_market_and_portfolio';

// Helper to obtain fresh CSRF token and cookie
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

// Helper to build cookie header string from supertest response
function extractCookies(res) {
  const cookies = res.headers['set-cookie'] || [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';

  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);

  await User.init();
  await Stock.init();
  await Dividend.init();
  await Portfolio.init();
  await RevokedToken.init();
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await User.deleteMany({});
  await Stock.deleteMany({});
  await Dividend.deleteMany({});
  await Portfolio.deleteMany({});
  await RevokedToken.deleteMany({});

  // Seed reference stocks in MongoDB
  await Stock.create([
    {
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      currentPrice: 4120.0,
      previousClose: 4062.2,
      change: 57.8,
      changePercent: 1.42,
      dataClassification: 'END_OF_DAY',
      priceDataSource: 'NSE Official Closing Quote',
      priceLastUpdated: new Date(),
    },
    {
      symbol: 'INFY',
      name: 'Infosys Ltd.',
      exchange: 'NSE',
      currentPrice: 1890.0,
      previousClose: 1875.0,
      change: 15.0,
      changePercent: 0.8,
      dataClassification: 'END_OF_DAY',
      priceDataSource: 'NSE Official Closing Quote',
      priceLastUpdated: new Date(),
    },
  ]);

  marketDataService.clearCache();
  marketDataService.usePrimaryProvider();
});

describe('Phase 7 — Market Data Provider Architecture & Normalization', () => {
  it('1. Enforces strict data classification and validates delay consistency', () => {
    const mockProvider = new MockMarketDataProvider();

    // Valid quote with REAL_TIME
    const validQuote = mockProvider.formatQuote({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services',
      currentPrice: 4120,
      dataClassification: DATA_CLASSIFICATIONS.REAL_TIME,
      delayMinutes: 0,
    });
    expect(validQuote.dataClassification).toBe(DATA_CLASSIFICATIONS.REAL_TIME);

    // If delayMinutes > 0, demotes to DELAYED to never fake real-time
    const delayedQuote = mockProvider.formatQuote({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services',
      currentPrice: 4120,
      dataClassification: DATA_CLASSIFICATIONS.REAL_TIME,
      delayMinutes: 15,
    });
    expect(delayedQuote.dataClassification).toBe(DATA_CLASSIFICATIONS.DELAYED);
    expect(delayedQuote.delayMinutes).toBe(15);
  });

  it('2. Serves quotes from in-memory cache labeled with CACHED classification within TTL', async () => {
    // First request: gets quote from primary provider
    const quote1 = await marketDataService.getQuote('TCS');
    expect(quote1.stockSymbol).toBe('TCS');
    expect(quote1.currentPrice).toBe(4120);
    expect(quote1.dataClassification).toBe(DATA_CLASSIFICATIONS.END_OF_DAY);

    // Second request: served from cache within 60s TTL, classification must be CACHED
    const quote2 = await marketDataService.getQuote('TCS');
    expect(quote2.stockSymbol).toBe('TCS');
    expect(quote2.currentPrice).toBe(4120);
    expect(quote2.dataClassification).toBe(DATA_CLASSIFICATIONS.CACHED);
  });

  it('3. Handles provider failure gracefully without crashing and marks UNAVAILABLE', async () => {
    const mock = marketDataService.useMockProvider();
    mock.setDowntime(true);

    const quote = await marketDataService.getQuote('UNKNOWN_SYMBOL');
    expect(quote.dataClassification).toBe(DATA_CLASSIFICATIONS.UNAVAILABLE);
    expect(quote.currentPrice).toBe(0);
    expect(quote.errorMessage).toBeDefined();

    mock.setDowntime(false);
  });

  it('4. Simulates rate-limit (429) backoff handling on mock provider', async () => {
    const mock = new MockMarketDataProvider();
    mock.setRateLimited(true);

    await expect(mock.getQuote('TCS')).rejects.toThrow('Provider rate limit reached (429 Too Many Requests)');
  });

  it('5. REST GET /api/market/indices returns benchmark indices with classification', async () => {
    const res = await request(app).get('/api/market/indices');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.marketSession).toBeDefined();
    expect(res.body.data.nifty50).toBeDefined();
    expect(res.body.data.sensex).toBeDefined();
    expect(res.body.data.nifty50.dataClassification).toBe(DATA_CLASSIFICATIONS.DEMO);
    expect(res.body.data.sensex.dataClassification).toBe(DATA_CLASSIFICATIONS.DEMO);
  });

  it('6. REST GET /api/market/quote/:symbol returns single quote with classification', async () => {
    const res = await request(app).get('/api/market/quote/TCS');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.stockSymbol).toBe('TCS');
    expect(res.body.data.currentPrice).toBe(4120);
    expect(res.body.data.dataClassification).toBe(DATA_CLASSIFICATIONS.END_OF_DAY);
  });

  it('7. REST GET /api/market/history/:symbol returns historical series', async () => {
    const res = await request(app).get('/api/market/history/TCS?days=14');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.symbol).toBe('TCS');
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('8. REST GET /api/market/status returns operational status and provider health', async () => {
    const res = await request(app).get('/api/market/status');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.marketSession).toBeDefined();
    expect(res.body.provider.isHealthy).toBe(true);
  });
});

describe('Phase 7 — User Authentication & Role Separation', () => {
  it('9. Registers a regular user with role=user, hashed password, and HttpOnly cookie', async () => {
    const { token: csrfToken, cookie: csrfCookie } = await getCSRF();

    const res = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Jane Investor',
        email: 'jane@example.com',
        password: 'SecurePassword123!',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.user.role).toBe('user');
    expect(res.body.user.email).toBe('jane@example.com');
    expect(res.body.user.password).toBeUndefined();

    // Check Set-Cookie contains HttpOnly jwt token
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    const hasJwtCookie = setCookie.some((c) => c.includes('dt_token') || c.includes('__Host-dt_token'));
    expect(hasJwtCookie).toBe(true);

    // Verify password is encrypted in database
    const dbUser = await User.findOne({ email: 'jane@example.com' }).select('+password');
    expect(dbUser.password).not.toBe('SecurePassword123!');
    expect(dbUser.password.startsWith('$2')).toBe(true); // bcrypt hash
  });

  it('10. Rejects duplicate email registration with 409 USER_EXISTS', async () => {
    const { token: csrfToken, cookie: csrfCookie } = await getCSRF();

    await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'First User',
        email: 'duplicate@example.com',
        password: 'Password123!',
      });

    const res = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Second User',
        email: 'duplicate@example.com',
        password: 'Password123!',
      });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('USER_EXISTS');
  });

  it('11. Logs in registered user and verifies password mismatch rejection', async () => {
    const { token: csrfToken, cookie: csrfCookie } = await getCSRF();

    await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Login Test',
        email: 'logintest@example.com',
        password: 'CorrectPassword123!',
      });

    // Wrong password
    const wrongRes = await request(app)
      .post('/api/user/auth/login')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        email: 'logintest@example.com',
        password: 'WrongPassword!',
      });
    expect(wrongRes.status).toBe(401);

    // Correct password
    const okRes = await request(app)
      .post('/api/user/auth/login')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        email: 'logintest@example.com',
        password: 'CorrectPassword123!',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);
    expect(okRes.body.user.role).toBe('user');
  });

  it('12. Enforces role separation: Regular user is forbidden from admin endpoints', async () => {
    const { token: csrfToken, cookie: csrfCookie } = await getCSRF();

    const regRes = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Regular Guy',
        email: 'regular@example.com',
        password: 'Password123!',
      });

    const userCookieHeader = extractCookies(regRes);

    // Attempt to access admin overview
    const adminRes = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', userCookieHeader);

    expect(adminRes.status).toBe(403);
    expect(adminRes.body.code).toBe('ADMIN_ONLY');
  });

  it('13. Admin login endpoint strictly rejects regular user accounts with 403', async () => {
    const { token: csrfToken, cookie: csrfCookie } = await getCSRF();

    await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Not An Admin',
        email: 'notadmin@example.com',
        password: 'Password123!',
      });

    // Attempt to log in through admin portal /api/auth/login
    const res = await request(app)
      .post('/api/auth/login')
      .set('Cookie', csrfCookie)
      .set('X-CSRF-Token', csrfToken)
      .send({
        email: 'notadmin@example.com',
        password: 'Password123!',
      });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/restricted to authorized administrators/i);
  });
});

describe('Phase 7 — Portfolio Holdings Management & Valuations', () => {
  let user1Cookie;
  let user1Csrf;
  let user2Cookie;
  let user2Csrf;

  beforeEach(async () => {
    const { token: csrf1, cookie: csrfCookie1 } = await getCSRF();
    const reg1 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie1)
      .set('X-CSRF-Token', csrf1)
      .send({
        name: 'User One',
        email: 'user1@example.com',
        password: 'Password123!',
      });
    user1Cookie = extractCookies(reg1);
    user1Csrf = reg1.body.csrfToken;

    const { token: csrf2, cookie: csrfCookie2 } = await getCSRF();
    const reg2 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie2)
      .set('X-CSRF-Token', csrf2)
      .send({
        name: 'User Two',
        email: 'user2@example.com',
        password: 'Password123!',
      });
    user2Cookie = extractCookies(reg2);
    user2Csrf = reg2.body.csrfToken;
  });

  it('14. Allows adding a stock holding and verifies calculation of invested cost and market value', async () => {
    const res = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        companyName: 'Tata Consultancy Services Ltd.',
        exchange: 'NSE',
        quantity: 50,
        purchasePrice: 4000.0,
        purchaseDate: '2026-08-01',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    // Fetch portfolio
    const portRes = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user1Cookie);

    expect(portRes.status).toBe(200);
    expect(portRes.body.data.holdings.length).toBe(1);

    const holding = portRes.body.data.holdings[0];
    expect(holding.stockSymbol).toBe('TCS');
    expect(holding.quantity).toBe(50);
    expect(holding.totalCost).toBe(200000); // 50 * 4000
    expect(holding.currentPrice).toBe(4120); // From backend quote, not client!
    expect(holding.marketValue).toBe(206000); // 50 * 4120
    expect(holding.unrealizedPnL).toBe(6000); // 206000 - 200000
    expect(holding.unrealizedPnLPercent).toBe(3); // 6000 / 200000 * 100
  });

  it('15. Rejects invalid quantity and purchase price with 400', async () => {
    const res = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        quantity: -10, // Invalid
        purchasePrice: 4000,
        purchaseDate: '2026-08-01',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('16. Updates holding quantity and purchase price', async () => {
    const addRes = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'INFY',
        quantity: 100,
        purchasePrice: 1700.0,
        purchaseDate: '2026-08-01',
      });

    expect(addRes.status).toBe(201);
    const holdingId = addRes.body.data.holdings[0]._id;

    // Update quantity to 150
    const updateRes = await request(app)
      .put(`/api/portfolio/holdings/${holdingId}`)
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        quantity: 150,
        purchasePrice: 1750.0,
      });

    expect(updateRes.status).toBe(200);

    const portRes = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user1Cookie);

    const updated = portRes.body.data.holdings[0];
    expect(updated.quantity).toBe(150);
    expect(updated.totalCost).toBe(262500); // 150 * 1750
  });

  it('17. Deletes a holding from portfolio', async () => {
    const addRes = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'INFY',
        quantity: 100,
        purchasePrice: 1700.0,
        purchaseDate: '2026-08-01',
      });

    expect(addRes.status).toBe(201);
    const holdingId = addRes.body.data.holdings[0]._id;

    const delRes = await request(app)
      .delete(`/api/portfolio/holdings/${holdingId}`)
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf);

    expect(delRes.status).toBe(200);

    const portRes = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user1Cookie);

    expect(portRes.body.data.holdings.length).toBe(0);
  });

  it('18. Strict multi-tenant isolation: User 2 cannot access or delete User 1 holdings', async () => {
    const addRes = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        quantity: 50,
        purchasePrice: 4000.0,
        purchaseDate: '2026-08-01',
      });

    expect(addRes.status).toBe(201);
    const user1HoldingId = addRes.body.data.holdings[0]._id;

    // User 2 attempts to delete User 1's holding
    const delRes = await request(app)
      .delete(`/api/portfolio/holdings/${user1HoldingId}`)
      .set('Cookie', user2Cookie)
      .set('X-CSRF-Token', user2Csrf);

    expect(delRes.status).toBe(404);

    // Verify User 1 holding remains intact
    const portRes1 = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user1Cookie);
    expect(portRes1.body.data.holdings.length).toBe(1);

    // Verify User 2 portfolio is empty
    const portRes2 = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user2Cookie);
    expect(portRes2.body.data.holdings.length).toBe(0);
  });
});

describe('Phase 7 — Dividend Entitlements & Eligibility Rules', () => {
  let userCookie;
  let userCsrf;

  beforeEach(async () => {
    const { token, cookie } = await getCSRF();
    const reg = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({
        name: 'Dividend Investor',
        email: 'divinvestor@example.com',
        password: 'Password123!',
      });
    userCookie = extractCookies(reg);
    userCsrf = reg.body.csrfToken;

    // Seed published dividend with Ex-Date: 2026-11-20
    await Dividend.create({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      dividendType: 'Interim',
      dividendPerShare: 28.0,
      announcementDate: new Date('2026-11-01T00:00:00.000Z'),
      recordDate: new Date('2026-11-21T00:00:00.000Z'),
      exDividendDate: new Date('2026-11-20T00:00:00.000Z'),
      paymentDate: new Date('2026-12-10T00:00:00.000Z'),
      publicationStatus: 'Published',
      financialYear: '2026-2027',
      dataSource: 'NSE Corporate Filing Feed',
    });

    // Seed draft dividend (must be excluded from entitlements)
    await Dividend.create({
      stockSymbol: 'INFY',
      companyName: 'Infosys Ltd.',
      exchange: 'NSE',
      dividendType: 'Interim',
      dividendPerShare: 21.0,
      announcementDate: new Date('2026-11-05T00:00:00.000Z'),
      recordDate: new Date('2026-11-25T00:00:00.000Z'),
      exDividendDate: new Date('2026-11-24T00:00:00.000Z'),
      publicationStatus: 'Draft',
      financialYear: '2026-2027',
      dataSource: 'NSE Corporate Filing Feed',
    });
  });

  it('19. Marks holding purchased BEFORE ex-date as Eligible with accurate estimated payout', async () => {
    // Purchased 50 shares on 2026-11-10 (before Ex-Date 2026-11-20)
    await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', userCookie)
      .set('X-CSRF-Token', userCsrf)
      .send({
        stockSymbol: 'TCS',
        quantity: 50,
        purchasePrice: 4000.0,
        purchaseDate: '2026-11-10',
      });

    const res = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.entitlements.length).toBe(1);

    const entitlement = res.body.data.entitlements[0];
    expect(entitlement.stockSymbol).toBe('TCS');
    expect(entitlement.isEligible).toBe(true);
    expect(entitlement.quantityHeld).toBe(50);
    expect(entitlement.estimatedPayout).toBe(1400.0); // 50 * 28.0
    expect(entitlement.eligibilityReason).toMatch(/prior to Ex-Dividend Date/i);
    expect(res.body.data.totalEstimatedPayout).toBe(1400.0);
  });

  it('20. Marks holding purchased AFTER ex-date as Ineligible with 0 estimated payout', async () => {
    // Purchased 50 shares on 2026-11-22 (after Ex-Date 2026-11-20)
    await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', userCookie)
      .set('X-CSRF-Token', userCsrf)
      .send({
        stockSymbol: 'TCS',
        quantity: 50,
        purchasePrice: 4000.0,
        purchaseDate: '2026-11-22',
      });

    const res = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.entitlements.length).toBe(1);

    const entitlement = res.body.data.entitlements[0];
    expect(entitlement.stockSymbol).toBe('TCS');
    expect(entitlement.isEligible).toBe(false);
    expect(entitlement.estimatedPayout).toBe(0);
    expect(entitlement.eligibilityReason).toMatch(/after Ex-Dividend Date/i);
    expect(res.body.data.totalEstimatedPayout).toBe(0);
  });

  it('21. Excludes Draft dividends from entitlements', async () => {
    // Add holding for INFY which has only a Draft dividend
    await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', userCookie)
      .set('X-CSRF-Token', userCsrf)
      .send({
        stockSymbol: 'INFY',
        quantity: 100,
        purchasePrice: 1700.0,
        purchaseDate: '2026-10-01',
      });

    const res = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    // Only TCS published dividend should be present; INFY draft dividend must NOT appear
    const hasIneligibleDraft = res.body.data.entitlements.some((e) => e.stockSymbol === 'INFY');
    expect(hasIneligibleDraft).toBe(false);
  });
});

describe('Phase 7 — Final Financial Logic Audit: Cum-Dividend, Pending Verification & Transaction Ledger', () => {
  let user1Cookie;
  let user1Csrf;
  let user2Cookie;
  let user2Csrf;

  beforeEach(async () => {
    const { token: csrf1, cookie: csrfCookie1 } = await getCSRF();
    const reg1 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie1)
      .set('X-CSRF-Token', csrf1)
      .send({
        name: 'Audit User 1',
        email: 'audit1@example.com',
        password: 'Password123!',
      });
    user1Cookie = extractCookies(reg1);
    user1Csrf = reg1.body.csrfToken;

    const { token: csrf2, cookie: csrfCookie2 } = await getCSRF();
    const reg2 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie2)
      .set('X-CSRF-Token', csrf2)
      .send({
        name: 'Audit User 2',
        email: 'audit2@example.com',
        password: 'Password123!',
      });
    user2Cookie = extractCookies(reg2);
    user2Csrf = reg2.body.csrfToken;

    // Seed published dividend: Ex-Date Monday 2026-11-23, Record Date 2026-11-23
    // Cum-Dividend Date must skip Sunday (Nov 22) & Saturday (Nov 21) -> Friday 2026-11-20!
    await Dividend.create({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      dividendType: 'Interim',
      dividendPerShare: 28.0,
      announcementDate: new Date('2026-11-01T00:00:00.000Z'),
      exDividendDate: new Date('2026-11-23T00:00:00.000Z'),
      recordDate: new Date('2026-11-23T00:00:00.000Z'),
      paymentDate: new Date('2026-12-10T00:00:00.000Z'),
      publicationStatus: 'Published',
      financialYear: '2026-2027',
      dataSource: 'NSE Corporate Filing Feed',
    });
  });

  it('22. Purchase ON the ex-dividend date is strictly INELIGIBLE (not Eligible)', async () => {
    // Ex-Date is 2026-11-23; purchase is ON 2026-11-23
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 50,
        price: 4000,
        transactionDate: '2026-11-23',
      });

    const res = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', user1Cookie);

    expect(res.status).toBe(200);
    const ent = res.body.data.entitlements[0];
    expect(ent.isEligible).toBe(false);
    expect(ent.eligibilityState).toBe('INELIGIBLE');
    expect(ent.eligibleShares).toBe(0);
    expect(ent.estimatedPayout).toBe(0);
    expect(ent.cumDividendDate.slice(0, 10)).toBe('2026-11-20');
    expect(ent.disclaimer).toMatch(/record date/i);
  });

  it('23. Purchase ON the cum-dividend date (Friday before Monday ex-date) is ELIGIBLE', async () => {
    // Ex-Date is Monday 2026-11-23 -> Cum-Date is Friday 2026-11-20
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 40,
        price: 3950,
        transactionDate: '2026-11-20',
      });

    const res = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', user1Cookie);

    expect(res.status).toBe(200);
    const ent = res.body.data.entitlements[0];
    expect(ent.isEligible).toBe(true);
    expect(ent.eligibilityState).toBe('ELIGIBLE');
    expect(ent.eligibleShares).toBe(40);
    expect(ent.estimatedPayout).toBe(1120); // 40 * 28
    expect(ent.cumDividendDate.slice(0, 10)).toBe('2026-11-20');
  });

  it('24. Marks Pending Verification when ex-date, record-date, or purchase-date is missing or inconsistent', async () => {
    const { default: portfolioService } = await import('../services/portfolioService.js');

    // Case 1: Missing recordDate
    const missingRec = portfolioService.evaluateEntitlement(
      { shares: 10, purchaseDate: '2026-11-10' },
      { stockSymbol: 'TCS', dividendPerShare: 28, exDividendDate: '2026-11-23' }
    );
    expect(missingRec.eligibilityState).toBe('PENDING_VERIFICATION');
    expect(missingRec.eligibilityStatus).toBe('Pending Verification');
    expect(missingRec.isEligible).toBe(false);
    expect(missingRec.estimatedPayout).toBe(0);

    // Case 2: Inconsistent corporate action dates (recordDate < exDividendDate)
    const badDates = portfolioService.evaluateEntitlement(
      { shares: 10, purchaseDate: '2026-11-10' },
      {
        stockSymbol: 'TCS',
        dividendPerShare: 28,
        exDividendDate: '2026-11-23',
        recordDate: '2026-11-20',
      }
    );
    expect(badDates.eligibilityState).toBe('PENDING_VERIFICATION');
    expect(badDates.isPendingVerification).toBe(true);

    // Case 3: Missing purchaseDate on holding
    const missingPurchase = portfolioService.evaluateEntitlement(
      { shares: 10, purchaseDate: null },
      {
        stockSymbol: 'TCS',
        dividendPerShare: 28,
        exDividendDate: '2026-11-23',
        recordDate: '2026-11-23',
      }
    );
    expect(missingPurchase.eligibilityState).toBe('PENDING_VERIFICATION');
  });

  it('25. Multiple BUY and partial SELL accounting: avg cost basis, remaining qty, realized & unrealized P&L', async () => {
    // 1. BUY 100 TCS @ 3800 on 2026-10-01
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 100,
        price: 3800,
        transactionDate: '2026-10-01',
      });

    // 2. BUY 50 TCS @ 4100 on 2026-10-15 -> Total 150 shares, Avg Cost = (380000 + 205000)/150 = 3900
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 50,
        price: 4100,
        transactionDate: '2026-10-15',
      });

    // 3. SELL 60 TCS @ 4200 on 2026-11-01 -> Realized P&L = 60*(4200-3900) = +18000
    // Remaining = 90 shares, Cost Basis = 90*3900 = 351000
    // Market Price = 4120 -> Current Value = 90*4120 = 370800 -> Unrealized P&L = +19800
    const sellRes = await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'SELL',
        quantity: 60,
        price: 4200,
        transactionDate: '2026-11-01',
      });

    expect(sellRes.status).toBe(201);
    const { summary, positions } = sellRes.body.data;
    expect(positions.length).toBe(1);
    expect(positions[0].remainingQuantity).toBe(90);
    expect(positions[0].averageCostBasis).toBe(3900);
    expect(positions[0].totalCostBasis).toBe(351000);
    expect(positions[0].realizedPnL).toBe(18000);
    expect(positions[0].currentValue).toBe(370800);
    expect(positions[0].unrealizedPnL).toBe(19800);

    expect(summary.totalRealizedPnL).toBe(18000);
    expect(summary.totalUnrealizedPnL).toBe(19800);
    expect(summary.totalInvested).toBe(351000);
    expect(summary.currentMarketValue).toBe(370800);
  });

  it('26. Prevents selling more shares than owned (returns 400 INSUFFICIENT_SHARES)', async () => {
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 30,
        price: 3900,
        transactionDate: '2026-10-01',
      });

    const oversellRes = await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'SELL',
        quantity: 31,
        price: 4100,
        transactionDate: '2026-10-10',
      });

    expect(oversellRes.status).toBe(400);
    expect(oversellRes.body.code).toBe('INSUFFICIENT_SHARES');
  });

  it('27. Ledger-integrated dividend eligibility: excludes shares sold before ex-date and shares bought on ex-date', async () => {
    // Ex-Date is 2026-11-23 (Cum-Date is 2026-11-20)
    // Buy 100 on Nov 10 -> +100
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 100,
        price: 3900,
        transactionDate: '2026-11-10',
      });

    // Sell 40 on Nov 18 (before ex-date) -> 60 held as of cum-date
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'SELL',
        quantity: 40,
        price: 4050,
        transactionDate: '2026-11-18',
      });

    // Buy 25 ON Nov 23 (ex-date) -> total current 85 shares, but ONLY 60 eligible!
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 25,
        price: 4100,
        transactionDate: '2026-11-23',
      });

    const divRes = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', user1Cookie);

    expect(divRes.status).toBe(200);
    const ent = divRes.body.data.entitlements[0];
    expect(ent.quantityHeld).toBe(85);
    expect(ent.eligibleShares).toBe(60);
    expect(ent.isEligible).toBe(true);
    expect(ent.estimatedPayout).toBe(1680); // 60 * 28
  });

  it('28. Strict multi-user transaction isolation: User 2 cannot view or delete User 1 transactions', async () => {
    const buyRes = await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 20,
        price: 3900,
        transactionDate: '2026-10-01',
      });

    const txId = buyRes.body.data.transactions[0]._id;

    // User 2 gets empty transactions
    const u2Tx = await request(app)
      .get('/api/portfolio/transactions')
      .set('Cookie', user2Cookie);
    expect(u2Tx.status).toBe(200);
    expect(u2Tx.body.data.transactions.length).toBe(0);

    // User 2 cannot delete User 1 transaction
    const delAttempt = await request(app)
      .delete(`/api/portfolio/transactions/${txId}`)
      .set('Cookie', user2Cookie)
      .set('X-CSRF-Token', user2Csrf);
    expect(delAttempt.status).toBe(404);
  });

  it('29. Market data transparency: EOD provider never labels EOD/cached/missing prices as REAL_TIME', async () => {
    // Seed a Stock doc erroneously tagged REAL_TIME with delay=0
    await Stock.create({
      symbol: 'RELIANCE',
      name: 'Reliance Industries Ltd.',
      exchange: 'NSE',
      currentPrice: 2950,
      dataClassification: 'REAL_TIME',
      delayMinutes: 0,
    });

    marketDataService.clearCache();
    marketDataService.usePrimaryProvider();

    // Reference provider must demote to END_OF_DAY
    const q1 = await marketDataService.getQuote('RELIANCE');
    expect(q1.dataClassification).toBe(DATA_CLASSIFICATIONS.END_OF_DAY);

    // Cached hit must be labeled CACHED
    const q2 = await marketDataService.getQuote('RELIANCE');
    expect(q2.dataClassification).toBe(DATA_CLASSIFICATIONS.CACHED);

    // Missing/zero price must be labeled UNAVAILABLE
    const qMissing = await marketDataService.getQuote('NONEXISTENT_XYZ');
    expect(qMissing.dataClassification).toBe(DATA_CLASSIFICATIONS.UNAVAILABLE);
    expect(qMissing.currentPrice).toBe(0);
  });

  it('30. Selling ON the cum-dividend date reduces eligible shares; selling ON ex-date (exDate === recordDate) retains entitlement', async () => {
    // Ex-Date & Record Date both = Monday 2026-11-23; Cum-Date = Friday 2026-11-20
    // User 1 buys 100 on Nov 10, sells 40 ON cum-date Nov 20 -> 60 eligible
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({ stockSymbol: 'TCS', type: 'BUY', quantity: 100, price: 3900, transactionDate: '2026-11-10' });

    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({ stockSymbol: 'TCS', type: 'SELL', quantity: 40, price: 4000, transactionDate: '2026-11-20' });

    const u1Div = await request(app).get('/api/portfolio/dividends').set('Cookie', user1Cookie);
    expect(u1Div.body.data.entitlements[0].eligibleShares).toBe(60);
    expect(u1Div.body.data.entitlements[0].estimatedPayout).toBe(1680); // 60 * 28

    // User 2 buys 50 on Nov 10, sells all 50 ON ex-date Nov 23 (where exDate === recordDate) -> retains 50 eligible!
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user2Cookie)
      .set('X-CSRF-Token', user2Csrf)
      .send({ stockSymbol: 'TCS', type: 'BUY', quantity: 50, price: 3900, transactionDate: '2026-11-10' });

    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user2Cookie)
      .set('X-CSRF-Token', user2Csrf)
      .send({ stockSymbol: 'TCS', type: 'SELL', quantity: 50, price: 4050, transactionDate: '2026-11-23' });

    const u2Div = await request(app).get('/api/portfolio/dividends').set('Cookie', user2Cookie);
    expect(u2Div.body.data.entitlements[0].eligibleShares).toBe(50);
    expect(u2Div.body.data.entitlements[0].isEligible).toBe(true);
    expect(u2Div.body.data.entitlements[0].estimatedPayout).toBe(1400); // 50 * 28
  });

  it('31. Settlement holidays & exceptional settlement cases handled accurately', async () => {
    const { determineCumDividendDate } = await import('../utils/tradingCalendar.js');
    const { default: portfolioService } = await import('../services/portfolioService.js');

    // Holiday check: 2026-01-26 (Monday) is Republic Day holiday; Ex-Date = Tuesday 2026-01-27
    // Previous trading day must skip Jan 26 (holiday), Jan 25 (Sun), Jan 24 (Sat) -> Friday 2026-01-23!
    const holidayInfo = determineCumDividendDate({
      exchange: 'NSE',
      exDividendDate: '2026-01-27',
      recordDate: '2026-01-27',
    });
    expect(holidayInfo.valid).toBe(true);
    expect(holidayInfo.cumDividendDate.toISOString().slice(0, 10)).toBe('2026-01-23');

    // Exceptional settlement (e.g. T+0) without official cumDividendDate -> Pending Verification
    const exceptionalPending = portfolioService.evaluateEntitlement(
      { shares: 20, purchaseDate: '2026-11-10' },
      {
        stockSymbol: 'TCS',
        dividendPerShare: 28,
        exDividendDate: '2026-11-23',
        recordDate: '2026-11-23',
        isExceptionalSettlement: true,
        settlementType: 'T+0',
      }
    );
    expect(exceptionalPending.eligibilityState).toBe('PENDING_VERIFICATION');
    expect(exceptionalPending.eligibilityStatus).toBe('Pending Verification');
    expect(exceptionalPending.estimatedPayout).toBe(0);

    // Exceptional settlement WITH official exchange-published cumDividendDate -> uses official date
    const exceptionalWithOfficial = portfolioService.evaluateEntitlement(
      { shares: 20, purchaseDate: '2026-11-20' },
      {
        stockSymbol: 'TCS',
        dividendPerShare: 28,
        exDividendDate: '2026-11-23',
        recordDate: '2026-11-23',
        cumDividendDate: '2026-11-20',
        isExceptionalSettlement: true,
        settlementType: 'T+0',
      }
    );
    expect(exceptionalWithOfficial.eligibilityState).toBe('ELIGIBLE');
    expect(exceptionalWithOfficial.estimatedPayout).toBe(560);
  });

  it('32. Portfolio summary includes gross P&L disclosure excluding charges and taxes', async () => {
    const res = await request(app)
      .get('/api/portfolio')
      .set('Cookie', user1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.summary.pnlDisclosure).toMatch(/excludes brokerage.*taxes/i);
  });
});
