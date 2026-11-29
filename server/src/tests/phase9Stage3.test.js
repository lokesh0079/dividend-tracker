import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import User from '../models/User.js';
import Dividend from '../models/Dividend.js';
import Notification from '../models/Notification.js';
import SyncLock from '../models/SyncLock.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import CorporateActionScanCheckpoint from '../models/CorporateActionScanCheckpoint.js';
import {
  parseUpstoxCorporateAction,
  diffCorporateAction,
} from '../services/corporateActionParser.js';
import {
  CorporateActionsScanner,
  CA_SCAN_LOCK_NAME,
} from '../services/corporateActionsScanner.js';
import distributedLockService from '../services/distributedLockService.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    Stock.init(),
    Portfolio.init(),
    User.init(),
    Dividend.init(),
    Notification.init(),
    SyncLock.init(),
    PersonalDividendEvent.init(),
    CorporateActionScanCheckpoint.init(),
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
    User.deleteMany({}),
    Dividend.deleteMany({}),
    Notification.deleteMany({}),
    SyncLock.deleteMany({}),
    PersonalDividendEvent.deleteMany({}),
    CorporateActionScanCheckpoint.deleteMany({}),
  ]);
});

describe('Phase 9 Stage 3 — CorporateActionParser', () => {
  it('maps expiry_date -> exDate, parses event_details/purpose, and preserves rawProviderPayload', () => {
    const raw = {
      isin: 'INE467B01029',
      company_name: 'Tata Consultancy Services Ltd.',
      type: 'DIVIDEND',
      purpose: 'Interim Dividend - Rs. 10.00 Per Share',
      expiry_date: '2026-11-20',
      amount: 10,
      event_details: {
        dividend_type: 'INTERIM',
        record_date: '2026-11-21',
        announcement_date: '2026-11-10',
      },
    };

    const parsed = parseUpstoxCorporateAction(raw);
    expect(parsed.source).toBe('UPSTOX_REPORTED');
    expect(parsed.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(parsed.eventStatus).toBe('ACTIVE');
    expect(parsed.exDate.toISOString().slice(0, 10)).toBe('2026-11-20');
    expect(parsed.recordDate.toISOString().slice(0, 10)).toBe('2026-11-21');
    expect(parsed.announcementDate.toISOString().slice(0, 10)).toBe('2026-11-10');
    expect(parsed.dividendType).toBe('INTERIM');
    expect(parsed.dividendAmount).toBe(10);
    expect(parsed.parseWarnings).toEqual([]);
    expect(parsed.rawProviderPayload).toEqual(raw);
  });

  it('parses live Upstox response format (name: "Dividend" and event_details array)', () => {
    const liveRaw = {
      name: 'Dividend',
      expiry_date: '14 Oct 2026',
      amount: 12,
      ratio: null,
      event_details: [
        { name: 'Announcement date', value: '22 Sep 2026' },
        { name: 'Ex dividend date', value: '14 Oct 2026' },
        { name: 'Record date', value: '14 Oct 2026' },
        { name: 'Dividend type', value: 'Interim' },
        { name: 'Amount', value: '12.0' },
        { name: 'Details', value: 'Rs.12.0000 per share(1200%)Second Interim Dividend' },
      ],
    };

    const parsed = parseUpstoxCorporateAction(liveRaw, 'INE467B01029');
    expect(parsed).not.toBeNull();
    expect(parsed.dividendType).toBe('INTERIM');
    expect(parsed.dividendAmount).toBe(12);
    expect(parsed.exDate.toISOString().slice(0, 10)).toBe('2026-10-14');
    expect(parsed.recordDate.toISOString().slice(0, 10)).toBe('2026-10-14');
    expect(parsed.announcementDate.toISOString().slice(0, 10)).toBe('2026-09-22');
    expect(parsed.parseWarnings).toEqual([]);
  });

  it('handles missing/malformed dates without inventing values and records parseWarnings', () => {
    const raw = {
      isin: 'INE009A01021',
      type: 'DIVIDEND',
      purpose: 'Final Dividend',
      expiry_date: 'not-a-date',
    };

    const parsed = parseUpstoxCorporateAction(raw);
    expect(parsed.exDate).toBeNull();
    expect(parsed.recordDate).toBeNull();
    expect(parsed.announcementDate).toBeNull();
    expect(parsed.dividendAmount).toBeNull();
    expect(parsed.parseWarnings).toContain('UNPARSEABLE_EXPIRY_DATE');
    expect(parsed.parseWarnings).toContain('MISSING_RECORD_DATE');
    expect(parsed.parseWarnings).toContain('MISSING_ANNOUNCEMENT_DATE');
    expect(parsed.parseWarnings).toContain('MISSING_DIVIDEND_AMOUNT');
  });

  it('detects meaningful changes and cancellation via diffCorporateAction', () => {
    const base = parseUpstoxCorporateAction({
      isin: 'INE467B01029',
      type: 'Interim Dividend',
      purpose: 'Interim Dividend - Rs. 10',
      expiry_date: '2026-11-20',
      amount: 10,
    });
    const updated = parseUpstoxCorporateAction({
      isin: 'INE467B01029',
      type: 'Interim Dividend',
      purpose: 'Interim Dividend - Rs. 12',
      expiry_date: '2026-11-22',
      amount: 12,
    });

    expect(updated.providerEventKey).toBe(base.providerEventKey);
    const diff = diffCorporateAction(base, updated);
    expect(diff.hasMeaningfulChange).toBe(true);
    expect(diff.changedFields).toEqual(expect.arrayContaining(['exDate', 'dividendAmount', 'purpose']));
    expect(diff.nextEventStatus).toBe('UPDATED');

    const cancelled = parseUpstoxCorporateAction({
      isin: 'INE467B01029',
      type: 'Interim Dividend',
      purpose: 'Interim Dividend Cancelled',
      expiry_date: '2026-11-22',
      status: 'CANCELLED',
    });
    const cancelDiff = diffCorporateAction(updated, cancelled);
    expect(cancelDiff.nextEventStatus).toBe('CANCELLED');
  });
});

describe('Phase 9 Stage 3 — CorporateActionsScanner, Recovery, Notifications & Isolation', () => {
  it('scans priority holdings, prevents duplicate events/notifications, detects updates, and isolates from public calendar', async () => {
    const user = await User.create({
      name: 'Personal User',
      email: 'personal@example.com',
      password: 'Password123!',
      role: 'user',
    });

    await Stock.insertMany([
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

    await Portfolio.create({
      userId: user._id,
      name: 'My Portfolio',
      holdings: [
        {
          stockSymbol: 'TCS',
          exchange: 'NSE',
          shares: 10,
          purchasePrice: 3800,
          purchaseDate: new Date('2026-01-01'),
        },
      ],
    });

    let currentAmount = 10;
    let currentExpiry = '2026-11-20';
    const mockHttp = {
      get: async () => ({
        status: 200,
        data: {
          data: [
            {
              isin: 'INE467B01029',
              company_name: 'Tata Consultancy Services Ltd.',
              type: 'Interim Dividend',
              purpose: `Interim Dividend - Rs. ${currentAmount}`,
              expiry_date: currentExpiry,
              amount: currentAmount,
            },
          ],
        },
      }),
    };

    const scanner = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
    });

    // Run 1: creates event + 1 notification
    const run1 = await scanner.runScan({ tier: 'PRIORITY' });
    expect(run1.totalIsins).toBe(1); // Unique ISIN even though dual-listed!
    expect(run1.eventsCreated).toBe(1);
    expect(await PersonalDividendEvent.countDocuments({})).toBe(1);
    expect(await Notification.countDocuments({ userId: user._id })).toBe(1);

    // Run 2 (identical): idempotent, 0 new events, 0 duplicate notifications
    const run2 = await scanner.runScan({ tier: 'PRIORITY' });
    expect(run2.eventsCreated).toBe(0);
    expect(run2.eventsUpdated).toBe(0);
    expect(await PersonalDividendEvent.countDocuments({})).toBe(1);
    expect(await Notification.countDocuments({ userId: user._id })).toBe(1);

    // Run 3 (changed amount & exDate): updates event, appends revisionHistory, keeps PENDING_VERIFICATION
    currentAmount = 15;
    currentExpiry = '2026-11-25';
    const run3 = await scanner.runScan({ tier: 'PRIORITY' });
    expect(run3.eventsUpdated).toBe(1);

    const updatedEvent = await PersonalDividendEvent.findOne({ isin: 'INE467B01029' }).lean();
    expect(updatedEvent.source).toBe('UPSTOX_REPORTED');
    expect(updatedEvent.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(updatedEvent.eventStatus).toBe('UPDATED');
    expect(updatedEvent.revisionNumber).toBe(2);
    expect(updatedEvent.revisionHistory).toHaveLength(1);
    expect(updatedEvent.revisionHistory[0].previousValues.dividendAmount).toBe(10);
    expect(await Notification.countDocuments({ userId: user._id })).toBe(2);

    // Public directory & public calendar remain 100% isolated (0 Upstox-reported events leaked)
    const publicDivs = await request(app).get('/api/dividends');
    expect(publicDivs.status).toBe(200);
    expect(publicDivs.body.data).toHaveLength(0);
    const publicCal = await request(app).get('/api/dividends/calendar');
    expect(publicCal.status).toBe(200);
    expect(publicCal.body.data).toHaveLength(0);
  });

  it('rotates universe scan across batches, recovers missed/interrupted checkpoints, and honors Retry-After', async () => {
    await Stock.insertMany([
      { symbol: 'AAA', name: 'AAA Ltd', exchange: 'NSE', isin: 'INE001A01001', instrumentKey: 'NSE_EQ|INE001A01001' },
      { symbol: 'BBB', name: 'BBB Ltd', exchange: 'NSE', isin: 'INE002A01002', instrumentKey: 'NSE_EQ|INE002A01002' },
      { symbol: 'CCC', name: 'CCC Ltd', exchange: 'NSE', isin: 'INE003A01003', instrumentKey: 'NSE_EQ|INE003A01003' },
    ]);

    const sleepCalls = [];
    let failFirst429 = true;
    const fetchedIsins = [];

    const mockHttp = {
      get: async (url) => {
        if (failFirst429 && url.includes('INE002A01002')) {
          failFirst429 = false;
          return { status: 429, headers: { 'retry-after': '2' }, data: {} };
        }
        fetchedIsins.push(url.split('/').slice(-2)[0]);
        return { status: 200, data: { data: [] } };
      },
    };

    const scanner = new CorporateActionsScanner({
      httpClient: mockHttp,
      getToken: () => 'test-token',
      requestDelayMs: 0,
      universeBatchSize: 2,
      baseBackoffMs: 100,
      sleepFn: async (ms) => { sleepCalls.push(ms); },
    });

    // Simulate interrupted IN_PROGRESS checkpoint at cursorIndex=1 (INE002A01002)
    await CorporateActionScanCheckpoint.create({
      tier: 'UNIVERSE',
      status: 'IN_PROGRESS',
      cursorIndex: 1,
      lastProcessedIsin: 'INE001A01001',
      totalIsins: 3,
    });

    const recovered = await scanner.recoverMissedScans();
    const universeRun = recovered.find((r) => r.tier === 'UNIVERSE');
    expect(universeRun.startIndex).toBe(1);
    expect(universeRun.processedInRun).toBe(2); // INE002A01002 & INE003A01003
    expect(universeRun.nextCursorIndex).toBe(0); // Wrapped cleanly after finishing universe
    expect(fetchedIsins).toEqual(['INE002A01002', 'INE003A01003']);
    expect(sleepCalls).toContain(2000); // Retry-After: 2s honored
  });

  it('respects SyncLock mutual exclusion across concurrent scanner workers', async () => {
    const lock = await distributedLockService.acquireLock(CA_SCAN_LOCK_NAME, 'other-worker', 60000);
    expect(lock.acquired).toBe(true);

    const scanner = new CorporateActionsScanner({ getToken: () => 'test-token' });
    const res = await scanner.runScan({ tier: 'PRIORITY' });
    expect(res).toEqual({ skipped: true, reason: 'LOCK_HELD' });

    await distributedLockService.releaseLock(CA_SCAN_LOCK_NAME, 'other-worker');
  });
});
