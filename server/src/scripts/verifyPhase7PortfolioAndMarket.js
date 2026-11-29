/**
 * Phase 7 End-to-End Verification Script
 * Validates Market Data Provider Architecture, Data Classification Transparency,
 * User Authentication, Portfolio Valuations, and Dividend Entitlements against live MongoDB.
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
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
import { getCSRFCookieName, getJWTCookieName } from '../middleware/csrfMiddleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';

function extractCookies(res) {
  const cookies = res.headers['set-cookie'] || [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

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

async function runVerification() {
  console.log('='.repeat(80));
  console.log('PHASE 7 E2E VERIFICATION: MARKET DATA INTEGRATION & PORTFOLIO TRACKING');
  console.log('='.repeat(80));

  await mongoose.connect(MONGODB_URI);
  console.log('[1/7] Connected to MongoDB database successfully.');

  const results = [];
  const testEmail = `phase7_verifier_${Date.now()}@example.com`;
  let testUserId = null;

  try {
    // ---------------------------------------------------------
    // TEST 1: Market Data Provider Architecture & Transparency
    // ---------------------------------------------------------
    console.log('\n[2/7] Testing Market Data Provider Normalization & Classification...');
    marketDataService.clearCache();
    marketDataService.usePrimaryProvider();

    // Query quote from database reference provider
    const quote1 = await marketDataService.getQuote('TCS');
    const isEOD = quote1.dataClassification === DATA_CLASSIFICATIONS.END_OF_DAY;
    results.push({
      test: 'Market Data Provider - Primary Reference Quote',
      passed: Boolean(quote1 && quote1.currentPrice > 0 && isEOD),
      details: `Symbol: ${quote1.stockSymbol}, Price: ₹${quote1.currentPrice}, Classification: ${quote1.dataClassification}`,
    });

    // Query again within TTL to verify CACHED classification
    const quote2 = await marketDataService.getQuote('TCS');
    const isCached = quote2.dataClassification === DATA_CLASSIFICATIONS.CACHED;
    results.push({
      test: 'Market Data Provider - TTL Caching & Transparent Labeling',
      passed: Boolean(isCached),
      details: `Quote served from in-memory cache labeled as: ${quote2.dataClassification} (never fakes real-time)`,
    });

    // Delay consistency: if delay > 0, demotes REAL_TIME to DELAYED
    const mock = new MockMarketDataProvider();
    const formattedDelayed = mock.formatQuote({
      stockSymbol: 'TCS',
      currentPrice: 4120,
      dataClassification: DATA_CLASSIFICATIONS.REAL_TIME,
      delayMinutes: 15,
    });
    results.push({
      test: 'Market Data Provider - Real-time Demotion Rule',
      passed: formattedDelayed.dataClassification === DATA_CLASSIFICATIONS.DELAYED,
      details: `Delay 15m successfully demoted classification to: ${formattedDelayed.dataClassification}`,
    });

    // ---------------------------------------------------------
    // TEST 2: Market REST Endpoints
    // ---------------------------------------------------------
    console.log('\n[3/7] Testing Public Market Endpoints...');
    const indicesRes = await request(app).get('/api/market/indices');
    const hasNiftyAndSensex = Boolean(indicesRes.body?.data?.nifty50 && indicesRes.body?.data?.sensex);
    results.push({
      test: 'Public Indices API - GET /api/market/indices',
      passed:
        indicesRes.status === 200 &&
        hasNiftyAndSensex &&
        indicesRes.body.data.nifty50.dataClassification === DATA_CLASSIFICATIONS.DEMO,
      details: `NIFTY 50: ${indicesRes.body.data.nifty50.value} (${indicesRes.body.data.nifty50.dataClassification}), SENSEX: ${indicesRes.body.data.sensex.value} (${indicesRes.body.data.sensex.dataClassification})`,
    });

    const statusRes = await request(app).get('/api/market/status');
    results.push({
      test: 'Market Status API - GET /api/market/status',
      passed: statusRes.status === 200 && statusRes.body.provider?.isHealthy === true,
      details: `Session: ${statusRes.body.marketSession?.status}, Provider Available: ${statusRes.body.provider?.isAvailable}`,
    });

    // ---------------------------------------------------------
    // TEST 3: User Registration, Cookie Session, & Role Boundary
    // ---------------------------------------------------------
    console.log('\n[4/7] Testing User Authentication & Role Boundary Isolation...');
    const { token: regCsrfToken, cookie: regCsrfCookie } = await getCSRF();

    const regRes = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', regCsrfCookie)
      .set('X-CSRF-Token', regCsrfToken)
      .send({
        name: 'Phase 7 Investor',
        email: testEmail,
        password: 'InvestorPassword123!',
      });

    testUserId = regRes.body?.user?.id;
    const userCookieHeader = extractCookies(regRes);
    const userCsrfToken = regRes.body?.csrfToken;

    results.push({
      test: 'User Registration - POST /api/user/auth/register',
      passed: regRes.status === 201 && regRes.body.user?.role === 'user',
      details: `Created regular user: ${regRes.body.user?.email} with role: ${regRes.body.user?.role} and HttpOnly cookie`,
    });

    // Role Boundary: regular user must be rejected from /api/auth/admin-overview with 403
    const adminCheck = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', userCookieHeader);

    results.push({
      test: 'Security Role Boundary - Regular User Forbidden from Admin Portal',
      passed: adminCheck.status === 403 && adminCheck.body.code === 'ADMIN_ONLY',
      details: `Attempting admin access returned expected HTTP ${adminCheck.status} (${adminCheck.body.code})`,
    });

    // Admin login endpoint must reject regular users
    const adminLoginAttempt = await request(app)
      .post('/api/auth/login')
      .set('Cookie', regCsrfCookie)
      .set('X-CSRF-Token', regCsrfToken)
      .send({
        email: testEmail,
        password: 'InvestorPassword123!',
      });

    results.push({
      test: 'Phase 4 Admin Portal Integrity - Blocks Non-Admin Credentials',
      passed: adminLoginAttempt.status === 403,
      details: `Admin login endpoint returned HTTP ${adminLoginAttempt.status} for non-admin account`,
    });

    // ---------------------------------------------------------
    // TEST 4: Portfolio Holdings CRUD & Valuations
    // ---------------------------------------------------------
    console.log('\n[5/7] Testing Portfolio Holdings CRUD & Server-Side Valuations...');

    // Add TCS holding (50 shares @ 3900 on 2026-10-01)
    const addTcsRes = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', userCookieHeader)
      .set('X-CSRF-Token', userCsrfToken)
      .send({
        stockSymbol: 'TCS',
        companyName: 'Tata Consultancy Services Ltd.',
        exchange: 'NSE',
        quantity: 50,
        purchasePrice: 3900.0,
        purchaseDate: '2026-10-01',
        notes: 'Core tech position',
      });

    const holdingTcsId = addTcsRes.body?.data?.holdings?.[0]?._id;
    const tcsHolding = addTcsRes.body?.data?.holdings?.[0];

    results.push({
      test: 'Portfolio Holdings - Add Holding & Calculate Server Valuation',
      passed: addTcsRes.status === 201 && tcsHolding && tcsHolding.totalCost === 195000,
      details: `50 shares @ ₹3900 -> Total Cost: ₹${tcsHolding?.totalCost}, Market Value: ₹${tcsHolding?.marketValue}, P&L: ₹${tcsHolding?.unrealizedPnL}`,
    });

    // Add INFY holding (100 shares @ 1750 on 2026-11-20 - post ex-date for test)
    const addInfyRes = await request(app)
      .post('/api/portfolio/holdings')
      .set('Cookie', userCookieHeader)
      .set('X-CSRF-Token', userCsrfToken)
      .send({
        stockSymbol: 'INFY',
        companyName: 'Infosys Ltd.',
        exchange: 'NSE',
        quantity: 100,
        purchasePrice: 1750.0,
        purchaseDate: '2026-11-20',
        notes: 'Secondary holding',
      });

    // Fetch full portfolio summary
    const portfolioRes = await request(app)
      .get('/api/portfolio')
      .set('Cookie', userCookieHeader);

    const summary = portfolioRes.body?.data?.summary;
    results.push({
      test: 'Portfolio Valuation - Total Market Value and Allocation Breakdown',
      passed: portfolioRes.status === 200 && summary?.totalHoldingsCount === 2,
      details: `Invested: ₹${summary?.totalInvested}, Current Value: ₹${summary?.currentMarketValue}, P&L: ₹${summary?.totalUnrealizedPnL} (${summary?.totalUnrealizedPnLPercent}%)`,
    });

    // ---------------------------------------------------------
    // TEST 5: Dividend Entitlements & Ex-Date Eligibility Rules
    // ---------------------------------------------------------
    console.log('\n[6/7] Testing Dividend Entitlements & Ex-Date Rule Verification...');

    // Seed published dividend for TCS with Ex-Date: 2026-11-15
    // User bought TCS on 2026-10-01 -> ELIGIBLE
    await Dividend.create({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      dividendType: 'Interim',
      dividendPerShare: 28.0,
      announcementDate: new Date('2026-10-15T00:00:00.000Z'),
      exDividendDate: new Date('2026-11-15T00:00:00.000Z'),
      recordDate: new Date('2026-11-16T00:00:00.000Z'),
      paymentDate: new Date('2026-12-05T00:00:00.000Z'),
      publicationStatus: 'Published',
      financialYear: '2026-2027',
      dataSource: 'Official NSE Announcement Feed',
    });

    // Seed published dividend for INFY with Ex-Date: 2026-11-10
    // User bought INFY on 2026-11-20 -> INELIGIBLE (purchased post ex-date)
    await Dividend.create({
      stockSymbol: 'INFY',
      companyName: 'Infosys Ltd.',
      exchange: 'NSE',
      dividendType: 'Interim',
      dividendPerShare: 21.0,
      announcementDate: new Date('2026-10-20T00:00:00.000Z'),
      exDividendDate: new Date('2026-11-10T00:00:00.000Z'),
      recordDate: new Date('2026-11-11T00:00:00.000Z'),
      paymentDate: new Date('2026-12-01T00:00:00.000Z'),
      publicationStatus: 'Published',
      financialYear: '2026-2027',
      dataSource: 'Official NSE Announcement Feed',
    });

    const divRes = await request(app)
      .get('/api/portfolio/dividends')
      .set('Cookie', userCookieHeader);

    const entitlements = divRes.body?.data?.entitlements || [];
    const tcsEnt = entitlements.find((e) => e.stockSymbol === 'TCS');
    const infyEnt = entitlements.find((e) => e.stockSymbol === 'INFY');

    results.push({
      test: 'Dividend Entitlement - Eligible Holding (Pre-Ex Date Purchase)',
      passed: Boolean(tcsEnt && tcsEnt.isEligible === true && tcsEnt.estimatedPayout === 1400.0),
      details: `TCS (Bought 2026-10-01 <= Ex-Date 2026-11-15): Status=${tcsEnt?.eligibilityStatus}, Payout=₹${tcsEnt?.estimatedPayout}`,
    });

    results.push({
      test: 'Dividend Entitlement - Ineligible Holding (Post-Ex Date Purchase)',
      passed: Boolean(infyEnt && infyEnt.isEligible === false && infyEnt.estimatedPayout === 0),
      details: `INFY (Bought 2026-11-20 > Ex-Date 2026-11-10): Status=${infyEnt?.eligibilityStatus}, Payout=₹${infyEnt?.estimatedPayout}`,
    });

    // ---------------------------------------------------------
    // TEST 6: Multi-Tenant Data Isolation & Cleanup
    // ---------------------------------------------------------
    console.log('\n[7/7] Testing Multi-Tenant Portfolio Isolation...');
    const { token: csrf2, cookie: csrfCookie2 } = await getCSRF();
    const otherUserRes = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', csrfCookie2)
      .set('X-CSRF-Token', csrf2)
      .send({
        name: 'Attacker User',
        email: `attacker_${Date.now()}@example.com`,
        password: 'Password123!',
      });

    const otherUserCookie = extractCookies(otherUserRes);
    const otherUserCsrf = otherUserRes.body?.csrfToken;

    // Attempt to delete user 1's holding using user 2's session
    const unauthorizedDel = await request(app)
      .delete(`/api/portfolio/holdings/${holdingTcsId}`)
      .set('Cookie', otherUserCookie)
      .set('X-CSRF-Token', otherUserCsrf);

    results.push({
      test: 'Multi-Tenant Isolation - Cross-User Modification Forbidden',
      passed: unauthorizedDel.status === 404,
      details: `Cross-user deletion attempt returned HTTP ${unauthorizedDel.status} (Holdings isolated by user ID)`,
    });
  } finally {
    // Cleanup verification artifacts
    if (testUserId) {
      await User.deleteMany({ email: { $in: [testEmail] } });
      await Portfolio.deleteMany({ userId: testUserId });
      await Dividend.deleteMany({ dataSource: 'Official NSE Announcement Feed' });
    }
    await mongoose.disconnect();
  }

  // ---------------------------------------------------------
  // Print Summary Table
  // ---------------------------------------------------------
  console.log('\n' + '='.repeat(80));
  console.log('PHASE 7 VERIFICATION RESULTS');
  console.log('='.repeat(80));

  let passedCount = 0;
  for (const r of results) {
    const mark = r.passed ? '✓ PASS' : '✗ FAIL';
    if (r.passed) passedCount++;
    console.log(`${mark} | ${r.test}`);
    console.log(`       └─ ${r.details}`);
  }

  console.log('='.repeat(80));
  console.log(`SUMMARY: ${passedCount}/${results.length} tests passed successfully.`);
  console.log('='.repeat(80));

  if (passedCount === results.length) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runVerification().catch((err) => {
  console.error('Phase 7 Verification Exception:', err);
  process.exit(1);
});
