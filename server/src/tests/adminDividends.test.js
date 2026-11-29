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
import DividendAuditLog from '../models/DividendAuditLog.js';
import {
  generateCSRFToken,
  getJWTCookieName,
  getCSRFCookieName,
} from '../middleware/csrfMiddleware.js';

let mongoServer;
const TEST_JWT_SECRET = 'test_jwt_secret_for_stage_5_dividend_crud';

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

// Helper to log in as admin and return cookies
async function loginAsAdmin(email = 'admin@dividendtracker.in', password = 'AdminPassword2026!') {
  const preAuthCsrf = await getCSRF();
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', preAuthCsrf.cookie)
    .set('X-CSRF-Token', preAuthCsrf.token)
    .send({ email, password });

  const jwtCookieName = getJWTCookieName();
  const csrfCookieName = getCSRFCookieName();

  const jwtCookie = res.headers['set-cookie']
    ?.find((c) => c.startsWith(`${jwtCookieName}=`) || c.startsWith('dt_token='))
    ?.split(';')[0];
  const csrfCookie = res.headers['set-cookie']
    ?.find((c) => c.startsWith(`${csrfCookieName}=`) || c.startsWith('dt_csrf='))
    ?.split(';')[0];

  return {
    jwtCookie,
    csrfCookie,
    csrfToken: res.body.csrfToken,
    user: res.body.user,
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
  await DividendAuditLog.init();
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
  await DividendAuditLog.deleteMany({});

  // Seed administrator
  const admin = new User({
    name: 'Chief Admin',
    email: 'admin@dividendtracker.in',
    password: 'AdminPassword2026!',
    role: 'admin',
  });
  await admin.save();

  // Seed regular non-admin user
  const regularUser = new User({
    name: 'Normal User',
    email: 'user@public.in',
    password: 'UserPassword2026!',
    role: 'user',
  });
  await regularUser.save();

  // Seed sample stock
  const tcsStock = new Stock({
    symbol: 'TCS',
    name: 'Tata Consultancy Services Ltd',
    exchange: 'NSE',
    sector: 'Information Technology',
    currentPrice: 4200.0,
    change: 15.5,
    percentChange: 0.37,
    high52Week: 4500,
    low52Week: 3300,
    dividendYield: 2.14,
    marketCap: 1520000000000,
    peRatio: 30.5,
  });
  await tcsStock.save();
});

