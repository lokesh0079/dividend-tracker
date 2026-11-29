import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../app.js';
import User from '../models/User.js';
import Dividend from '../models/Dividend.js';
import DividendConflict from '../models/DividendConflict.js';
import DataSyncLog from '../models/DataSyncLog.js';
import DividendAuditLog from '../models/DividendAuditLog.js';
import adapterRegistry from '../adapters/adapterRegistry.js';
import syncScheduler from '../services/syncScheduler.js';
import ingestionService from '../services/ingestionService.js';
import {
  normalizeSymbol,
  normalizeCompanyName,
  normalizeDate,
  normalizeDividendPerShare,
  normalizeFinancialYear,
  normalizeDividendType,
  normalizeDividendRecord,
} from '../services/normalizationService.js';

let mongod;
let adminCookie;
let adminCsrfToken;

const ADMIN_EMAIL = 'sync-admin@dividendtracker.in';
const ADMIN_PASSWORD = 'SyncAdmin@2026!';

describe('Phase 6 — Automated Ingestion, Conflict Detection & Sync Test Suite', () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    const uri = mongod.getUri();
    await mongoose.connect(uri);

    // Seed test administrator
    await User.create({
      name: 'Sync Security Administrator',
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      role: 'admin',
      isActive: true,
    });

    // Obtain CSRF token & login as Admin
    const csrfRes = await request(app).get('/api/auth/csrf-token');
    const preAuthCsrfCookie = csrfRes.headers['set-cookie']?.find((c) => c.startsWith('dt_csrf='));
    const preAuthToken = csrfRes.body.csrfToken;

    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', preAuthCsrfCookie)
      .set('X-CSRF-Token', preAuthToken)
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });

    const cookies = loginRes.headers['set-cookie'];
    const jwtCookie = cookies?.find((c) => c.startsWith('dt_token='));
    const csrfCookie = cookies?.find((c) => c.startsWith('dt_csrf='));
    adminCookie = `${jwtCookie}; ${csrfCookie}`;
    adminCsrfToken = loginRes.body.csrfToken;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    await Dividend.deleteMany({});
    await DividendConflict.deleteMany({});
    await DataSyncLog.deleteMany({});
    await DividendAuditLog.deleteMany({});
  });

  // 1. DATA NORMALIZATION TESTS
  describe('1. Normalization Engine', () => {
    it('normalizes stock symbols by trimming and stripping exchange suffixes', () => {
      expect(normalizeSymbol('infy.ns')).toBe('INFY');
      expect(normalizeSymbol('TCS.BO')).toBe('TCS');
      expect(normalizeSymbol('  RELIANCE-EQ  ')).toBe('RELIANCE');
      expect(normalizeSymbol('HDFCBANK:IN')).toBe('HDFCBANK');
      expect(normalizeSymbol('')).toBe('');
    });

    it('normalizes company names and standardizes corporate entity suffixes', () => {
      expect(normalizeCompanyName('Infosys  LIMITED')).toBe('Infosys Ltd');
      expect(normalizeCompanyName('Tata Consultancy Services Pvt. Ltd.')).toBe('Tata Consultancy Services Pvt Ltd');
      expect(normalizeCompanyName('HDFC   Bank   Corporation  ')).toBe('HDFC Bank Corporation');
    });

    it('normalizes Indian date formats (DD-MM-YYYY, DD-Mon-YYYY, ISO)', () => {
      const d1 = normalizeDate('25-03-2026');
      expect(d1.getUTCDate()).toBe(25);
      expect(d1.getUTCMonth()).toBe(2); // March
      expect(d1.getUTCFullYear()).toBe(2026);

      const d2 = normalizeDate('15-Mar-2026');
      expect(d2.getUTCDate()).toBe(15);
      expect(d2.getUTCMonth()).toBe(2);

      const d3 = normalizeDate('2026-04-10');
      expect(d3.getUTCDate()).toBe(10);
      expect(d3.getUTCMonth()).toBe(3); // April
    });

    it('normalizes dividend amounts per share from various string formats', () => {
      expect(normalizeDividendPerShare('Rs. 28.50 per share')).toBe(28.5);
      expect(normalizeDividendPerShare('₹ 12.00/-')).toBe(12.0);
      expect(normalizeDividendPerShare(15.75)).toBe(15.75);
      expect(normalizeDividendPerShare('0')).toBeNull();
      expect(normalizeDividendPerShare(-5)).toBeNull();
      expect(normalizeDividendPerShare('N/A')).toBeNull();
    });

    it('standardizes financial year representations to FY YYYY-YY', () => {
      expect(normalizeFinancialYear('2025-2026')).toBe('FY 2025-26');
      expect(normalizeFinancialYear('2025-26')).toBe('FY 2025-26');
      expect(normalizeFinancialYear('FY26')).toBe('FY 2025-26');
      // Derived from March date (Q4 of FY 2025-26)
      expect(normalizeFinancialYear(null, new Date('2026-03-15'))).toBe('FY 2025-26');
      // Derived from July date (Q2 of FY 2026-27)
      expect(normalizeFinancialYear(null, new Date('2026-07-20'))).toBe('FY 2026-27');
    });

    it('identifies dividend types accurately', () => {
      expect(normalizeDividendType('Special Dividend')).toBe('Special');
      expect(normalizeDividendType('Final Dividend for FY26')).toBe('Final');
      expect(normalizeDividendType('1st Interim Dividend')).toBe('Interim');
      expect(normalizeDividendType('', 'Company declared special payout')).toBe('Special');
    });
  });

  // 2. MISSING & MALFORMED DATA REJECTION
  describe('2. Missing and Malformed Data Rejection', () => {
    it('rejects records missing required financial data without fabrication', () => {
      const result = normalizeDividendRecord({
        companyName: 'Incomplete Test Ltd',
        // stockSymbol missing
        dividendPerShare: 10,
        exDividendDate: '2026-03-20',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('Stock symbol'))).toBe(true);
    });

    it('rejects records with invalid date sequence (announcement date after ex-date)', () => {
      const result = normalizeDividendRecord({
        stockSymbol: 'BADSEQ',
        companyName: 'Bad Sequence Corp',
        dividendPerShare: 15,
        announcementDate: '2026-03-25',
        exDividendDate: '2026-03-20', // earlier than announcement
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('Announcement date cannot be after'))).toBe(true);
    });
  });

  // 3. AUTOMATED INGESTION & PUBLIC ISOLATION
  describe('3. Automated Detection, Draft Default & Public Invisibility', () => {
    it('ingests a valid automated announcement as Draft with origin=Automatic', async () => {
      const normalized = {
        companyName: 'Infosys Ltd',
        stockSymbol: 'INFY',
        exchange: 'NSE',
        dividendPerShare: 28.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-03-01'),
        exDividendDate: new Date('2026-03-25'),
        recordDate: new Date('2026-03-26'),
        paymentDate: new Date('2026-04-15'),
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Corporate Announcements Feed',
        sourceUrl: 'https://www.nseindia.com',
      };

      const res = await ingestionService.ingestRecord(normalized);
      expect(res.action).toBe('INSERTED');
      expect(res.record.publicationStatus).toBe('Draft');
      expect(res.record.origin).toBe('Automatic');
      expect(res.record.verificationStatus).toBe('Pending_Review');

      // Verify Audit Trail was created
      const auditLog = await DividendAuditLog.findOne({ dividendId: res.record._id });
      expect(auditLog).toBeDefined();
      expect(auditLog.action).toBe('CREATE');
      expect(auditLog.performedBy).toBe('Automated Sync');
    });

    it('CRITICAL: Ingested automated draft record is 100% invisible on public endpoints', async () => {
      const normalized = {
        companyName: 'Tata Consultancy Services Ltd',
        stockSymbol: 'TCS',
        exchange: 'NSE',
        dividendPerShare: 45.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-03-05'),
        exDividendDate: new Date('2026-03-28'),
        recordDate: new Date('2026-03-29'),
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Corporate Announcements Feed',
      };

      const ingestRes = await ingestionService.ingestRecord(normalized);
      const createdId = ingestRes.record._id;

      // Public list lookup
      const publicList = await request(app).get('/api/dividends');
      expect(publicList.status).toBe(200);
      const foundInList = publicList.body.data.find((d) => d._id === createdId.toString());
      expect(foundInList).toBeUndefined();

      // Direct ID lookup on public endpoint
      const directLookup = await request(app).get(`/api/dividends/${createdId}`);
      expect(directLookup.status).toBe(404);
    });
  });

  // 4. DUPLICATE DETECTION & IDEMPOTENCY
  describe('4. Duplicate Detection & Ingestion Idempotency', () => {
    it('skips insertion when an identical corporate action already exists', async () => {
      const record = {
        companyName: 'Wipro Ltd',
        stockSymbol: 'WIPRO',
        exchange: 'NSE',
        dividendPerShare: 10.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-03-01'),
        exDividendDate: new Date('2026-03-20'),
        recordDate: new Date('2026-03-21'),
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Feed',
      };

      const firstRun = await ingestionService.ingestRecord(record);
      expect(firstRun.action).toBe('INSERTED');

      // Ingest identical record again
      const secondRun = await ingestionService.ingestRecord(record);
      expect(secondRun.action).toBe('DUPLICATE_SKIPPED');

      // Verify only 1 record exists in DB
      const count = await Dividend.countDocuments({ stockSymbol: 'WIPRO' });
      expect(count).toBe(1);
    });
  });

  // 5. CONFLICT DETECTION (MANUAL PRECEDENCE & MISMATCHES)
  describe('5. Conflict Detection & Manual Record Precedence', () => {
    it('never overwrites a manual record; generates DividendConflict for admin review', async () => {
      // 1. Create a Manual record
      const manualRecord = await Dividend.create({
        companyName: 'Reliance Industries Ltd',
        stockSymbol: 'RELIANCE',
        exchange: 'NSE',
        dividendPerShare: 10.0,
        dividendType: 'Final',
        announcementDate: new Date('2026-04-01'),
        exDividendDate: new Date('2026-04-20'),
        recordDate: new Date('2026-04-21'),
        financialYear: 'FY 2025-26',
        dataSource: 'Annual General Meeting Notice',
        origin: 'Manual',
        publicationStatus: 'Draft',
        verificationStatus: 'Verified',
        createdBy: 'Admin Manual Entry',
      });

      // 2. Incoming automated feed claims DPS is ₹12.50 instead of ₹10.00
      const incomingFeed = {
        companyName: 'Reliance Industries Ltd',
        stockSymbol: 'RELIANCE',
        exchange: 'NSE',
        dividendPerShare: 12.5, // CONFLICT!
        dividendType: 'Final',
        announcementDate: new Date('2026-04-01'),
        exDividendDate: new Date('2026-04-20'),
        recordDate: new Date('2026-04-21'),
        financialYear: 'FY 2025-26',
        sourceName: 'BSE Corporate Announcements Feed',
        sourceUrl: 'https://api.bseindia.com',
      };

      const ingestRes = await ingestionService.ingestRecord(incomingFeed);
      expect(ingestRes.action).toBe('CONFLICT_DETECTED');

      // Verify manual record was NOT overwritten
      const checkRecord = await Dividend.findById(manualRecord._id);
      expect(checkRecord.dividendPerShare).toBe(10.0);
      expect(checkRecord.hasConflict).toBe(true);

      // Verify Conflict Record exists
      const conflictDoc = await DividendConflict.findById(ingestRes.conflictId);
      expect(conflictDoc).toBeDefined();
      expect(conflictDoc.conflictType).toBe('MANUAL_RECORD_COLLISION');
      expect(conflictDoc.status).toBe('Pending');
      expect(conflictDoc.existingSnapshot.dividendPerShare).toBe(10.0);
      expect(conflictDoc.incomingSnapshot.dividendPerShare).toBe(12.5);
      expect(conflictDoc.conflictingFields.some((c) => c.field === 'dividendPerShare')).toBe(true);
    });

    it('detects date mismatch conflicts', async () => {
      const existing = await Dividend.create({
        companyName: 'HCL Technologies Ltd',
        stockSymbol: 'HCLTECH',
        exchange: 'NSE',
        dividendPerShare: 18.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-03-01'),
        exDividendDate: new Date('2026-03-20'),
        recordDate: new Date('2026-03-21'),
        financialYear: 'FY 2025-26',
        dataSource: 'Previous Ingestion',
        origin: 'Automatic',
      });

      const incoming = {
        companyName: 'HCL Technologies Ltd',
        stockSymbol: 'HCLTECH',
        exchange: 'NSE',
        dividendPerShare: 18.0,
        dividendType: 'Interim',
        announcementDate: new Date('2026-03-01'),
        exDividendDate: new Date('2026-03-25'), // 5 days later!
        recordDate: new Date('2026-03-26'),
        financialYear: 'FY 2025-26',
        sourceName: 'NSE Corporate Feed',
      };

      const ingestRes = await ingestionService.ingestRecord(incoming);
      expect(ingestRes.action).toBe('CONFLICT_DETECTED');
      expect(ingestRes.conflictType).toBe('DATE_MISMATCH');
    });
  });

  // 6. CONFLICT RESOLUTION APIS
  describe('6. Admin Conflict Resolution Endpoints', () => {
    let testConflictId;
    let testDividendId;

    beforeEach(async () => {
      const div = await Dividend.create({
        companyName: 'State Bank of India',
        stockSymbol: 'SBIN',
        exchange: 'NSE',
        dividendPerShare: 15.0,
        dividendType: 'Final',
        announcementDate: new Date('2026-05-01'),
        exDividendDate: new Date('2026-05-20'),
        recordDate: new Date('2026-05-21'),
        financialYear: 'FY 2025-26',
        dataSource: 'Initial Record',
        origin: 'Manual',
        hasConflict: true,
      });
      testDividendId = div._id;

      const conflict = await DividendConflict.create({
        existingDividendId: div._id,
        stockSymbol: 'SBIN',
        companyName: 'State Bank of India',
        exchange: 'NSE',
        sourceName: 'BSE Feed',
        existingSnapshot: {
          dividendPerShare: 15.0,
          dividendType: 'Final',
          exDividendDate: new Date('2026-05-20'),
          financialYear: 'FY 2025-26',
        },
        incomingSnapshot: {
          dividendPerShare: 16.5,
          dividendType: 'Final',
          exDividendDate: new Date('2026-05-20'),
          financialYear: 'FY 2025-26',
          dataSource: 'BSE Corporate Announcement',
        },
        conflictingFields: [
          {
            field: 'dividendPerShare',
            existingValue: 15.0,
            incomingValue: 16.5,
            description: 'Amount mismatch',
          },
        ],
        conflictType: 'AMOUNT_MISMATCH',
        status: 'Pending',
      });
      testConflictId = conflict._id;
    });

    it('GET /api/admin/conflicts returns paginated list of pending conflicts', async () => {
      const res = await request(app)
        .get('/api/admin/conflicts')
        .set('Cookie', adminCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.count).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].stockSymbol).toBe('SBIN');
    });

    it('PATCH /api/admin/conflicts/:id/resolve with Keep_Existing retains original record and resolves conflict', async () => {
      const res = await request(app)
        .patch(`/api/admin/conflicts/${testConflictId}/resolve`)
        .set('Cookie', adminCookie)
        .set('X-CSRF-Token', adminCsrfToken)
        .send({
          action: 'Keep_Existing',
          notes: 'Verified against annual report; original ₹15.00 is accurate.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('Resolved');
      expect(res.body.data.resolutionAction).toBe('Keep_Existing');

      // Dividend remains ₹15.0 and hasConflict cleared
      const updatedDiv = await Dividend.findById(testDividendId);
      expect(updatedDiv.dividendPerShare).toBe(15.0);
      expect(updatedDiv.hasConflict).toBe(false);
    });

    it('PATCH /api/admin/conflicts/:id/resolve with Apply_Incoming updates dividend with incoming values', async () => {
      const res = await request(app)
        .patch(`/api/admin/conflicts/${testConflictId}/resolve`)
        .set('Cookie', adminCookie)
        .set('X-CSRF-Token', adminCsrfToken)
        .send({
          action: 'Apply_Incoming',
          notes: 'Company revised dividend to ₹16.50.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('Resolved');

      // Dividend updated to ₹16.50
      const updatedDiv = await Dividend.findById(testDividendId);
      expect(updatedDiv.dividendPerShare).toBe(16.5);
      expect(updatedDiv.hasConflict).toBe(false);
      expect(updatedDiv.dataSource).toBe('BSE Corporate Announcement');
    });

    it('PATCH /api/admin/conflicts/:id/resolve with Custom_Merge applies admin custom fields', async () => {
      const res = await request(app)
        .patch(`/api/admin/conflicts/${testConflictId}/resolve`)
        .set('Cookie', adminCookie)
        .set('X-CSRF-Token', adminCsrfToken)
        .send({
          action: 'Custom_Merge',
          customData: {
            dividendPerShare: 16.0,
            dividendType: 'Special',
          },
          notes: 'Board meeting minutes confirm ₹16.00 Special Dividend.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updatedDiv = await Dividend.findById(testDividendId);
      expect(updatedDiv.dividendPerShare).toBe(16.0);
      expect(updatedDiv.dividendType).toBe('Special');
      expect(updatedDiv.hasConflict).toBe(false);
    });
  });

  // 7. SYNC EXECUTION, LOCKS & LOGS
  describe('7. Sync Execution, Mutual Exclusion & Logging', () => {
    it('executes synchronization with mock feed, logs execution in DataSyncLog', async () => {
      const mockFeeds = [
        {
          stockSymbol: 'LT',
          companyName: 'Larsen & Toubro Ltd',
          exchange: 'NSE',
          dividendPerShare: 32.0,
          dividendType: 'Interim',
          announcementDate: '2026-03-01',
          exDividendDate: '2026-03-25',
          recordDate: '2026-03-26',
          financialYear: 'FY 2025-26',
        },
        {
          stockSymbol: 'HINDUNILVR',
          companyName: 'Hindustan Unilever Ltd',
          exchange: 'NSE',
          dividendPerShare: 22.0,
          dividendType: 'Final',
          announcementDate: '2026-03-02',
          exDividendDate: '2026-03-26',
          recordDate: '2026-03-27',
          financialYear: 'FY 2025-26',
        },
      ];

      const verifiedAdapter = adapterRegistry.get('VERIFIED_CORP_FILINGS');
      verifiedAdapter.setMockRecords(mockFeeds);

      const res = await request(app)
        .post('/api/admin/sync/trigger')
        .set('Cookie', adminCookie)
        .set('X-CSRF-Token', adminCsrfToken)
        .send({ sourceId: 'VERIFIED_CORP_FILINGS' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.summary.newInserted).toBe(2);

      // Verify DataSyncLog was stored in MongoDB
      const log = await DataSyncLog.findById(res.body.data.logId);
      expect(log).toBeDefined();
      expect(log.status).toBe('Success');
      expect(log.recordsInserted).toBe(2);
    });

    it('rejects concurrent synchronization with 409 SYNC_IN_PROGRESS', async () => {
      // Simulate active lock
      syncScheduler.isSyncing = true;

      const res = await request(app)
        .post('/api/admin/sync/trigger')
        .set('Cookie', adminCookie)
        .set('X-CSRF-Token', adminCsrfToken)
        .send({});

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SYNC_IN_PROGRESS');

      // Reset lock
      syncScheduler.isSyncing = false;
    });

    it('GET /api/admin/sync/status reports system health and adapter status', async () => {
      const res = await request(app)
        .get('/api/admin/sync/status')
        .set('Cookie', adminCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.sourceHealth).toBeDefined();
      expect(Array.isArray(res.body.data.sourceHealth)).toBe(true);
      expect(res.body.data.sourceHealth.length).toBeGreaterThanOrEqual(2);
    });
  });

  // 8. SECURITY & AUTHORIZATION REJECTION
  describe('8. Security & Authorization Enforcement', () => {
    it('rejects unauthenticated requests to sync trigger (401 NO_TOKEN when CSRF provided)', async () => {
      const csrfRes = await request(app).get('/api/auth/csrf-token');
      const anonCookie = csrfRes.headers['set-cookie']?.find((c) => c.startsWith('dt_csrf='));
      const anonToken = csrfRes.body.csrfToken;

      const res = await request(app)
        .post('/api/admin/sync/trigger')
        .set('Cookie', anonCookie)
        .set('X-CSRF-Token', anonToken)
        .send({});
      expect(res.status).toBe(401);
    });

    it('rejects state-changing sync trigger without CSRF token (403 EBADCSRFTOKEN)', async () => {
      const res = await request(app)
        .post('/api/admin/sync/trigger')
        .set('Cookie', adminCookie)
        .send({});
      expect(res.status).toBe(403);
    });

    it('rejects unauthenticated requests to conflicts endpoint (401)', async () => {
      const res = await request(app).get('/api/admin/conflicts');
      expect(res.status).toBe(401);
    });
  });

  // 9. DATA SOURCE COMPLIANCE GATE
  describe('9. Data Source Compliance Gate', () => {
    it('NSE adapter blocks unauthenticated live calls with COMPLIANCE_RESTRICTION', async () => {
      const nseAdapter = adapterRegistry.get('NSE_CORP_ACTIONS');
      nseAdapter.setMockRecords(null); // Clear mock records to test live call gate

      await expect(nseAdapter.fetchRawAnnouncements({})).rejects.toThrow(
        /Compliance Gate: Live automated synchronization for NSE Corporate Announcements is disabled/i
      );
    });

    it('BSE adapter blocks unauthenticated live calls with COMPLIANCE_RESTRICTION', async () => {
      const bseAdapter = adapterRegistry.get('BSE_CORP_ACTIONS');
      bseAdapter.setMockRecords(null);

      await expect(bseAdapter.fetchRawAnnouncements({})).rejects.toThrow(
        /Compliance Gate: Live automated synchronization for BSE Corporate Announcements is disabled/i
      );
    });

    it('VerifiedFilingAdapter is marked PERMITTED_COMPLIANT for production and development', async () => {
      const verifiedAdapter = adapterRegistry.get('VERIFIED_CORP_FILINGS');
      const health = await verifiedAdapter.healthCheck();

      expect(health.complianceStatus).toBe('PERMITTED_COMPLIANT');
      expect(health.isProductionReady).toBe(true);
      expect(health.allowedEnvironments).toContain('production');
      expect(health.allowedEnvironments).toContain('development');
      expect(health.allowedEnvironments).toContain('testing');
    });

    it('Mock feeds remain fully functional across all adapters for testing', async () => {
      const nseAdapter = adapterRegistry.get('NSE_CORP_ACTIONS');
      const testMock = [
        {
          symbol: 'COMPLIANCETEST',
          companyName: 'Compliance Test Ltd',
          purpose: 'INTERIM DIVIDEND - RS 10 PER SHARE',
          exDate: '2026-04-10',
          recDate: '2026-04-11',
        },
      ];

      const raw = await nseAdapter.fetchRawAnnouncements({ mockData: testMock });
      expect(raw.length).toBe(1);
      expect(raw[0].symbol).toBe('COMPLIANCETEST');
    });
  });
});
