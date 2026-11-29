import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import Dividend from '../models/Dividend.js';
import MarketPrice from '../models/MarketPrice.js';
import User from '../models/User.js';
import {
  TOKEN_HEALTH_STATES,
  checkUpstoxTokenHealth,
} from '../services/upstoxTokenService.js';
import { syncUpstoxInstruments } from '../services/instrumentMasterSyncService.js';
import {
  migrateStockCollectionIndexes,
  rollbackUpstoxStockImport,
} from '../scripts/migrateStockIndexes.js';

let mongoServer;

function makeJwtWithExp(expSeconds) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'upstox-user', exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.signature`;
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    Stock.init(),
    Portfolio.init(),
    Dividend.init(),
    MarketPrice.init(),
    User.init(),
  ]);
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([
    Stock.deleteMany({}),
    Portfolio.deleteMany({}),
    Dividend.deleteMany({}),
    MarketPrice.deleteMany({}),
    User.deleteMany({}),
  ]);
});

describe('Phase 9 Stage 1 — Upstox Token Health States', () => {
  it('returns NOT_CONFIGURED when token is absent', async () => {
    const res = await checkUpstoxTokenHealth({ token: '' });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.NOT_CONFIGURED);
    expect(res.tokenConfigured).toBe(false);
  });

  it('returns HEALTHY when probe succeeds and advisory exp is far in future, without exposing token', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;
    const token = makeJwtWithExp(futureExp);
    const mockHttp = { get: async () => ({ status: 200, data: { status: 'success' } }) };

    const res = await checkUpstoxTokenHealth({ token, httpClient: mockHttp });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.HEALTHY);
    expect(res.tokenConfigured).toBe(true);
    expect(JSON.stringify(res)).not.toContain(token);
  });

  it('returns EXPIRING_SOON when probe succeeds and advisory exp is within warningDays', async () => {
    const soonExp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 5;
    const token = makeJwtWithExp(soonExp);
    const mockHttp = { get: async () => ({ status: 200, data: { status: 'success' } }) };

    const res = await checkUpstoxTokenHealth({ token, warningDays: 14, httpClient: mockHttp });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.EXPIRING_SOON);
  });

  it('returns EXPIRED when advisory exp is in the past', async () => {
    const pastExp = Math.floor(Date.now() / 1000) - 3600;
    const token = makeJwtWithExp(pastExp);
    const mockHttp = {
      get: async () => ({
        status: 401,
        data: { errors: [{ message: 'Token expired' }] },
      }),
    };

    const res = await checkUpstoxTokenHealth({ token, httpClient: mockHttp });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.EXPIRED);
  });

  it('returns UNAUTHORIZED (not confirmed revocation) on generic HTTP 401', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;
    const token = makeJwtWithExp(futureExp);
    const mockHttp = {
      get: async () => ({ status: 401, data: { message: 'Invalid token' } }),
    };

    const res = await checkUpstoxTokenHealth({ token, httpClient: mockHttp });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.UNAUTHORIZED);
    expect(res.message.toLowerCase()).not.toContain('revoked');
  });

  it('returns IP_CONFIGURATION_ERROR or FORBIDDEN on HTTP 403', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;
    const token = makeJwtWithExp(futureExp);

    const ipErr = await checkUpstoxTokenHealth({
      token,
      httpClient: { get: async () => ({ status: 403, data: { message: 'Static IP whitelist required' } }) },
    });
    expect(ipErr.status).toBe(TOKEN_HEALTH_STATES.IP_CONFIGURATION_ERROR);

    const forbidden = await checkUpstoxTokenHealth({
      token,
      httpClient: { get: async () => ({ status: 403, data: { message: 'Forbidden resource' } }) },
    });
    expect(forbidden.status).toBe(TOKEN_HEALTH_STATES.FORBIDDEN);
  });

  it('returns UNKNOWN on network failure when token is not expired', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;
    const token = makeJwtWithExp(futureExp);
    const res = await checkUpstoxTokenHealth({
      token,
      httpClient: { get: async () => { throw new Error('ETIMEDOUT'); } },
    });
    expect(res.status).toBe(TOKEN_HEALTH_STATES.UNKNOWN);
  });

  it('enforces admin-only access on GET /api/admin/upstox/token-health', async () => {
    const unauth = await request(app).get('/api/admin/upstox/token-health');
    expect(unauth.status).toBe(401);
  });
});

describe('Phase 9 Stage 1 — BOD Instrument Sync, Dual-Listed Search & Rollback', () => {
  const sampleDatasets = {
    nse: [
      {
        exchange: 'NSE',
        segment: 'NSE_EQ',
        instrument_type: 'EQ',
        trading_symbol: 'TCS',
        name: 'Tata Consultancy Services Limited',
        isin: 'INE467B01029',
        instrument_key: 'NSE_EQ|INE467B01029',
        lot_size: 1,
        tick_size: 0.05,
      },
      {
        exchange: 'NSE',
        segment: 'NSE_EQ',
        instrument_type: 'EQ',
        trading_symbol: 'INFY',
        name: 'Infosys Limited',
        isin: 'INE009A01021',
        instrument_key: 'NSE_EQ|INE009A01021',
        lot_size: 1,
        tick_size: 0.05,
      },
      {
        exchange: 'NSE',
        segment: 'NSE_EQ',
        instrument_type: 'SG',
        trading_symbol: '749RJ35',
        name: 'SDL RJ 7.49% 2035',
        isin: 'IN2920250163',
        instrument_key: 'NSE_EQ|IN2920250163',
      },
    ],
    bse: [
      {
        exchange: 'BSE',
        segment: 'BSE_EQ',
        instrument_type: 'A',
        trading_symbol: 'TCS',
        name: 'Tata Consultancy Services Ltd.',
        isin: 'INE467B01029',
        instrument_key: 'BSE_EQ|INE467B01029',
        lot_size: 1,
        tick_size: 0.05,
      },
      {
        exchange: 'BSE',
        segment: 'BSE_EQ',
        instrument_type: 'B',
        trading_symbol: 'SUSPCO',
        name: 'Suspended Test Ltd',
        isin: 'INE999Z01011',
        instrument_key: 'BSE_EQ|INE999Z01011',
        lot_size: 1,
        tick_size: 0.05,
      },
    ],
    suspended: [
      {
        exchange: 'BSE',
        segment: 'BSE_EQ',
        instrument_type: 'B',
        trading_symbol: 'SUSPCO',
        isin: 'INE999Z01011',
        instrument_key: 'BSE_EQ|INE999Z01011',
      },
    ],
  };

  it('preserves existing Stock._id, marks suspended stocks, and imports dual-listed NSE/BSE independently', async () => {
    const existingTcs = await Stock.create({
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      isin: 'INE467B01029',
      currentPrice: 3800,
      dataClassification: 'DEMO',
    });

    await migrateStockCollectionIndexes();
    const result = await syncUpstoxInstruments({ datasets: sampleDatasets, batchId: 'batch_test_1' });

    expect(result.equityInstrumentsProcessed).toBe(4); // SG bond excluded
    expect(result.suspendedEquityCount).toBe(1);
    expect(result.matchedExistingCount).toBe(1);
    expect(result.upsertedCount).toBe(3);

    const tcsList = await Stock.find({ symbol: 'TCS' }).lean();
    expect(tcsList).toHaveLength(2);
    const nseTcs = tcsList.find((s) => s.exchange === 'NSE');
    const bseTcs = tcsList.find((s) => s.exchange === 'BSE');
    expect(String(nseTcs._id)).toBe(String(existingTcs._id));
    expect(nseTcs.instrumentKey).toBe('NSE_EQ|INE467B01029');
    expect(bseTcs.instrumentKey).toBe('BSE_EQ|INE467B01029');
    expect(bseTcs.isUpstoxImported).toBe(true);

    const suspCo = await Stock.findOne({ symbol: 'SUSPCO', exchange: 'BSE' }).lean();
    expect(suspCo.isSuspended).toBe(true);
  });

  it('supports name-prefix, symbol, and ISIN searches with dual-listed NSE/BSE separation', async () => {
    await migrateStockCollectionIndexes();
    await syncUpstoxInstruments({ datasets: sampleDatasets, batchId: 'batch_test_search' });

    // Name-prefix search
    const nameRes = await request(app).get('/api/stocks?search=Tata%20Consultancy');
    expect(nameRes.status).toBe(200);
    expect(nameRes.body.data).toHaveLength(2);
    expect(nameRes.body.data.map((d) => d.exchange).sort()).toEqual(['BSE', 'NSE']);

    // Symbol search returning both NSE and BSE
    const symRes = await request(app).get('/api/stocks?search=TCS');
    expect(symRes.status).toBe(200);
    expect(symRes.body.data).toHaveLength(2);

    // ISIN search returning both NSE and BSE
    const isinRes = await request(app).get('/api/stocks?search=INE467B01029');
    expect(isinRes.status).toBe(200);
    expect(isinRes.body.data).toHaveLength(2);

    // Single-stock lookup with exchange disambiguation
    const bseOnly = await request(app).get('/api/stocks/TCS?exchange=BSE');
    expect(bseOnly.status).toBe(200);
    expect(bseOnly.body.data.exchange).toBe('BSE');
  });

  it('deletes unreferenced Upstox-imported stocks during rollback, and refuses/deactivates when referenced', async () => {
    await migrateStockCollectionIndexes();
    await syncUpstoxInstruments({ datasets: sampleDatasets, batchId: 'batch_rb_1' });

    // 1. Unreferenced rollback succeeds
    const dryRun = await rollbackUpstoxStockImport({ dryRun: true });
    expect(dryRun.totalCandidates).toBe(4);
    expect(dryRun.referencedCount).toBe(0);

    const applied = await rollbackUpstoxStockImport({ dryRun: false });
    expect(applied.refused).toBe(false);
    expect(applied.deletedCount).toBe(4);
    expect(await Stock.countDocuments({})).toBe(0);

    // 2. Re-import and add references on INFY (Portfolio) and BSE TCS (Dividend.stockId)
    await syncUpstoxInstruments({ datasets: sampleDatasets, batchId: 'batch_rb_2' });
    const bseTcs = await Stock.findOne({ symbol: 'TCS', exchange: 'BSE' }).lean();

    await Portfolio.create({
      name: 'Ref Test Portfolio',
      holdings: [
        {
          stockSymbol: 'INFY',
          exchange: 'NSE',
          shares: 10,
          purchasePrice: 1500,
          purchaseDate: new Date('2025-01-01'),
        },
      ],
    });

    await Dividend.create({
      stockId: bseTcs._id,
      companyName: 'Tata Consultancy Services Ltd.',
      stockSymbol: 'TCS',
      exchange: 'BSE',
      dividendPerShare: 20,
      dividendType: 'Interim',
      announcementDate: new Date('2025-01-01'),
      exDividendDate: new Date('2025-01-10'),
      recordDate: new Date('2025-01-11'),
      financialYear: 'FY 2024-25',
      dataSource: 'Official Exchange Filing',
    });

    // Refuses destructive rollback when references exist
    const refused = await rollbackUpstoxStockImport({ dryRun: false, deactivateOnReference: false });
    expect(refused.refused).toBe(true);
    expect(refused.reason).toBe('REFERENCED_STOCKS_EXIST');
    expect(refused.referencedCount).toBe(2);
    expect(refused.deletedCount).toBe(0);
    expect(await Stock.countDocuments({})).toBe(4);

    // Safe deactivation mode deletes unreferenced and deactivates referenced without deleting them
    const safeDeact = await rollbackUpstoxStockImport({ dryRun: false, deactivateOnReference: true });
    expect(safeDeact.refused).toBe(false);
    expect(safeDeact.deletedCount).toBe(2); // NSE TCS & BSE SUSPCO
    expect(safeDeact.deactivatedCount).toBe(2); // INFY & BSE TCS

    const remainingInfy = await Stock.findOne({ symbol: 'INFY', exchange: 'NSE' }).lean();
    expect(remainingInfy).not.toBeNull();
    expect(remainingInfy.isActive).toBe(false);
  });
});