describe('Phase 5 — Dividend Management (CRUD, Publishing & Data Integrity) Test Suite', () => {
  /* ====================================================================
   * 1. AUTHORIZATION & CSRF SECURITY
   * ==================================================================== */
  it('1. Authorization Rejection: Unauthenticated requests return 401 NO_TOKEN', async () => {
    const res = await request(app).get('/api/admin/dividends');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('NO_TOKEN');
  });

  it('2. Authorization Rejection: Non-admin users return 403 Forbidden', async () => {
    const regularUser = await User.findOne({ email: 'user@public.in' });
    const userToken = jwt.sign(
      { id: regularUser._id, role: regularUser.role, email: regularUser.email },
      TEST_JWT_SECRET,
      { expiresIn: '1h' }
    );
    const jwtCookieName = getJWTCookieName();

    const res = await request(app)
      .get('/api/admin/dividends')
      .set('Cookie', `${jwtCookieName}=${userToken}`);

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('Administrator privileges required');
  });

  it('3. CSRF Rejection: POST /api/admin/dividends without CSRF token returns 403 EBADCSRFTOKEN', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', adminSession.jwtCookie)
      .send({
        companyName: 'Infosys Limited',
        stockSymbol: 'INFY',
        exchange: 'NSE',
        dividendPerShare: 20.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-15',
        recordDate: '2026-03-16',
        financialYear: 'FY 2025-26',
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EBADCSRFTOKEN');
  });

  /* ====================================================================
   * 2. INPUT VALIDATION & DATE RELATIONSHIPS
   * ==================================================================== */
  it('4. Validation Rejection: Missing required fields return 400 VALIDATION_ERROR', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Incomplete Corp',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.message).toContain('Stock symbol is required');
  });

  it('5. Validation Rejection: Zero or negative dividend per share returns 400', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Test Corp',
        stockSymbol: 'TEST',
        exchange: 'NSE',
        dividendPerShare: -5.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-15',
        recordDate: '2026-03-16',
        financialYear: 'FY 2025-26',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.message).toContain('greater than 0');
  });

  it('6. Validation Rejection: Announcement date after ex-dividend date returns 400 INVALID_DATE_RELATIONSHIP', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Date Error Ltd',
        stockSymbol: 'DATEERR',
        exchange: 'NSE',
        dividendPerShare: 10.0,
        dividendType: 'Interim',
        announcementDate: '2026-04-10',
        exDividendDate: '2026-04-01',
        recordDate: '2026-04-02',
        financialYear: 'FY 2025-26',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE_RELATIONSHIP');
    expect(res.body.message).toContain('Announcement date cannot be after ex-dividend date');
  });

  it('7. Validation Rejection: Ex-dividend date after record date returns 400 INVALID_DATE_RELATIONSHIP', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Date Error Ltd',
        stockSymbol: 'DATEERR',
        exchange: 'NSE',
        dividendPerShare: 10.0,
        dividendType: 'Interim',
        announcementDate: '2026-04-01',
        exDividendDate: '2026-04-10',
        recordDate: '2026-04-05',
        financialYear: 'FY 2025-26',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE_RELATIONSHIP');
    expect(res.body.message).toContain('Ex-dividend date cannot be after record date');
  });

  /* ====================================================================
   * 3. DRAFT CREATION & COMPLETE INVISIBILITY ACROSS PUBLIC VIEWS
   * ==================================================================== */
  it('8. Draft Creation: Creating a dividend defaults to Draft and records creator identity', async () => {
    const adminSession = await loginAsAdmin();

    const res = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Tata Consultancy Services Ltd',
        stockSymbol: 'TCS',
        exchange: 'NSE',
        dividendPerShare: 28.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-20',
        recordDate: '2026-03-21',
        paymentDate: '2026-04-10',
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Circular No. 102/2026',
        remarks: 'Q4 Interim dividend proposal',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.publicationStatus).toBe('Draft');
    expect(res.body.data.origin).toBe('Manual');
    expect(res.body.data.createdBy).toBe('admin@dividendtracker.in');
    expect(res.body.data.lastModifiedBy).toBe('admin@dividendtracker.in');
    expect(res.body.data.dividendYield).toBeGreaterThan(0);
  });

  it('9. CRITICAL PUBLIC ISOLATION: Draft record is completely invisible across all public endpoints', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create a draft dividend
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Secret Draft Corp',
        stockSymbol: 'SECRET',
        exchange: 'NSE',
        dividendPerShare: 50.0,
        dividendType: 'Special',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-25',
        recordDate: '2026-03-26',
        financialYear: 'FY 2025-26',
      });

    const draftId = createRes.body.data._id;
    expect(draftId).toBeDefined();

    // 2. Check public listing endpoint GET /api/dividends
    const publicList = await request(app).get('/api/dividends');
    expect(publicList.status).toBe(200);
    const foundInList = publicList.body.data.find((d) => d._id === draftId || d.stockSymbol === 'SECRET');
    expect(foundInList).toBeUndefined();

    // 3. Check public upcoming dividends GET /api/dividends/upcoming
    const publicUpcoming = await request(app).get('/api/dividends/upcoming');
    expect(publicUpcoming.status).toBe(200);
    const foundInUpcoming = publicUpcoming.body.data.find((d) => d._id === draftId || d.stockSymbol === 'SECRET');
    expect(foundInUpcoming).toBeUndefined();

    // 4. Check public calendar GET /api/dividends/calendar
    const publicCalendar = await request(app).get('/api/dividends/calendar?month=3&year=2026');
    expect(publicCalendar.status).toBe(200);
    const foundInCalendar = publicCalendar.body.data.find((d) => d._id === draftId || d.stockSymbol === 'SECRET');
    expect(foundInCalendar).toBeUndefined();

    // 5. Check direct ID lookup GET /api/dividends/:id -> MUST RETURN 404
    const directLookup = await request(app).get(`/api/dividends/${draftId}`);
    expect(directLookup.status).toBe(404);

    // 6. Check public dashboard stats GET /api/dashboard/stats -> Excludes draft
    const publicStats = await request(app).get('/api/dashboard/stats');
    expect(publicStats.status).toBe(200);
    expect(publicStats.body.data.totalAnnouncements).toBe(0);

    // 7. Verify admin CAN see it via GET /api/admin/dividends/:id
    const adminLookup = await request(app)
      .get(`/api/admin/dividends/${draftId}`)
      .set('Cookie', adminSession.jwtCookie);
    expect(adminLookup.status).toBe(200);
    expect(adminLookup.body.data.stockSymbol).toBe('SECRET');
  });

  /* ====================================================================
   * 4. PUBLISHING & IMMEDIATE PUBLIC VISIBILITY
   * ==================================================================== */
  it('10. Publishing: PATCH /api/admin/dividends/:id/publish immediately exposes record to public tracker', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create Draft
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Hindustan Unilever Ltd',
        stockSymbol: 'HINDUNILVR',
        exchange: 'NSE',
        dividendPerShare: 24.0,
        dividendType: 'Final',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-28',
        recordDate: '2026-03-29',
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Circular',
      });

    const dividendId = createRes.body.data._id;

    // 2. Publish record via dedicated endpoint
    const publishRes = await request(app)
      .patch(`/api/admin/dividends/${dividendId}/publish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    expect(publishRes.status).toBe(200);
    expect(publishRes.body.success).toBe(true);
    expect(publishRes.body.data.publicationStatus).toBe('Published');

    // 3. Public endpoint GET /api/dividends MUST now return it
    const publicList = await request(app).get('/api/dividends');
    expect(publicList.status).toBe(200);
    const foundPublished = publicList.body.data.find((d) => d._id === dividendId);
    expect(foundPublished).toBeDefined();
    expect(foundPublished.stockSymbol).toBe('HINDUNILVR');

    // 4. Public direct ID lookup GET /api/dividends/:id MUST now succeed
    const publicDetail = await request(app).get(`/api/dividends/${dividendId}`);
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.data.stockSymbol).toBe('HINDUNILVR');

    // 5. Public stats must now include it
    const publicStats = await request(app).get('/api/dashboard/stats');
    expect(publicStats.body.data.totalAnnouncements).toBe(1);
  });

  /* ====================================================================
   * 5. UNPUBLISHING & IMMEDIATE PUBLIC REMOVAL
   * ==================================================================== */
  it('11. Unpublishing: PATCH /api/admin/dividends/:id/unpublish immediately removes record from public views', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create Draft
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Wipro Limited',
        stockSymbol: 'WIPRO',
        exchange: 'NSE',
        dividendPerShare: 5.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-22',
        recordDate: '2026-03-23',
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Circular',
      });

    const dividendId = createRes.body.data._id;

    // Publish it
    await request(app)
      .patch(`/api/admin/dividends/${dividendId}/publish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    // Verify it is publicly visible
    const preCheck = await request(app).get(`/api/dividends/${dividendId}`);
    expect(preCheck.status).toBe(200);

    // 2. Unpublish record
    const unpublishRes = await request(app)
      .patch(`/api/admin/dividends/${dividendId}/unpublish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    expect(unpublishRes.status).toBe(200);
    expect(unpublishRes.body.data.publicationStatus).toBe('Draft');

    // 3. Must be IMMEDIATELY removed from public endpoints
    const postCheckDetail = await request(app).get(`/api/dividends/${dividendId}`);
    expect(postCheckDetail.status).toBe(404);

    const postCheckList = await request(app).get('/api/dividends');
    const foundInList = postCheckList.body.data.find((d) => d._id === dividendId);
    expect(foundInList).toBeUndefined();

    const postCheckStats = await request(app).get('/api/dashboard/stats');
    expect(postCheckStats.body.data.totalAnnouncements).toBe(0);
  });

  /* ====================================================================
   * 6. EDITING & AUDIT TRAIL
   * ==================================================================== */
  it('12. Editing: PUT /api/admin/dividends/:id updates values and records lastModifiedBy', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'State Bank of India',
        stockSymbol: 'SBIN',
        exchange: 'NSE',
        dividendPerShare: 11.5,
        dividendType: 'Final',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-25',
        recordDate: '2026-03-26',
        financialYear: 'FY 2025-26',
      });

    const dividendId = createRes.body.data._id;

    // 2. Edit dividend per share from 11.5 to 14.0 and remarks
    const updateRes = await request(app)
      .put(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        dividendPerShare: 14.0,
        remarks: 'Revised dividend approved by shareholders at AGM',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.data.dividendPerShare).toBe(14.0);
    expect(updateRes.body.data.remarks).toBe('Revised dividend approved by shareholders at AGM');
    expect(updateRes.body.data.lastModifiedBy).toBe('admin@dividendtracker.in');
  });

  /* ====================================================================
   * 7. DUPLICATE PREVENTION
   * ==================================================================== */
  it('13. Duplicate Prevention: Attempting to insert duplicate filing returns 409 DUPLICATE_DIVIDEND', async () => {
    const adminSession = await loginAsAdmin();

    const payload = {
      companyName: 'Reliance Industries Ltd',
      stockSymbol: 'RELIANCE',
      exchange: 'NSE',
      dividendPerShare: 10.0,
      dividendType: 'Final',
      announcementDate: '2026-03-01',
      exDividendDate: '2026-03-25',
      recordDate: '2026-03-26',
      financialYear: 'FY 2025-26',
    };

    // First creation succeeds
    const firstRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send(payload);
    expect(firstRes.status).toBe(201);

    // Duplicate creation must be rejected
    const dupRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send(payload);

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_DIVIDEND');
  });

  /* ====================================================================
   * 8. DELETION & SOFT ARCHIVAL
   * ==================================================================== */
  it('14. Deleting: DELETE /api/admin/dividends/:id archives record and preserves audit record', async () => {
    const adminSession = await loginAsAdmin();

    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'To Be Archived Ltd',
        stockSymbol: 'ARCHCORP',
        exchange: 'BSE',
        dividendPerShare: 2.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-20',
        recordDate: '2026-03-21',
        financialYear: 'FY 2025-26',
      });

    const dividendId = createRes.body.data._id;

    // Delete / Archive record
    const deleteRes = await request(app)
      .delete(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ reason: 'Filing superseded by AGM circular' });

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.success).toBe(true);
    expect(deleteRes.body.data.isArchived).toBe(true);

    // Confirm soft-deleted in database with audit metadata
    const verifyDb = await Dividend.findById(dividendId);
    expect(verifyDb).not.toBeNull();
    expect(verifyDb.isArchived).toBe(true);
    expect(verifyDb.archivedBy).toBe('admin@dividendtracker.in');
    expect(verifyDb.archiveReason).toBe('Filing superseded by AGM circular');
  });

  /* ====================================================================
   * 9. PAGINATION, SEARCH, AND FILTERS
   * ==================================================================== */
  it('15. Admin Query Features: Search, status filter, exchange filter, sorting, and pagination work accurately', async () => {
    const adminSession = await loginAsAdmin();

    // Seed 4 records (2 Published, 2 Draft; 3 NSE, 1 BSE)
    const records = [
      {
        companyName: 'Larsen & Toubro Ltd',
        stockSymbol: 'LT',
        exchange: 'NSE',
        dividendPerShare: 22.0,
        dividendType: 'Final',
        announcementDate: new Date('2026-01-10'),
        exDividendDate: new Date('2026-02-10'),
        recordDate: new Date('2026-02-11'),
        financialYear: 'FY 2025-26',
        dataSource: 'NSE Corporate Filings',
        publicationStatus: 'Published',
        createdBy: 'Admin',
      },
      {
        companyName: 'ITC Limited',
        stockSymbol: 'ITC',
        exchange: 'NSE',
        dividendPerShare: 6.25,
        dividendType: 'Interim',
        announcementDate: new Date('2026-01-12'),
        exDividendDate: new Date('2026-02-15'),
        recordDate: new Date('2026-02-16'),
        financialYear: 'FY 2025-26',
        dataSource: 'NSE Corporate Filings',
        publicationStatus: 'Published',
        createdBy: 'Admin',
      },
      {
        companyName: 'Bajaj Finance Ltd',
        stockSymbol: 'BAJFINANCE',
        exchange: 'BSE',
        dividendPerShare: 36.0,
        dividendType: 'Final',
        announcementDate: new Date('2026-01-15'),
        exDividendDate: new Date('2026-02-20'),
        recordDate: new Date('2026-02-21'),
        financialYear: 'FY 2025-26',
        dataSource: 'BSE Corporate Filings',
        publicationStatus: 'Draft',
        createdBy: 'Admin',
      },
      {
        companyName: 'HCL Technologies Ltd',
        stockSymbol: 'HCLTECH',
        exchange: 'NSE',
        dividendPerShare: 12.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-01-18'),
        exDividendDate: new Date('2026-02-25'),
        recordDate: new Date('2026-02-26'),
        financialYear: 'FY 2025-26',
        dataSource: 'NSE Corporate Filings',
        publicationStatus: 'Draft',
        createdBy: 'Admin',
      },
    ];
    await Dividend.insertMany(records);

    // 1. Search by symbol 'ITC'
    const searchRes = await request(app)
      .get('/api/admin/dividends?search=ITC')
      .set('Cookie', adminSession.jwtCookie);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.count).toBe(1);
    expect(searchRes.body.data[0].stockSymbol).toBe('ITC');

    // 2. Filter by publicationStatus 'Draft'
    const draftFilterRes = await request(app)
      .get('/api/admin/dividends?publicationStatus=Draft')
      .set('Cookie', adminSession.jwtCookie);
    expect(draftFilterRes.status).toBe(200);
    expect(draftFilterRes.body.count).toBe(2);
    expect(draftFilterRes.body.data.every((d) => d.publicationStatus === 'Draft')).toBe(true);

    // 3. Filter by exchange 'BSE'
    const bseFilterRes = await request(app)
      .get('/api/admin/dividends?exchange=BSE')
      .set('Cookie', adminSession.jwtCookie);
    expect(bseFilterRes.status).toBe(200);
    expect(bseFilterRes.body.count).toBe(1);
    expect(bseFilterRes.body.data[0].stockSymbol).toBe('BAJFINANCE');

    // 4. Sort by dividendPerShare desc
    const sortRes = await request(app)
      .get('/api/admin/dividends?sortBy=dividendPerShare&sortOrder=desc')
      .set('Cookie', adminSession.jwtCookie);
    expect(sortRes.status).toBe(200);
    expect(sortRes.body.data[0].dividendPerShare).toBe(36.0);

    // 5. Pagination page=1 limit=2
    const pageRes = await request(app)
      .get('/api/admin/dividends?page=1&limit=2')
      .set('Cookie', adminSession.jwtCookie);
    expect(pageRes.status).toBe(200);
    expect(pageRes.body.count).toBe(2);
    expect(pageRes.body.pagination.total).toBe(4);
    expect(pageRes.body.pagination.totalPages).toBe(2);
  });

  /* ====================================================================
   * 10. ADMIN DASHBOARD METRICS INTEGRATION
   * ==================================================================== */
  it('16. Admin Overview Integration: Live MongoDB counts for total, published, draft, and pending review', async () => {
    const adminSession = await loginAsAdmin();

    await Dividend.create([
      {
        companyName: 'Company One',
        stockSymbol: 'ONE',
        exchange: 'NSE',
        dividendPerShare: 10,
        dividendType: 'Interim',
        announcementDate: new Date('2026-01-01'),
        exDividendDate: new Date('2026-02-01'),
        recordDate: new Date('2026-02-02'),
        financialYear: 'FY 2025-26',
        dataSource: 'NSE Filings',
        publicationStatus: 'Published',
        verificationStatus: 'Verified',
        createdBy: 'Admin',
      },
      {
        companyName: 'Company Two',
        stockSymbol: 'TWO',
        exchange: 'NSE',
        dividendPerShare: 20,
        dividendType: 'Final',
        announcementDate: new Date('2026-01-02'),
        exDividendDate: new Date('2026-02-03'),
        recordDate: new Date('2026-02-04'),
        financialYear: 'FY 2025-26',
        dataSource: 'NSE Filings',
        publicationStatus: 'Draft',
        verificationStatus: 'Pending_Review',
        createdBy: 'Admin',
      },
      {
        companyName: 'Company Three',
        stockSymbol: 'THREE',
        exchange: 'BSE',
        dividendPerShare: 30,
        dividendType: 'Special',
        announcementDate: new Date('2026-01-03'),
        exDividendDate: new Date('2026-02-05'),
        recordDate: new Date('2026-02-06'),
        financialYear: 'FY 2025-26',
        dataSource: 'BSE Filings',
        publicationStatus: 'Draft',
        verificationStatus: 'Pending_Review',
        createdBy: 'Admin',
      },
    ]);

    const overviewRes = await request(app)
      .get('/api/auth/admin-overview')
      .set('Cookie', adminSession.jwtCookie);

    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.success).toBe(true);
    expect(overviewRes.body.data.totalAnnouncements).toBe(3);
    expect(overviewRes.body.data.publishedCount).toBe(1);
    expect(overviewRes.body.data.draftCount).toBe(2);
    expect(overviewRes.body.data.pendingReviewCount).toBe(2);
    expect(overviewRes.body.data.recentlyAdded.length).toBe(3);
  });

  /* ====================================================================
   * 11. PHASE 5 FINAL DATA INTEGRITY AUDIT TESTS
   * ==================================================================== */
  it('17. Publication Bypass Prevention: POST /api/admin/dividends with publicationStatus: "Published" is strictly forced to Draft', async () => {
    const adminSession = await loginAsAdmin();

    // Attempt creation with explicit publicationStatus = "Published"
    const bypassRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Bypass Attempt Ltd',
        stockSymbol: 'BYPASS',
        exchange: 'NSE',
        dividendPerShare: 30.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-25',
        recordDate: '2026-03-26',
        financialYear: 'FY 2025-26',
        publicationStatus: 'Published', // BYPASS ATTEMPT!
      });

    expect(bypassRes.status).toBe(201);
    // Backend MUST force it to Draft!
    expect(bypassRes.body.data.publicationStatus).toBe('Draft');

    // Confirm it is NOT published on the public API
    const publicCheck = await request(app).get(`/api/dividends/${bypassRes.body.data._id}`);
    expect(publicCheck.status).toBe(404);
  });

  it('18. Publication Bypass Prevention: PUT /api/admin/dividends/:id cannot change status from Draft to Published directly (returns 400)', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create Draft
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Put Bypass Corp',
        stockSymbol: 'PUTBYPASS',
        exchange: 'NSE',
        dividendPerShare: 15.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-25',
        recordDate: '2026-03-26',
        financialYear: 'FY 2025-26',
      });

    const dividendId = createRes.body.data._id;

    // 2. Attempt to publish via PUT update
    const putBypassRes = await request(app)
      .put(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        publicationStatus: 'Published', // Direct bypass attempt via PUT!
      });

    expect(putBypassRes.status).toBe(400);
    expect(putBypassRes.body.code).toBe('PUBLICATION_BYPASS_PROHIBITED');
    expect(putBypassRes.body.message).toContain('Publication bypass rejected');
  });

  it('19. Publication Guard: Incomplete dividend record cannot be published via dedicated /publish endpoint (returns 400 INCOMPLETE_DATA)', async () => {
    const adminSession = await loginAsAdmin();

    // Seed record with missing dataSource directly in db
    const incompleteDoc = new Dividend({
      companyName: 'Incomplete Corp',
      stockSymbol: 'INCOMP',
      exchange: 'NSE',
      dividendPerShare: 10.0,
      dividendType: 'Interim',
      announcementDate: new Date('2026-03-01'),
      exDividendDate: new Date('2026-03-20'),
      recordDate: new Date('2026-03-21'),
      financialYear: 'FY 2025-26',
      dataSource: ' ', // Empty source!
      publicationStatus: 'Draft',
    });
    await incompleteDoc.save({ validateBeforeSave: false });

    // Attempt to publish
    const publishRes = await request(app)
      .patch(`/api/admin/dividends/${incompleteDoc._id}/publish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    expect(publishRes.status).toBe(400);
    expect(publishRes.body.code).toBe('INCOMPLETE_DATA');
    expect(publishRes.body.message).toContain('Cannot publish incomplete dividend record');
  });

  it('20. Soft Deletion & Archival: DELETE archives record, preserves audit record, and excludes from public endpoints', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create and publish a record
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Audit Trail Corp',
        stockSymbol: 'AUDIT',
        exchange: 'NSE',
        dividendPerShare: 18.0,
        dividendType: 'Final',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-22',
        recordDate: '2026-03-23',
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Circular',
      });

    const dividendId = createRes.body.data._id;

    // Publish
    await request(app)
      .patch(`/api/admin/dividends/${dividendId}/publish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    // Verify visible
    const preCheck = await request(app).get(`/api/dividends/${dividendId}`);
    expect(preCheck.status).toBe(200);

    // 2. Perform soft deletion / archival
    const archiveRes = await request(app)
      .delete(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ reason: 'Dividend withdrawn by board' });

    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.isArchived).toBe(true);

    // 3. Confirm excluded from public endpoints
    const publicDetail = await request(app).get(`/api/dividends/${dividendId}`);
    expect(publicDetail.status).toBe(404);

    const publicList = await request(app).get('/api/dividends');
    expect(publicList.body.data.find((d) => d._id === dividendId)).toBeUndefined();

    // 4. Confirm excluded from default admin list, but visible with includeArchived=true
    const defaultAdminList = await request(app)
      .get('/api/admin/dividends')
      .set('Cookie', adminSession.jwtCookie);
    expect(defaultAdminList.body.data.find((d) => d._id === dividendId)).toBeUndefined();

    const archivedAdminList = await request(app)
      .get('/api/admin/dividends?includeArchived=true')
      .set('Cookie', adminSession.jwtCookie);
    expect(archivedAdminList.body.data.find((d) => d._id === dividendId)).toBeDefined();
  });

  it('21. Complete Audit Trail: createdBy, lastModifiedBy, and DividendAuditLog entries are fully traceable across the lifecycle', async () => {
    const adminSession = await loginAsAdmin();

    // 1. Create Draft
    const createRes = await request(app)
      .post('/api/admin/dividends')
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        companyName: 'Full Trace Ltd',
        stockSymbol: 'TRACE',
        exchange: 'NSE',
        dividendPerShare: 12.0,
        dividendType: 'Interim',
        announcementDate: '2026-03-01',
        exDividendDate: '2026-03-22',
        recordDate: '2026-03-23',
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Circular',
      });

    const dividendId = createRes.body.data._id;
    expect(createRes.body.data.createdBy).toBe('admin@dividendtracker.in');
    expect(createRes.body.data.lastModifiedBy).toBe('admin@dividendtracker.in');

    // 2. Update
    await request(app)
      .put(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ dividendPerShare: 15.0 });

    // 3. Publish
    await request(app)
      .patch(`/api/admin/dividends/${dividendId}/publish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    // 4. Unpublish
    await request(app)
      .patch(`/api/admin/dividends/${dividendId}/unpublish`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken);

    // 5. Archive
    await request(app)
      .delete(`/api/admin/dividends/${dividendId}`)
      .set('Cookie', `${adminSession.jwtCookie}; ${adminSession.csrfCookie}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ reason: 'Audit trail verification completion' });

    // 6. Query DividendAuditLog for all transitions
    const auditLogs = await DividendAuditLog.find({ dividendId }).sort({ createdAt: 1 }).lean();
    expect(auditLogs.length).toBe(5);

    const actions = auditLogs.map((log) => log.action);
    expect(actions).toEqual(['CREATE', 'UPDATE', 'PUBLISH', 'UNPUBLISH', 'ARCHIVE']);
    expect(auditLogs.every((log) => log.performedBy === 'admin@dividendtracker.in')).toBe(true);
    expect(auditLogs[4].reason).toBe('Audit trail verification completion');
  });
});
