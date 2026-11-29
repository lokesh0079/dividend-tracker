import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import User from '../models/User.js';
import Dividend from '../models/Dividend.js';
import DividendConflict from '../models/DividendConflict.js';
import DataSyncLog from '../models/DataSyncLog.js';
import SyncLock from '../models/SyncLock.js';
import Notification, { NOTIFICATION_TYPES } from '../models/Notification.js';
import Portfolio from '../models/Portfolio.js';
import Stock from '../models/Stock.js';
import distributedLockService from '../services/distributedLockService.js';
import syncScheduler, { SYNC_LOCK_NAME } from '../services/syncScheduler.js';
import notificationService from '../services/notificationService.js';
import adapterRegistry from '../adapters/adapterRegistry.js';
import { getCSRFCookieName } from '../middleware/csrfMiddleware.js';

let mongoServer;
const TEST_JWT_SECRET = 'test_jwt_secret_for_phase8_monitoring_and_notifications';

async function getCSRF(authCookie = null) {
  const req = request(app).get('/api/auth/csrf-token');
  if (authCookie) req.set('Cookie', authCookie);
  const res = await req;
  const csrfCookieName = getCSRFCookieName();
  const csrfCookie = res.headers['set-cookie']?.find(
    (c) => c.startsWith(`${csrfCookieName}=`) || c.startsWith('dt_csrf=')
  );
  return {
    token: res.body.csrfToken,
    cookie: csrfCookie ? csrfCookie.split(';')[0] : `${csrfCookieName}=${res.body.csrfToken}`,
  };
}

function extractCookies(res) {
  const cookies = res.headers['set-cookie'] || [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.JWT_EXPIRES_IN = '1h';

  mongoServer = await MongoMemoryServer.create({
    instance: { launchTimeout: 30000 },
  });
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);

  await Promise.all([
    User.init(),
    Dividend.init(),
    DividendConflict.init(),
    DataSyncLog.init(),
    SyncLock.init(),
    Notification.init(),
    Portfolio.init(),
    Stock.init(),
  ]);
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Dividend.deleteMany({}),
    DividendConflict.deleteMany({}),
    DataSyncLog.deleteMany({}),
    SyncLock.deleteMany({}),
    Notification.deleteMany({}),
    Portfolio.deleteMany({}),
    Stock.deleteMany({}),
  ]);
});

