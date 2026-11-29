import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import Stock from '../models/Stock.js';
import User from '../models/User.js';
import UpstoxMarketDataProvider from '../providers/market/UpstoxMarketDataProvider.js';
import { DATA_CLASSIFICATIONS } from '../providers/market/BaseMarketDataProvider.js';
import {
  UpstoxWsFeedService,
  getFeedResponseProtoType,
} from '../services/upstoxWsFeedService.js';
import priceStreamBroker from '../services/priceStreamBroker.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([Stock.init(), User.init()]);
}, 180000);

afterAll(async () => {
  priceStreamBroker.closeAll();
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  priceStreamBroker.closeAll();
  await Promise.all([Stock.deleteMany({}), User.deleteMany({})]);
});

describe('Phase 9 Stage 2 — UpstoxMarketDataProvider (REST V3)', () => {
  it('chunks getQuotesByInstrumentKeys into max 500 keys per request and normalizes quotes', async () => {
    const calls = [];
    const mockHttp = {
      get: async (url, config) => {
        const keys = config.params.instrument_key.split(',');
        calls.push(keys.length);
        const data = {};
        for (const k of keys) {
          data[k] = {
            last_price: 1234.5,
            ohlc: { open: 1220, high: 1245, low: 1215, close: 1200 },
            volume: 50000,
          };
        }
        return { status: 200, data: { status: 'success', data } };
      },
    };

    const provider = new UpstoxMarketDataProvider({
      httpClient: mockHttp,
      getToken: () => 'test-token',
    });

    const keys = Array.from({ length: 650 }, (_, i) => `NSE_EQ|INE${String(i).padStart(9, '0')}`);
    const quotes = await provider.getQuotesByInstrumentKeys(keys);

    expect(calls).toEqual([500, 150]);
    expect(quotes).toHaveLength(650);
    expect(quotes[0].currentPrice).toBe(1234.5);
    expect(quotes[0].change).toBe(34.5);
    expect(quotes[0].dataClassification).toBe(DATA_CLASSIFICATIONS.REAL_TIME);
  });

  it('resolves Stock instrumentKey for getQuote and handles missing token / 429 rate limit', async () => {
    await Stock.create({
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      isin: 'INE467B01029',
      instrumentKey: 'NSE_EQ|INE467B01029',
    });

    const unconfigured = new UpstoxMarketDataProvider({ getToken: () => '' });
    await expect(unconfigured.getQuote('TCS', 'NSE')).rejects.toThrow(/UPSTOX_ANALYTICS_TOKEN/);

    const rateLimited = new UpstoxMarketDataProvider({
      getToken: () => 'test-token',
      httpClient: {
        get: async () => ({ status: 429, headers: { 'retry-after': '15' }, data: {} }),
      },
    });
    await expect(rateLimited.getQuote('TCS', 'NSE')).rejects.toThrow(/Retry-After: 15/);
  });

  it('fetches index quotes and historical EOD candles', async () => {
    const mockHttp = {
      get: async (url) => {
        if (url.includes('market-quote/quotes')) {
          return {
            status: 200,
            data: {
              data: {
                'NSE_INDEX|Nifty 50': { last_price: 24500, ohlc: { close: 24400 } },
                'BSE_INDEX|SENSEX': { last_price: 80500, ohlc: { close: 80200 } },
              },
            },
          };
        }
        return {
          status: 200,
          data: {
            data: {
              candles: [
                ['2026-11-24T00:00:00+05:30', 3800, 3850, 3790, 3840, 120000, 0],
                ['2026-11-23T00:00:00+05:30', 3750, 3810, 3740, 3800, 100000, 0],
              ],
            },
          },
        };
      },
    };

    const provider = new UpstoxMarketDataProvider({
      httpClient: mockHttp,
      getToken: () => 'test-token',
    });

    const indices = await provider.getIndexQuotes();
    expect(indices.nifty50.value).toBe(24500);
    expect(indices.nifty50.dataClassification).toBe(DATA_CLASSIFICATIONS.REAL_TIME);
    expect(indices.sensex.value).toBe(80500);

    // After market close, REST closing snapshots are END_OF_DAY (never labeled REAL_TIME)
    const afterHoursProvider = new UpstoxMarketDataProvider({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      isMarketOpen: () => false,
    });
    const closedIndices = await afterHoursProvider.getIndexQuotes();
    expect(closedIndices.nifty50.dataClassification).toBe(DATA_CLASSIFICATIONS.END_OF_DAY);
    expect(closedIndices.nifty50.isStreaming).toBe(false);

    const candles = await provider.getHistoricalPrices('TCS', {
      instrumentKey: 'NSE_EQ|INE467B01029',
      days: 7,
    });
    expect(candles).toHaveLength(2);
    expect(candles[0].date).toBe('2026-11-23');
    expect(candles[1].price).toBe(3840);
    expect(candles[1].dataClassification).toBe(DATA_CLASSIFICATIONS.END_OF_DAY);
  });
});

