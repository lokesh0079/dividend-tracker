import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import User from '../models/User.js';
import Stock from '../models/Stock.js';
import Watchlist from '../models/Watchlist.js';
import Dividend from '../models/Dividend.js';
import Portfolio from '../models/Portfolio.js';
import { CorporateActionsScanner } from '../services/corporateActionsScanner.js';
import upstoxWsFeedService from '../services/upstoxWsFeedService.js';
import UpstoxMarketDataProvider from '../providers/market/UpstoxMarketDataProvider.js';
import dividendService from '../services/dividendService.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    User.init(),
    Stock.init(),
    Watchlist.init(),
    Dividend.init(),
    Portfolio.init(),
  ]);
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Stock.deleteMany({}),
    Watchlist.deleteMany({}),
    Dividend.deleteMany({}),
    Portfolio.deleteMany({}),
  ]);
});

async function registerUser(email) {
  const agent = request.agent(app);
  const csrf1 = await agent.get('/api/auth/csrf-token');
  const reg = await agent
    .post('/api/user/auth/register')
    .set('X-CSRF-Token', csrf1.body.csrfToken)
    .send({ name: 'Watchlist Tester', email, password: 'Password123!' });
  expect(reg.status).toBe(201);
  const csrf2 = await agent.get('/api/auth/csrf-token');
  return { agent, csrfToken: csrf2.body.csrfToken, userId: reg.body.user.id || reg.body.user._id };
}