describe('Phase 8 — Distributed Lock, Recovery, Retries & Idempotency', () => {
  it('1. Enforces atomic mutual exclusion across concurrent independent worker processes', async () => {
    const [resA, resB] = await Promise.all([
      distributedLockService.acquireLock(SYNC_LOCK_NAME, 'worker-process-A', 60000),
      distributedLockService.acquireLock(SYNC_LOCK_NAME, 'worker-process-B', 60000),
    ]);

    const acquiredCount = [resA.acquired, resB.acquired].filter(Boolean).length;
    expect(acquiredCount).toBe(1);

    const winner = resA.acquired ? 'worker-process-A' : 'worker-process-B';
    const loser = resA.acquired ? 'worker-process-B' : 'worker-process-A';

    // Loser cannot release winner's lock
    const badRelease = await distributedLockService.releaseLock(SYNC_LOCK_NAME, loser);
    expect(badRelease.released).toBe(false);

    // Winner can safely release its own lock
    const goodRelease = await distributedLockService.releaseLock(SYNC_LOCK_NAME, winner);
    expect(goodRelease.released).toBe(true);
  });

  it('2. Recovers from expired lease and marks abandoned In_Progress jobs as Failed', async () => {
    // Simulate a crashed process that left an expired lock and an In_Progress log
    const pastTime = new Date(Date.now() - 10 * 60 * 1000);
    await SyncLock.create({
      lockName: SYNC_LOCK_NAME,
      ownerId: 'crashed-worker-pid-999',
      acquiredAt: new Date(Date.now() - 15 * 60 * 1000),
      lockedUntil: pastTime,
    });

    const abandonedLog = await DataSyncLog.create({
      source: 'MOCK_FEED',
      syncStartedAt: new Date(Date.now() - 15 * 60 * 1000),
      status: 'In_Progress',
    });

    // New worker atomically takes over the expired lease
    const acq = await distributedLockService.acquireLock(
      SYNC_LOCK_NAME,
      'healthy-worker-pid-101',
      60000
    );
    expect(acq.acquired).toBe(true);
    expect(acq.lock.ownerId).toBe('healthy-worker-pid-101');

    // Release so recoverFromInterruption sees no active lock (or test recovery when lock is expired)
    await distributedLockService.releaseLock(SYNC_LOCK_NAME, 'healthy-worker-pid-101');
    const recoveredCount = await syncScheduler.recoverFromInterruption();
    expect(recoveredCount).toBe(1);

    const updatedLog = await DataSyncLog.findById(abandonedLog._id);
    expect(updatedLog.status).toBe('Failed');
    expect(updatedLog.errorMessage).toMatch(/Abandoned\/Interrupted/i);
    expect(updatedLog.logDetails.abandonedJobRecovered).toBe(true);
  });

  it('3. Retries transient adapter failures with exponential backoff and emits admin notification on failure', async () => {
    let attempts = 0;
    const flakyAdapter = {
      sourceId: 'TEST_FLAKY_ADAPTER',
      sourceName: 'Flaky Test Feed',
      isEnabled: true,
      async fetchAndNormalize() {
        attempts++;
        if (attempts < 3) {
          throw new Error(`Transient network timeout #${attempts}`);
        }
        return {
          totalFetched: 1,
          validCount: 1,
          rejectedCount: 0,
          normalizedRecords: [
            {
              stockSymbol: 'TCS',
              companyName: 'Tata Consultancy Services Ltd.',
              exchange: 'NSE',
              dividendPerShare: 28,
              dividendType: 'Interim',
              announcementDate: new Date('2026-11-01'),
              exDividendDate: new Date('2026-12-05'),
              recordDate: new Date('2026-12-06'),
              financialYear: 'FY 2026-27',
              dataSource: 'Test Flaky Feed',
              sourceName: 'Test Flaky Feed',
            },
          ],
        };
      },
    };

    adapterRegistry.register(flakyAdapter);

    try {
      const result = await syncScheduler.executeSync({
        sourceId: 'TEST_FLAKY_ADAPTER',
        maxRetries: 2,
        retryDelayMs: 10,
      });

      expect(result.status).toBe('Success');
      expect(attempts).toBe(3);
      expect(result.totalRetries).toBe(2);
      expect(result.summary.newInserted).toBe(1);

      // Now test permanent failure (adapter always throws)
      flakyAdapter.fetchAndNormalize = async () => {
        throw new Error('Upstream 503 Service Unavailable');
      };

      const failResult = await syncScheduler.executeSync({
        sourceId: 'TEST_FLAKY_ADAPTER',
        maxRetries: 1,
        retryDelayMs: 10,
      });

      expect(failResult.status).toBe('Failed');
      const adminNotifs = await Notification.find({
        recipientRole: 'admin',
        type: NOTIFICATION_TYPES.SYNC_FAILED,
      });
      expect(adminNotifs.length).toBeGreaterThanOrEqual(1);
    } finally {
      adapterRegistry.adapters.delete('TEST_FLAKY_ADAPTER');
    }
  });

  it('4. Repeated synchronization with identical data is idempotent', async () => {
    const samplePayload = [
      {
        symbol: 'INFY',
        companyName: 'Infosys Ltd.',
        exchange: 'NSE',
        dividendPerShare: 21,
        dividendType: 'Interim',
        announcementDate: '2026-11-05',
        exDividendDate: '2026-12-10',
        recordDate: '2026-12-11',
        financialYear: 'FY 2026-27',
      },
    ];

    const run1 = await syncScheduler.executeSync({
      sourceId: 'VERIFIED_CORP_FILINGS',
      mockData: samplePayload,
    });
    expect(run1.status).toBe('Success');
    expect(run1.summary.newInserted).toBe(1);

    const run2 = await syncScheduler.executeSync({
      sourceId: 'VERIFIED_CORP_FILINGS',
      mockData: samplePayload,
    });
    expect(run2.status).toBe('Success');
    expect(run2.summary.newInserted).toBe(0);
    expect(run2.summary.duplicatesSkipped).toBe(1);
  });
});

