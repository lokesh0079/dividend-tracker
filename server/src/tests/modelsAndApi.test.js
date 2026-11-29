import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';

import User from '../models/User.js';
import Stock from '../models/Stock.js';
import Dividend from '../models/Dividend.js';
import Portfolio from '../models/Portfolio.js';
import MarketPrice from '../models/MarketPrice.js';
import DataSyncLog from '../models/DataSyncLog.js';
import dividendService from '../services/dividendService.js';
import { SEED_STOCKS, SEED_DIVIDENDS } from '../scripts/seed.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
  // Ensure indexes are built
  await Promise.all([
    User.init(),
    Stock.init(),
    Dividend.init(),
    Portfolio.init(),
    MarketPrice.init(),
    DataSyncLog.init(),
  ]);
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  // Clear and seed clean test data
  await Promise.all([
    User.deleteMany({}),
    Stock.deleteMany({}),
    Dividend.deleteMany({}),
    Portfolio.deleteMany({}),
    MarketPrice.deleteMany({}),
    DataSyncLog.deleteMany({}),
  ]);

  await Stock.insertMany(SEED_STOCKS);
  await Dividend.insertMany(SEED_DIVIDENDS);
});

describe('Phase 3 - Mongoose Models Verification', () => {
  it('1. User Model: hashes password and validates email', async () => {
    const user = new User({
      name: 'Test Administrator',
      email: 'admin@test.com',
      password: 'SecurePassword123!',
      role: 'admin',
    });
    await user.save();

    expect(user._id).toBeDefined();
    expect(user.password).not.toBe('SecurePassword123!'); // Hashed
    const isMatch = await user.comparePassword('SecurePassword123!');
    expect(isMatch).toBe(true);

    // Duplicate email rejection
    const duplicate = new User({
      name: 'Another User',
      email: 'admin@test.com',
      password: 'AnotherPassword123!',
    });
    await expect(duplicate.save()).rejects.toThrow();
  });

  it('2. Stock Model: enforces unique symbol and schema constraints', async () => {
    const stock = await Stock.findOne({ symbol: 'TCS' });
    expect(stock).toBeDefined();
    expect(stock.name).toContain('Tata Consultancy');
    expect(stock.exchange).toBe('NSE');

    // Duplicate symbol rejection
    const duplicateStock = new Stock({
      symbol: 'TCS',
      name: 'Duplicate Inc',
      exchange: 'NSE',
      currentPrice: 100,
    });
    await expect(duplicateStock.save()).rejects.toThrow();
  });

  it('3. Dividend Model: prevents duplicate announcements with compound unique index', async () => {
    // Attempt inserting exact duplicate of TCS interim dividend
    const duplicateDiv = new Dividend({
      companyName: 'Tata Consultancy Services Ltd.',
      stockSymbol: 'TCS',
      exchange: 'NSE',
      dividendPerShare: 28.00,
      dividendType: 'Interim',
      announcementDate: new Date('2026-11-10'),
      exDividendDate: new Date('2026-12-05'),
      recordDate: new Date('2026-12-06'),
      financialYear: 'FY 2026-27',
      dataSource: 'Duplicate Test',
      origin: 'Manual',
      publicationStatus: 'Published',
    });

    await expect(duplicateDiv.save()).rejects.toThrow(/duplicate key error|E11000/);
  });

  it('4. Portfolio Model: stores user holdings and calculates sums', async () => {
    const portfolio = new Portfolio({
      name: 'Tech Equities',
      holdings: [
        { stockSymbol: 'TCS', exchange: 'NSE', shares: 50, purchasePrice: 4000 },
        { stockSymbol: 'INFY', exchange: 'NSE', shares: 100, purchasePrice: 1800 },
      ],
      totalInvestment: 380000,
    });
    await portfolio.save();
    expect(portfolio._id).toBeDefined();
    expect(portfolio.holdings.length).toBe(2);
  });

  it('5. MarketPrice Model: logs market price snapshots with timestamps', async () => {
    const quote = new MarketPrice({
      stockSymbol: 'TCS',
      exchange: 'NSE',
      price: 4125.50,
      change: 63.30,
      changePercent: 1.56,
      source: 'NSE EOD Feed',
    });
    await quote.save();
    expect(quote._id).toBeDefined();
    expect(quote.asOfTimestamp).toBeDefined();
  });

  it('6. DataSyncLog Model: tracks synchronization batches', async () => {
    const log = new DataSyncLog({
      source: 'NSE Corporate Action Feed',
      recordsFetched: 45,
      recordsInserted: 12,
      recordsUpdated: 2,
      status: 'Success',
    });
    await log.save();
    expect(log._id).toBeDefined();
    expect(log.status).toBe('Success');
  });
});

