import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import User from '../models/User.js';
import CorporateActionScanCheckpoint from '../models/CorporateActionScanCheckpoint.js';
import CorporateActionRetryItem from '../models/CorporateActionRetryItem.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import SyncLock from '../models/SyncLock.js';
import { CorporateActionsScanner } from '../services/corporateActionsScanner.js';

describe('CorporateActionsScanner — Persistent Per-ISIN Retry Tracking & Progress Accounting', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      Stock.init(),
      Portfolio.init(),
      User.init(),
      CorporateActionScanCheckpoint.init(),
      CorporateActionRetryItem.init(),
      PersonalDividendEvent.init(),
      SyncLock.init(),
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      Stock.deleteMany({}),
      Portfolio.deleteMany({}),
      User.deleteMany({}),
      CorporateActionScanCheckpoint.deleteMany({}),
      CorporateActionRetryItem.deleteMany({}),
      PersonalDividendEvent.deleteMany({}),
      SyncLock.deleteMany({}),
    ]);
  });

  it('1. Retry success marks failure resolved and updates successful/unresolved counts', async () => {
    await Stock.create([
      { symbol: 'ALPHA', name: 'Alpha Ltd', exchange: 'NSE', isin: 'INE001A01001', instrumentKey: 'NSE_EQ|INE001A01001', isActive: true },
      { symbol: 'BETA', name: 'Beta Ltd', exchange: 'NSE', isin: 'INE002A01002', instrumentKey: 'NSE_EQ|INE002A01002', isActive: true },
    ]);

    let failBeta = true;
    const mockHttp = {
      get: async (url) => {
        if (url.includes('INE002A01002') && failBeta) {
          return { status: 429, headers: { 'retry-after': '1' }, data: {} };
        }
        return {
          status: 200,
          headers: {},
          data: {
            data: [
              {
                name: 'Dividend',
                expiry_date: '2026-08-10',
                amount: 5,
                event_details: [
                  { name: 'Ex dividend date', value: '10 Aug 2026' },
                  { name: 'Dividend type', value: 'Final' },
                  { name: 'Amount', value: '5.0' },
                ],
              },
            ],
          },
        };
      },
    };

    const scanner = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 10,
      maxRetries: 0,
      retryQueueBaseBackoffMs: 10,
      sleepFn: async () => {},
    });

    const run1 = await scanner.runScan({ tier: 'UNIVERSE', resume: true });
    expect(run1.failedInRun).toBe(1);
    expect(run1.unresolvedFailuresCount).toBe(1);
    expect(run1.pendingRetriesCount).toBe(1);
    expect(run1.successfullyScannedCount).toBe(1);
    expect(run1.completedFullTraversal).toBe(true);

    const retryItem1 = await CorporateActionRetryItem.findOne({ tier: 'UNIVERSE', isin: 'INE002A01002' }).lean();
    expect(retryItem1).toBeTruthy();
    expect(retryItem1.errorStatus).toBe(429);
    expect(retryItem1.attemptCount).toBe(1);
    expect(retryItem1.retryAfterMs).toBe(1000);
    expect(retryItem1.resolvedAt).toBeNull();

    // Make retry due immediately and allow BETA to succeed
    await CorporateActionRetryItem.updateOne(
      { _id: retryItem1._id },
      { $set: { nextRetryAt: new Date(Date.now() - 1000) } }
    );
    failBeta = false;

    const run2 = await scanner.runScan({ tier: 'UNIVERSE', resume: true });
    expect(run2.retriesAttempted).toBe(1);
    expect(run2.retriesSucceeded).toBe(1);
    expect(run2.unresolvedFailuresCount).toBe(0);
    expect(run2.pendingRetriesCount).toBe(0);
    expect(run2.successfullyScannedCount).toBe(2);

    const retryItemAfter = await CorporateActionRetryItem.findById(retryItem1._id).lean();
    expect(retryItemAfter.resolvedAt).toBeTruthy();
    expect(retryItemAfter.nextRetryAt).toBeNull();

    const cp = await CorporateActionScanCheckpoint.findOne({ tier: 'UNIVERSE' }).lean();
    expect(cp.failedCount).toBe(0);
    expect(cp.failedIsins).toHaveLength(0);
    expect(cp.resolvedRetriesCount).toBe(1);
  });

  it('2. Repeated failures increment attemptCount, apply exponential backoff, and deduplicate per ISIN', async () => {
    await Stock.create({
      symbol: 'GAMMA',
      name: 'Gamma Ltd',
      exchange: 'NSE',
      isin: 'INE003A01003',
      instrumentKey: 'NSE_EQ|INE003A01003',
      isActive: true,
    });

    const mockHttp = {
      get: async () => ({ status: 503, headers: {}, data: {} }),
    };

    const scanner = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 10,
      maxRetries: 0,
      retryQueueBaseBackoffMs: 1000,
      retryQueueMaxBackoffMs: 60000,
      sleepFn: async () => {},
    });

    await scanner.runScan({ tier: 'UNIVERSE', resume: true });
    const first = await CorporateActionRetryItem.findOne({ tier: 'UNIVERSE', isin: 'INE003A01003' }).lean();
    expect(first.attemptCount).toBe(1);
    expect(first.errorStatus).toBe(503);
    const firstDelay = new Date(first.nextRetryAt).getTime() - new Date(first.lastAttemptAt).getTime();
    expect(firstDelay).toBe(1000);

    // Force due and fail a second time
    await CorporateActionRetryItem.updateOne({ _id: first._id }, { $set: { nextRetryAt: new Date(Date.now() - 100) } });
    await scanner.runScan({ tier: 'UNIVERSE', resume: true });

    const allDocs = await CorporateActionRetryItem.find({ tier: 'UNIVERSE', isin: 'INE003A01003' }).lean();
    expect(allDocs).toHaveLength(1); // Deduplicated!
    expect(allDocs[0].attemptCount).toBe(2);
    const secondDelay = new Date(allDocs[0].nextRetryAt).getTime() - new Date(allDocs[0].lastAttemptAt).getTime();
    expect(secondDelay).toBe(2000); // Exponential backoff 2x
  });

  it('3. Respects Retry-After header and avoids duplicate HTTP requests in same run', async () => {
    await Stock.create({
      symbol: 'DELTA',
      name: 'Delta Ltd',
      exchange: 'NSE',
      isin: 'INE004A01004',
      instrumentKey: 'NSE_EQ|INE004A01004',
      isActive: true,
    });

    const sleepCalls = [];
    let callCount = 0;
    const mockHttp = {
      get: async () => {
        callCount += 1;
        return { status: 429, headers: { 'retry-after': '4' }, data: {} };
      },
    };

    const scanner = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 10,
      maxRetries: 1,
      retryQueueBaseBackoffMs: 100,
      sleepFn: async (ms) => { sleepCalls.push(ms); },
    });

    await scanner.runScan({ tier: 'UNIVERSE', resume: true });
    expect(sleepCalls).toContain(4000);
    expect(callCount).toBe(2); // 1 initial + 1 immediate retry

    const item = await CorporateActionRetryItem.findOne({ tier: 'UNIVERSE', isin: 'INE004A01004' }).lean();
    expect(item.retryAfterMs).toBe(4000);
    expect(item.retryAfterRaw).toBe('4');

    // Make due, then verify Phase A + Phase B do NOT call the ISIN twice in the same run
    await CorporateActionRetryItem.updateOne({ _id: item._id }, { $set: { nextRetryAt: new Date(Date.now() - 100) } });
    callCount = 0;
    await scanner.runScan({ tier: 'UNIVERSE', resume: true });
    expect(callCount).toBe(2); // Only Phase A (1 + 1 retry), skipped in Phase B!
  });

  it('4. Persists retry queue across scanner restarts and never truncates >50 failed ISINs', async () => {
    const stocks = Array.from({ length: 55 }, (_, i) => {
      const code = String(i + 1).padStart(3, '0');
      const isin = `INE900A01${code}`;
      return {
        symbol: `SYM${code}`,
        name: `Company ${code}`,
        exchange: 'NSE',
        isin,
        instrumentKey: `NSE_EQ|${isin}`,
        isActive: true,
      };
    });
    await Stock.create(stocks);

    // Fail with 500 (not 429, so circuit breaker doesn't abort early) to test >50 retention
    let shouldFail = true;
    const mockHttp = {
      get: async () => (shouldFail ? { status: 500, headers: {}, data: {} } : { status: 200, headers: {}, data: { data: [] } }),
    };

    const scannerBeforeRestart = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 60,
      maxRetries: 0,
      retryQueueBaseBackoffMs: 10,
      sleepFn: async () => {},
    });

    const run1 = await scannerBeforeRestart.runScan({ tier: 'UNIVERSE', resume: true });
    expect(run1.unresolvedFailuresCount).toBe(55);

    const cp1 = await CorporateActionScanCheckpoint.findOne({ tier: 'UNIVERSE' }).lean();
    expect(cp1.failedIsins).toHaveLength(55); // No 50-item truncation!
    expect(await CorporateActionRetryItem.countDocuments({ tier: 'UNIVERSE', resolvedAt: null })).toBe(55);

    // Simulate backend restart with a brand new scanner instance
    shouldFail = false;
    await CorporateActionRetryItem.updateMany({}, { $set: { nextRetryAt: new Date(Date.now() - 100) } });

    const scannerAfterRestart = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 60,
      universeRetryBatchSize: 60,
      maxRetries: 0,
      sleepFn: async () => {},
    });

    const run2 = await scannerAfterRestart.runScan({ tier: 'UNIVERSE', resume: true });
    expect(run2.retriesAttempted).toBe(55);
    expect(run2.retriesSucceeded).toBe(55);
    expect(run2.unresolvedFailuresCount).toBe(0);
    expect(run2.successfullyScannedCount).toBe(55);
  });

  it('5. Applies equivalent persistent failure and resolution tracking to PRIORITY tier', async () => {
    const user = await User.create({
      name: 'Priority Tester',
      email: 'priority_retry@example.com',
      password: 'Password123!',
    });
    await Stock.create({
      symbol: 'TCS',
      name: 'TCS Ltd',
      exchange: 'NSE',
      isin: 'INE467B01029',
      instrumentKey: 'NSE_EQ|INE467B01029',
      isActive: true,
    });
    await Portfolio.create({
      userId: user._id,
      holdings: [{ stockSymbol: 'TCS', exchange: 'NSE', shares: 10, purchasePrice: 3000 }],
    });

    let failPriority = true;
    const scanner = new CorporateActionsScanner({
      httpClient: {
        get: async () => (failPriority ? { status: 429, headers: {}, data: {} } : { status: 200, headers: {}, data: { data: [] } }),
      },
      getToken: () => 'test-token',
      requestDelayMs: 0,
      maxRetries: 0,
      retryQueueBaseBackoffMs: 10,
      sleepFn: async () => {},
    });

    const pRun1 = await scanner.runScan({ tier: 'PRIORITY', resume: true });
    expect(pRun1.unresolvedFailuresCount).toBe(1);
    expect(pRun1.pendingRetriesCount).toBe(1);

    const pRetry = await CorporateActionRetryItem.findOne({ tier: 'PRIORITY', isin: 'INE467B01029' }).lean();
    expect(pRetry).toBeTruthy();
    expect(pRetry.errorStatus).toBe(429);

    failPriority = false;
    await CorporateActionRetryItem.updateOne({ _id: pRetry._id }, { $set: { nextRetryAt: new Date(Date.now() - 100) } });

    const pRun2 = await scanner.runScan({ tier: 'PRIORITY', resume: true });
    expect(pRun2.retriesSucceeded).toBe(1);
    expect(pRun2.unresolvedFailuresCount).toBe(0);
    expect(pRun2.successfullyScannedCount).toBe(1);
  });
});
