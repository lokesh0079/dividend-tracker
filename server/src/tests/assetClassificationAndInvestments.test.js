import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import Stock from '../models/Stock.js';
import MutualFund from '../models/MutualFund.js';
import { classifyStockAssetCategory } from '../utils/assetClassifier.js';
import { parseAmfiNavText } from '../services/amfiMutualFundService.js';

describe('Asset Classification, AMFI Mutual Funds & Bifurcated Search', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([Stock.init(), MutualFund.init()]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([Stock.deleteMany({}), MutualFund.deleteMany({})]);
  });

  it('classifies equity shares vs ETFs accurately without misclassifying listed AMCs', () => {
    expect(classifyStockAssetCategory({ symbol: 'HDFCBANK', name: 'HDFC BANK LTD', instrumentType: 'EQ' })).toBe('SHARE');
    expect(classifyStockAssetCategory({ symbol: 'HDFCAMC', name: 'HDFC AMC LIMITED', instrumentType: 'EQ' })).toBe('SHARE');
    expect(classifyStockAssetCategory({ symbol: 'SBIFUNDS', name: 'SBI FUNDS MANAGEMENT LTD', instrumentType: 'EQ' })).toBe('SHARE');
    expect(classifyStockAssetCategory({ symbol: 'HDFCGOLD', name: 'HDFC GOLD ETF', instrumentType: 'EQ' })).toBe('ETF');
    expect(classifyStockAssetCategory({ symbol: 'ALPL30IETF', name: 'ICICIPRAMC - ICICIALPLV', instrumentType: 'EQ' })).toBe('ETF');
    expect(classifyStockAssetCategory({ symbol: 'BANKBEES', name: 'NIP IND ETF BANK BEES', instrumentType: 'EQ' })).toBe('ETF');
    expect(classifyStockAssetCategory({ symbol: 'QNIFTY', name: 'QUANTUM NIFTY 50 ETF', instrumentType: 'EQ' })).toBe('ETF');
  });

  it('parses AMFI NAVAll.txt cleanly, preserves missing NAV/dates, and excludes ETFs from MutualFund', () => {
    const sample = [
      'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
      'Open Ended Schemes(Equity Scheme - Large Cap Fund)',
      'HDFC Mutual Fund',
      '100123;INF179K01BE2;-;HDFC Top 100 Fund - Direct Plan;Direct Plan;Growth Option;1024.5500;27-Nov-2026',
      '100124;INF179K01BF9;-;HDFC Nifty 50 ETF;Regular Plan;Growth Option;250.10;27-Nov-2026',
      '100125;-;-;HDFC Liquid Fund - Regular Plan;Regular Plan;IDCW Option;N.A.;',
    ].join('\n');

    const parsed = parseAmfiNavText(sample);
    expect(parsed).toHaveLength(2); // ETF excluded
    expect(parsed[0]).toMatchObject({
      schemeCode: '100123',
      isin: 'INF179K01BE2',
      amcName: 'HDFC Mutual Fund',
      planType: 'Direct',
      optionType: 'Growth',
      nav: 1024.55,
      source: 'AMFI_INDIA',
    });
    expect(new Date(parsed[0].navDate).toISOString()).toBe('2026-11-27T00:00:00.000Z');
    expect(parsed[1].nav).toBeNull();
    expect(parsed[1].navDate).toBeNull();
  });

  it('bifurcates Shares and Mutual Funds in /api/stocks/investments across ALL, SHARES, and MUTUAL_FUNDS with pagination', async () => {
    await Stock.create([
      { symbol: 'HDFCBANK', name: 'HDFC BANK LTD', normalizedName: 'hdfc bank ltd', exchange: 'NSE', isin: 'INE040A01034', instrumentKey: 'NSE_EQ|INE040A01034', isActive: true },
      { symbol: 'HDFCAMC', name: 'HDFC AMC LIMITED', normalizedName: 'hdfc amc limited', exchange: 'NSE', isin: 'INE127D01025', instrumentKey: 'NSE_EQ|INE127D01025', isActive: true },
      { symbol: 'HDFCGOLD', name: 'HDFC GOLD ETF', normalizedName: 'hdfc gold etf', exchange: 'NSE', isin: 'INF179KC1965', instrumentKey: 'NSE_EQ|INF179KC1965', isActive: true },
      { symbol: 'QNIFTY', name: 'QUANTUM NIFTY 50 ETF', normalizedName: 'quantum nifty 50 etf', exchange: 'NSE', isin: 'INF082J01036', instrumentKey: 'NSE_EQ|INF082J01036', isActive: true },
    ]);

    await MutualFund.create([
      {
        schemeCode: '119062',
        isin: 'INF179K01YV8',
        amcName: 'HDFC Mutual Fund',
        schemeName: 'HDFC Index Fund - Nifty 50 Plan - Direct Plan - Growth Option',
        schemeCategory: 'Open Ended Schemes(Other Scheme - Index Funds)',
        planType: 'Direct',
        optionType: 'Growth',
        nav: 235.42,
        navDate: new Date('2026-11-27T00:00:00.000Z'),
      },
      {
        schemeCode: '119063',
        isin: 'INF179K01YW6',
        amcName: 'HDFC Mutual Fund',
        schemeName: 'HDFC Top 100 Fund - Regular Plan - Growth Option',
        schemeCategory: 'Open Ended Schemes(Equity Scheme - Large Cap Fund)',
        planType: 'Regular',
        optionType: 'Growth',
        nav: 980.1,
        navDate: new Date('2026-11-27T00:00:00.000Z'),
      },
    ]);

    // 1. ALL for HDFC -> 2 Shares (HDFCGOLD ETF excluded), 2 Mutual Funds
    const allRes = await request(app).get('/api/stocks/investments?assetType=ALL&search=HDFC');
    expect(allRes.status).toBe(200);
    expect(allRes.body.shares.pagination.total).toBe(2);
    expect(allRes.body.shares.items.map((s) => s.symbol).sort()).toEqual(['HDFCAMC', 'HDFCBANK']);
    expect(allRes.body.shares.items.every((s) => s.assetCategory === 'SHARE' && s.amcName === undefined)).toBe(true);

    expect(allRes.body.mutualFunds.pagination.total).toBe(2);
    expect(allRes.body.mutualFunds.items.every((m) => m.assetCategory === 'MUTUAL_FUND' && m.exchange === undefined)).toBe(true);

    // 2. SHARES only for HDFC -> mutualFunds empty
    const sharesRes = await request(app).get('/api/stocks/investments?assetType=SHARES&search=HDFC');
    expect(sharesRes.status).toBe(200);
    expect(sharesRes.body.shares.items).toHaveLength(2);
    expect(sharesRes.body.mutualFunds.items).toHaveLength(0);

    // 3. MUTUAL_FUNDS only for Nifty 50 (with Direct plan filter & pagination) -> shares empty, 1 Direct MF
    const mfRes = await request(app).get('/api/stocks/investments?assetType=MUTUAL_FUNDS&search=Nifty%2050&planType=Direct&limit=1&page=1');
    expect(mfRes.status).toBe(200);
    expect(mfRes.body.shares.items).toHaveLength(0);
    expect(mfRes.body.mutualFunds.items).toHaveLength(1);
    expect(mfRes.body.mutualFunds.items[0].schemeCode).toBe('119062');
    expect(mfRes.body.mutualFunds.pagination.pages).toBe(1);
  });
});