describe('Phase 3 - CRITICAL PUBLIC VISIBILITY RULE & Endpoints', () => {
  it('RULE 1: GET /api/dividends MUST NOT return Unpublished Draft records (DRAFTCORP)', async () => {
    const res = await request(app).get('/api/dividends');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const symbols = res.body.data.map((d) => d.stockSymbol);
    expect(symbols).not.toContain('DRAFTCORP');

    // Verify all returned records have publicationStatus === "Published"
    res.body.data.forEach((d) => {
      expect(d.publicationStatus).toBe('Published');
    });
  });

  it('RULE 2: GET /api/dividends/upcoming MUST NOT return Unpublished Draft records', async () => {
    const res = await request(app).get('/api/dividends/upcoming');
    expect(res.status).toBe(200);
    const symbols = res.body.data.map((d) => d.stockSymbol);
    expect(symbols).not.toContain('DRAFTCORP');
    res.body.data.forEach((d) => {
      expect(d.publicationStatus).toBe('Published');
    });
  });

  it('RULE 3: GET /api/dividends/history MUST NOT return Unpublished Draft records', async () => {
    const res = await request(app).get('/api/dividends/history');
    expect(res.status).toBe(200);
    const symbols = res.body.data.map((d) => d.stockSymbol);
    expect(symbols).not.toContain('DRAFTCORP');
  });

  it('RULE 4: GET /api/dividends/calendar MUST NOT return Unpublished Draft records', async () => {
    const res = await request(app).get('/api/dividends/calendar?month=12&year=2026');
    expect(res.status).toBe(200);
    const symbols = res.body.data.map((d) => d.stockSymbol);
    expect(symbols).not.toContain('DRAFTCORP');
  });

  it('RULE 5: GET /api/dividends/:id for a Draft record MUST return 404', async () => {
    const draftRecord = await Dividend.findOne({ stockSymbol: 'DRAFTCORP' });
    expect(draftRecord).toBeDefined();
    expect(draftRecord.publicationStatus).toBe('Draft');

    const res = await request(app).get(`/api/dividends/${draftRecord._id}`);
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('RULE 6: GET /api/dividends/:id for a Published record MUST return 200 with data', async () => {
    const publishedRecord = await Dividend.findOne({ stockSymbol: 'TCS', publicationStatus: 'Published' });
    expect(publishedRecord).toBeDefined();

    const res = await request(app).get(`/api/dividends/${publishedRecord._id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.stockSymbol).toBe('TCS');
  });

  it('RULE 7: GET /api/dashboard/stats counts only Published records', async () => {
    const res = await request(app).get('/api/dashboard/stats');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // Total seeded: 6 Published + 1 Draft = 7. Stat MUST be 6!
    expect(res.body.data.totalAnnouncements).toBe(6);
  });

  it('RULE 8: GET /api/stocks/:symbol does not leak Draft records in publishedDividends', async () => {
    // Add a draft dividend to TCS
    const draftTcs = new Dividend({
      companyName: 'Tata Consultancy Services Ltd.',
      stockSymbol: 'TCS',
      exchange: 'NSE',
      dividendPerShare: 100.00,
      dividendType: 'Special',
      announcementDate: new Date('2026-11-23'),
      exDividendDate: new Date('2026-12-28'),
      recordDate: new Date('2026-12-29'),
      financialYear: 'FY 2026-27',
      dataSource: 'Confidential Internal Draft',
      origin: 'Manual',
      publicationStatus: 'Draft',
    });
    await draftTcs.save();

    const res = await request(app).get('/api/stocks/TCS');
    expect(res.status).toBe(200);
    expect(res.body.data.symbol).toBe('TCS');

    const dpsList = res.body.data.publishedDividends.map((d) => d.dividendPerShare);
    expect(dpsList).not.toContain(100.00); // 100 DPS draft is omitted
    res.body.data.publishedDividends.forEach((d) => {
      expect(d.publicationStatus).toBe('Published');
    });
  });
});

describe('Phase 3 - Filtering, Search, Sorting & Pagination', () => {
  it('filters dividends by exchange (NSE / BSE)', async () => {
    const res = await request(app).get('/api/dividends?exchange=BSE');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    res.body.data.forEach((d) => {
      expect(d.exchange).toBe('BSE');
    });
  });

  it('searches dividends by company or symbol', async () => {
    const res = await request(app).get('/api/dividends?search=Infosys');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0].stockSymbol).toBe('INFY');
  });

  it('paginates dividends correctly', async () => {
    const res = await request(app).get('/api/dividends?page=1&limit=2');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(2);
    expect(res.body.pagination.page).toBe(1);
    expect(res.body.pagination.limit).toBe(2);
    expect(res.body.pagination.total).toBe(6);
  });

  it('GET /api/stocks supports search and pagination', async () => {
    const res = await request(app).get('/api/stocks?search=coal');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0].symbol).toBe('COALINDIA');
  });

  it('GET /api/market/prices and /api/market/indices return proper benchmark data', async () => {
    const resIndices = await request(app).get('/api/market/indices');
    expect(resIndices.status).toBe(200);
    expect(resIndices.body.data.nifty50).toBeDefined();
    expect(resIndices.body.data.sensex).toBeDefined();
    expect(resIndices.body.marketSession).toBeDefined();

    const resPrices = await request(app).get('/api/market/prices?symbols=TCS,INFY');
    expect(resPrices.status).toBe(200);
    expect(resPrices.body.data.length).toBe(2);
  });
});

describe('Phase 3 - Sync Precedence & Conflict Detection', () => {
  it('protects Manual admin records from being overwritten by automated sync', async () => {
    const manualTcs = await Dividend.findOne({ stockSymbol: 'TCS', origin: 'Manual' });
    expect(manualTcs).toBeDefined();

    const incomingAutomated = {
      stockSymbol: 'TCS',
      financialYear: manualTcs.financialYear,
      dividendType: manualTcs.dividendType,
      announcementDate: manualTcs.announcementDate,
      dividendPerShare: 999.00, // Attempted overwrite
      exDividendDate: manualTcs.exDividendDate,
    };

    const result = await dividendService.syncDividendRecord(incomingAutomated);
    expect(result.action).toBe('skipped_manual_precedence');

    // Verify value was untouched
    const freshTcs = await Dividend.findById(manualTcs._id);
    expect(freshTcs.dividendPerShare).toBe(28.00);
  });

  it('flags automated conflicting record for admin review and suppresses from public', async () => {
    // Insert an automated record
    const automatedRec = new Dividend({
      companyName: 'Auto Corporation',
      stockSymbol: 'AUTOCORP',
      exchange: 'NSE',
      dividendPerShare: 10.00,
      dividendType: 'Interim',
      announcementDate: new Date('2026-11-01'),
      exDividendDate: new Date('2026-12-01'),
      recordDate: new Date('2026-12-02'),
      financialYear: 'FY 2026-27',
      dataSource: 'Automated Provider Feed',
      origin: 'Automatic',
      publicationStatus: 'Published',
      verificationStatus: 'Verified',
    });
    await automatedRec.save();

    // Now an incoming sync feed reports conflicting DPS (20.00 instead of 10.00)
    const incomingConflict = {
      stockSymbol: 'AUTOCORP',
      financialYear: 'FY 2026-27',
      dividendType: 'Interim',
      announcementDate: new Date('2026-11-01'),
      dividendPerShare: 20.00, // Conflict!
      exDividendDate: new Date('2026-12-01'),
    };

    const syncResult = await dividendService.syncDividendRecord(incomingConflict);
    expect(syncResult.action).toBe('conflict_flagged');

    // Verify status was changed to Conflict and publicationStatus changed to Draft
    const flagged = await Dividend.findById(automatedRec._id);
    expect(flagged.verificationStatus).toBe('Conflict');
    expect(flagged.publicationStatus).toBe('Draft');

    // Verify it is now invisible to the public query
    const publicList = await dividendService.getPublicDividends({ search: 'AUTOCORP' });
    expect(publicList.data.length).toBe(0);
  });
});