describe('Watchlist, Priority Sync & Data Integrity Remediation Tests', () => {
  it('enforces auth, prevents duplicates, isolates per-user watchlists, and feeds priority scanner + WS buckets', async () => {
    expect((await request(app).get('/api/watchlist')).status).toBe(401);

    const [tcsNse, tcsBse] = await Stock.insertMany([
      {
        symbol: 'TCS',
        name: 'Tata Consultancy Services Ltd.',
        exchange: 'NSE',
        isin: 'INE467B01029',
        instrumentKey: 'NSE_EQ|INE467B01029',
      },
      {
        symbol: 'TCS',
        name: 'Tata Consultancy Services Ltd.',
        exchange: 'BSE',
        isin: 'INE467B01029',
        instrumentKey: 'BSE_EQ|INE467B01029',
      },
    ]);

    const u1 = await registerUser('wl1@example.com');
    const u2 = await registerUser('wl2@example.com');

    // Add NSE TCS to User 1 watchlist
    const addRes = await u1.agent
      .post('/api/watchlist')
      .set('X-CSRF-Token', u1.csrfToken)
      .send({ stockId: tcsNse._id });
    expect(addRes.status).toBe(201);
    const wlId = addRes.body.data._id;

    // Duplicate entry rejected with 409
    const dupRes = await u1.agent
      .post('/api/watchlist')
      .set('X-CSRF-Token', u1.csrfToken)
      .send({ stockId: tcsNse._id });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_WATCHLIST_ITEM');

    // Separate BSE listing can also be added independently
    const addBse = await u1.agent
      .post('/api/watchlist')
      .set('X-CSRF-Token', u1.csrfToken)
      .send({ stockId: tcsBse._id });
    expect(addBse.status).toBe(201);

    // User 2 cannot view or delete User 1's watchlist
    const u2List = await u2.agent.get('/api/watchlist');
    expect(u2List.status).toBe(200);
    expect(u2List.body.data).toHaveLength(0);

    const u2Del = await u2.agent
      .delete(`/api/watchlist/${wlId}`)
      .set('X-CSRF-Token', u2.csrfToken);
    expect(u2Del.status).toBe(404);

    // Priority scanner & WS bucket include watchlisted ISIN/key
    const scanner = new CorporateActionsScanner({ getToken: () => 't' });
    const priorityIsins = await scanner.getPriorityIsins();
    expect(priorityIsins).toContain('INE467B01029');
    expect(upstoxWsFeedService.buckets.watchlist.has('NSE_EQ|INE467B01029')).toBe(true);

    // User 1 removes entry
    const u1Del = await u1.agent
      .delete(`/api/watchlist/${wlId}`)
      .set('X-CSRF-Token', u1.csrfToken);
    expect(u1Del.status).toBe(200);
  });

  it('deduplicates identical cross-exchange upcoming dividends sharing the same ISIN and ignores 0-price yields', async () => {
    const [nse, bse] = await Stock.insertMany([
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'NSE', isin: 'INE009A01021', instrumentKey: 'NSE_EQ|INE009A01021' },
      { symbol: 'INFY', name: 'Infosys Limited', exchange: 'BSE', isin: 'INE009A01021', instrumentKey: 'BSE_EQ|INE009A01021' },
    ]);

    const futureEx = new Date(Date.now() + 10 * 86400000);
    const annNse = new Date('2026-11-01T00:00:00.000Z');
    const annBse = new Date('2026-11-02T00:00:00.000Z');
    await Dividend.insertMany([
      {
        stockId: bse._id,
        companyName: 'Infosys Limited',
        stockSymbol: 'INFY',
        exchange: 'BSE',
        currentPrice: 1200,
        dividendPerShare: 20,
        dividendYield: 1.67,
        dividendType: 'Interim',
        announcementDate: annBse,
        exDividendDate: futureEx,
        recordDate: new Date(futureEx.getTime() + 86400000),
        financialYear: 'FY 2026-27',
        dataSource: 'BSE Filing',
        publicationStatus: 'Published',
      },
      {
        stockId: nse._id,
        companyName: 'Infosys Limited',
        stockSymbol: 'INFY',
        exchange: 'NSE',
        currentPrice: 1200,
        dividendPerShare: 20,
        dividendYield: 1.67,
        dividendType: 'Interim',
        announcementDate: annNse,
        exDividendDate: futureEx,
        recordDate: new Date(futureEx.getTime() + 86400000),
        financialYear: 'FY 2026-27',
        dataSource: 'NSE Filing',
        publicationStatus: 'Published',
      },
      {
        companyName: 'Zero Price Corp',
        stockSymbol: 'ZEROP',
        exchange: 'NSE',
        currentPrice: 0,
        dividendPerShare: 50,
        dividendYield: 99,
        dividendType: 'Final',
        announcementDate: new Date(),
        exDividendDate: futureEx,
        recordDate: new Date(futureEx.getTime() + 86400000),
        financialYear: 'FY 2026-27',
        dataSource: 'NSE Filing',
        publicationStatus: 'Published',
      },
    ]);

    const upcoming = await dividendService.getPublicUpcomingDividends({ limit: 10 });
    const infyMatches = upcoming.filter((d) => d.stockSymbol === 'INFY');
    expect(infyMatches).toHaveLength(1);
    expect(infyMatches[0].exchange).toBe('NSE');

    const stats = await dividendService.getDashboardStats();
    expect(stats.highestYield).toBe(1.67);
  });

  it('normalizes Upstox V3 prev_close_price and net_change accurately', async () => {
    const provider = new UpstoxMarketDataProvider({
      getToken: () => 't',
      httpClient: {
        get: async () => ({
          status: 200,
          data: {
            data: {
              'NSE_INDEX:Nifty 50': {
                last_price: 25607.2,
                net_change: -277.3,
                ohlc: { open: 25839.25, high: 25909.15, low: 25565.9, close: 25607.2 },
                prev_close_price: null,
              },
              'BSE_INDEX:SENSEX': {
                last_price: 83589.66,
                net_change: -738.93,
                ohlc: { open: 84093.24, high: 84286.18, low: 83547.09, close: 83589.66 },
                prev_close_price: null,
              },
            },
          },
        }),
      },
    });

    const indices = await provider.getIndexQuotes();
    expect(indices.nifty50.value).toBe(25607.2);
    expect(indices.nifty50.previousClose).toBe(25884.5);
    expect(indices.nifty50.change).toBe(-277.3);
    expect(indices.nifty50.priceSourceType).toBe('REST_SNAPSHOT');
    expect(indices.nifty50.isStreaming).toBe(false);
  });
});