describe('Phase 9 Stage 2 — UpstoxWsFeedService (Protobuf + Priority Caps)', () => {
  it('decodes Protobuf FeedResponse frames into normalized REAL_TIME ticks', async () => {
    const FeedResponse = await getFeedResponseProtoType();
    const payload = FeedResponse.create({
      type: 1, // live_feed
      currentTs: Date.now(),
      feeds: {
        'NSE_EQ|INE467B01029': {
          fullFeed: {
            marketFF: {
              ltpc: { ltp: 3920.5, ltt: Date.now(), ltq: 10, cp: 3900 },
              vtt: 450000,
              marketOHLC: {
                ohlc: [{ interval: '1d', open: 3905, high: 3930, low: 3895, close: 3900 }],
              },
            },
          },
        },
      },
    });
    const buffer = FeedResponse.encode(payload).finish();

    const wsService = new UpstoxWsFeedService({ getToken: () => '' });
    const ticks = await wsService.decodeBuffer(buffer);

    expect(ticks).toHaveLength(1);
    expect(ticks[0].instrumentKey).toBe('NSE_EQ|INE467B01029');
    expect(ticks[0].currentPrice).toBe(3920.5);
    expect(ticks[0].change).toBe(20.5);
    expect(ticks[0].volume).toBe(450000);
    expect(ticks[0].dataClassification).toBe(DATA_CLASSIFICATIONS.REAL_TIME);
  });

  it('prioritizes indices -> holdings -> watchlist -> viewed and enforces combined capacity cap', () => {
    const wsService = new UpstoxWsFeedService({
      getToken: () => '',
      maxCombinedLtpc: 5,
      maxCombinedFull: 3,
    });

    wsService.setBucketKeys('holdings', ['NSE_EQ|H1', 'NSE_EQ|H2']);
    wsService.setBucketKeys('watchlist', ['NSE_EQ|W1']);
    wsService.setBucketKeys('viewed', ['NSE_EQ|V1', 'NSE_EQ|V2']);

    const plan = wsService.buildSubscriptionPlan();
    expect(plan.totalSubscribed).toBe(5);
    expect(plan.fullKeys).toEqual(['NSE_INDEX|Nifty 50', 'BSE_INDEX|SENSEX', 'NSE_EQ|H1']);
    expect(plan.ltpcKeys).toEqual(['NSE_EQ|H2', 'NSE_EQ|W1']);
    expect(plan.droppedForCapacity).toEqual(['NSE_EQ|V1', 'NSE_EQ|V2']);
  });

  it('no-ops gracefully on start() when UPSTOX_ANALYTICS_TOKEN is not configured', async () => {
    const wsService = new UpstoxWsFeedService({ getToken: () => '' });
    const result = await wsService.start();
    expect(result).toEqual({ started: false, status: 'NOT_CONFIGURED' });
  });
});

describe('Phase 9 Stage 2 — SSE PriceStreamBroker & /api/stream/prices', () => {
  it('rejects unauthenticated requests to /api/stream/prices with 401', async () => {
    const res = await request(app).get('/api/stream/prices');
    expect(res.status).toBe(401);
  });

  it('rejects untrusted Origin on /api/stream/prices with 403 FORBIDDEN_ORIGIN', async () => {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/auth/csrf-token');
    const csrfToken = csrfRes.body.csrfToken;

    const regRes = await agent
      .post('/api/user/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Stream User',
        email: 'stream@example.com',
        password: 'Password123!',
      });
    expect(regRes.status).toBe(201);

    const res = await agent
      .get('/api/stream/prices')
      .set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('filters and broadcasts SSE price ticks only to matching subscribed clients', () => {
    const writesA = [];
    const writesB = [];
    const makeMockRes = (sink) => ({
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      write(chunk) { sink.push(chunk); },
      on() {},
      end() {},
    });

    priceStreamBroker.addClient(makeMockRes(writesA), ['NSE_EQ|INE467B01029']);
    priceStreamBroker.addClient(makeMockRes(writesB), ['NSE_EQ|INE009A01021']);

    const delivered = priceStreamBroker.broadcastTick({
      instrumentKey: 'NSE_EQ|INE467B01029',
      currentPrice: 3950,
    });

    expect(delivered).toBe(1);
    expect(writesA.some((w) => w.includes('event: price') && w.includes('3950'))).toBe(true);
    expect(writesB.some((w) => w.includes('3950'))).toBe(false);
  });
});