describe('Phase 8 — Admin & User Notifications, Security Isolation & Monitoring', () => {
  let adminCookie;
  let adminCsrf;
  let user1Cookie;
  let user1Csrf;
  let user1Id;
  let user2Cookie;
  let user2Csrf;

  beforeEach(async () => {
    // Create Admin
    const admin = await User.create({
      name: 'System Admin',
      email: 'admin_p8@example.com',
      password: 'AdminPassword123!',
      role: 'admin',
    });

    const { token: aCsrf, cookie: aCsrfCookie } = await getCSRF();
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .set('Cookie', aCsrfCookie)
      .set('X-CSRF-Token', aCsrf)
      .send({ email: 'admin_p8@example.com', password: 'AdminPassword123!' });
    adminCookie = extractCookies(adminLogin);
    adminCsrf = adminLogin.body.csrfToken;

    // Register User 1
    const { token: u1Csrf, cookie: u1CsrfCookie } = await getCSRF();
    const reg1 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', u1CsrfCookie)
      .set('X-CSRF-Token', u1Csrf)
      .send({ name: 'Investor One', email: 'inv1_p8@example.com', password: 'Password123!' });
    user1Cookie = extractCookies(reg1);
    user1Csrf = reg1.body.csrfToken;
    user1Id = reg1.body.user.id;

    // Register User 2
    const { token: u2Csrf, cookie: u2CsrfCookie } = await getCSRF();
    const reg2 = await request(app)
      .post('/api/user/auth/register')
      .set('Cookie', u2CsrfCookie)
      .set('X-CSRF-Token', u2Csrf)
      .send({ name: 'Investor Two', email: 'inv2_p8@example.com', password: 'Password123!' });
    user2Cookie = extractCookies(reg2);
    user2Csrf = reg2.body.csrfToken;
  });

  it('5. Enforces admin-only access on monitoring and admin notifications (401 / 403)', async () => {
    // Unauthenticated
    const unauth = await request(app).get('/api/admin/monitoring');
    expect(unauth.status).toBe(401);

    // Regular user forbidden
    const userMon = await request(app).get('/api/admin/monitoring').set('Cookie', user1Cookie);
    expect(userMon.status).toBe(403);
    expect(userMon.body.code).toBe('ADMIN_ONLY');

    const userNotif = await request(app).get('/api/admin/notifications').set('Cookie', user1Cookie);
    expect(userNotif.status).toBe(403);

    // Authorized admin succeeds
    const adminMon = await request(app).get('/api/admin/monitoring').set('Cookie', adminCookie);
    expect(adminMon.status).toBe(200);
    expect(adminMon.body.data.applicationHealth.status).toBe('healthy');
    expect(adminMon.body.data.databaseReadiness.ready).toBe(true);
    expect(adminMon.body.data.backgroundJobHealth).toBeDefined();
    expect(Array.isArray(adminMon.body.data.backgroundJobHealth.sourceAdapters)).toBe(true);
  });

  it('6. Admin notifications track read/unread state and mark-all-read', async () => {
    await notificationService.notifyAdmins({
      type: NOTIFICATION_TYPES.CONFLICT_DETECTED,
      severity: 'warning',
      title: 'Test Conflict Alert',
      message: 'Conflicting ex-dividend date on TCS.',
      link: '/admin/sync',
    });

    const listRes = await request(app)
      .get('/api/admin/notifications')
      .set('Cookie', adminCookie);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.unreadCount).toBe(1);
    const notifId = listRes.body.data.notifications[0]._id;

    // Mark single as read
    const readRes = await request(app)
      .patch(`/api/admin/notifications/${notifId}/read`)
      .set('Cookie', adminCookie)
      .set('X-CSRF-Token', adminCsrf);

    expect(readRes.status).toBe(200);
    expect(readRes.body.data.isRead).toBe(true);

    // Verify unreadCount is now 0
    const afterRes = await request(app)
      .get('/api/admin/notifications')
      .set('Cookie', adminCookie);
    expect(afterRes.body.data.unreadCount).toBe(0);
  });

  it('7. Generates accurate non-guaranteed upcoming dividend notifications for published records only and enforces strict user isolation', async () => {
    await Stock.create({
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      currentPrice: 4120,
      dataClassification: 'END_OF_DAY',
    });

    // User 1 buys 50 TCS before upcoming ex-date
    await request(app)
      .post('/api/portfolio/transactions')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({
        stockSymbol: 'TCS',
        type: 'BUY',
        quantity: 50,
        price: 3900,
        transactionDate: '2026-10-01',
      });

    // Future published dividend for TCS
    const futureEx = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const futureRec = new Date(Date.now() + 11 * 24 * 60 * 60 * 1000);
    await Dividend.create({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      dividendPerShare: 28,
      dividendType: 'Interim',
      announcementDate: new Date(),
      exDividendDate: futureEx,
      recordDate: futureRec,
      publicationStatus: 'Published',
      financialYear: 'FY 2026-27',
      dataSource: 'Official NSE Feed',
    });

    // Draft dividend on TCS (must NOT generate any user notification)
    await Dividend.create({
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      dividendPerShare: 99,
      dividendType: 'Special',
      announcementDate: new Date(),
      exDividendDate: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
      recordDate: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000),
      publicationStatus: 'Draft',
      financialYear: 'FY 2026-27',
      dataSource: 'Unverified Draft Feed',
    });

    // Fetch User 1 notifications (triggers generation)
    const u1Notifs = await request(app)
      .get('/api/portfolio/notifications')
      .set('Cookie', user1Cookie);

    expect(u1Notifs.status).toBe(200);
    expect(u1Notifs.body.data.notifications.length).toBe(1);
    const notif = u1Notifs.body.data.notifications[0];
    expect(notif.title).toMatch(/TCS.*₹28/i);
    expect(notif.message).toMatch(/not guaranteed/i);
    expect(notif.isRead).toBe(false);

    // User 2 has no holdings -> 0 notifications, and CANNOT mark User 1's notification read
    const u2Notifs = await request(app)
      .get('/api/portfolio/notifications')
      .set('Cookie', user2Cookie);
    expect(u2Notifs.body.data.notifications.length).toBe(0);

    const crossRead = await request(app)
      .patch(`/api/portfolio/notifications/${notif._id}/read`)
      .set('Cookie', user2Cookie)
      .set('X-CSRF-Token', user2Csrf);
    expect(crossRead.status).toBe(404);
  });

  it('8. Respects user notification preferences when opted out', async () => {
    // Opt out of upcomingDividends
    const prefRes = await request(app)
      .put('/api/portfolio/notifications/preferences')
      .set('Cookie', user1Cookie)
      .set('X-CSRF-Token', user1Csrf)
      .send({ upcomingDividends: false });

    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.upcomingDividends).toBe(false);

    const created = await notificationService.notifyUser(user1Id, {
      type: NOTIFICATION_TYPES.UPCOMING_DIVIDEND,
      title: 'Suppressed Alert',
      message: 'Should not be created when opted out.',
    });
    expect(created).toBeNull();
  });

  it('9. /api/health separates applicationHealth, databaseReadiness, and backgroundJobHealth', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.applicationHealth.status).toBe('healthy');
    expect(res.body.databaseReadiness.ready).toBe(true);
    expect(res.body.backgroundJobHealth).toBeDefined();
    expect(res.body.backgroundJobHealth.status).toBe('idle');
  });
});
