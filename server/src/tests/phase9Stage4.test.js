import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import User from '../models/User.js';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import Dividend from '../models/Dividend.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import CorporateActionScanCheckpoint from '../models/CorporateActionScanCheckpoint.js';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    User.init(),
    Stock.init(),
    Portfolio.init(),
    Dividend.init(),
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
    User.deleteMany({}),
    Stock.deleteMany({}),
    Portfolio.deleteMany({}),
    Dividend.deleteMany({}),
    PersonalDividendEvent.deleteMany({}),
    CorporateActionScanCheckpoint.deleteMany({}),
  ]);
});

async function registerAndLoginUser(email = 'stage4@example.com') {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf-token');
  const csrfToken = csrfRes.body.csrfToken;
  const regRes = await agent
    .post('/api/user/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({ name: 'Stage 4 User', email, password: 'Password123!' });
  expect(regRes.status).toBe(201);

  const postAuthCsrf = await agent.get('/api/auth/csrf-token');
  return { agent, csrfToken: postAuthCsrf.body.csrfToken, userId: regRes.body.user.id || regRes.body.user._id };
}

describe('Phase 9 Stage 4 — Private Personal Dividend Calendar API & Verification', () => {
  it('enforces authentication on all /api/personal/dividends endpoints (401)', async () => {
    const fakeId = new mongoose.Types.ObjectId();
    expect((await request(app).get('/api/personal/dividends/calendar')).status).toBe(401);
    expect((await request(app).get('/api/personal/dividends/scanner/status')).status).toBe(401);
    expect((await request(app).get(`/api/personal/dividends/${fakeId}`)).status).toBe(401);
  });

  it('serves private calendar, filters holdingsOnly, exposes raw payload & revisions, verifies with reference, and isolates public directory', async () => {
    const { agent, csrfToken, userId } = await registerAndLoginUser();

    await Stock.create({
      symbol: 'TCS',
      name: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      isin: 'INE467B01029',
      instrumentKey: 'NSE_EQ|INE467B01029',
    });

    await Portfolio.create({
      userId,
      name: 'Personal Portfolio',
      holdings: [
        {
          stockSymbol: 'TCS',
          exchange: 'NSE',
          shares: 5,
          purchasePrice: 3800,
          purchaseDate: new Date('2026-01-01'),
        },
      ],
    });

    const tcsEvent = await PersonalDividendEvent.create({
      providerEventKey: 'INE467B01029|DIVIDEND|INTERIM|2026-Q4',
      isin: 'INE467B01029',
      companyName: 'Tata Consultancy Services Ltd.',
      symbols: [{ symbol: 'TCS', exchange: 'NSE', instrumentKey: 'NSE_EQ|INE467B01029' }],
      source: 'UPSTOX_REPORTED',
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: 'UPDATED',
      dividendType: 'INTERIM',
      dividendAmount: 12,
      exDate: new Date('2026-11-20'),
      revisionNumber: 2,
      revisionHistory: [{ revisionNumber: 1, changedFields: ['dividendAmount'], previousValues: { dividendAmount: 10 } }],
      rawProviderPayload: { isin: 'INE467B01029', expiry_date: '2026-11-20', amount: 12 },
    });

    await PersonalDividendEvent.create({
      providerEventKey: 'INE009A01021|DIVIDEND|FINAL|2026-Q4',
      isin: 'INE009A01021',
      companyName: 'Infosys Limited',
      source: 'UPSTOX_REPORTED',
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: 'ACTIVE',
      dividendType: 'FINAL',
      dividendAmount: 20,
      exDate: new Date('2026-11-25'),
      rawProviderPayload: { isin: 'INE009A01021', expiry_date: '2026-11-25', amount: 20 },
    });

    // 1. Calendar lists both without rawProviderPayload
    const allCal = await agent.get('/api/personal/dividends/calendar');
    expect(allCal.status).toBe(200);
    expect(allCal.body.data).toHaveLength(2);
    expect(allCal.body.data[0].rawProviderPayload).toBeUndefined();
    expect(allCal.body.summary.total).toBe(2);
    expect(allCal.body.summary.pendingVerification).toBe(2);

    // 2. holdingsOnly=true filters to TCS only
    const holdingsCal = await agent.get('/api/personal/dividends/calendar?holdingsOnly=true');
    expect(holdingsCal.status).toBe(200);
    expect(holdingsCal.body.data).toHaveLength(1);
    expect(holdingsCal.body.data[0].isin).toBe('INE467B01029');

    // 3. Detail endpoint returns rawProviderPayload & revisionHistory
    const detail = await agent.get(`/api/personal/dividends/${tcsEvent._id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.rawProviderPayload.amount).toBe(12);
    expect(detail.body.data.revisionHistory).toHaveLength(1);

    // 4. Verify rejects missing reference
    const badVerify = await agent
      .patch(`/api/personal/dividends/${tcsEvent._id}/verify`)
      .set('X-CSRF-Token', csrfToken)
      .send({ verificationReference: '' });
    expect(badVerify.status).toBe(400);

    // 5. Verify succeeds with official exchange reference, keeping source & eventStatus separate
    const okVerify = await agent
      .patch(`/api/personal/dividends/${tcsEvent._id}/verify`)
      .set('X-CSRF-Token', csrfToken)
      .send({ verificationReference: 'https://www.nseindia.com/corporate-actions/tcs-interim-2026' });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.source).toBe('UPSTOX_REPORTED');
    expect(okVerify.body.data.verificationStatus).toBe('VERIFIED');
    expect(okVerify.body.data.eventStatus).toBe('UPDATED');
    expect(okVerify.body.data.verificationReference).toContain('nseindia.com');

    // 6. Scanner status endpoint does not expose token
    const scanStatus = await agent.get('/api/personal/dividends/scanner/status');
    expect(scanStatus.status).toBe(200);
    expect(scanStatus.body.data.tokenHealth.status).toBeDefined();

    // 7. Public directory remains 100% isolated even after personal verification
    const pubDivs = await request(app).get('/api/dividends');
    expect(pubDivs.status).toBe(200);
    expect(pubDivs.body.data).toHaveLength(0);
    const pubCal = await request(app).get('/api/dividends/calendar');
    expect(pubCal.status).toBe(200);
    expect(pubCal.body.data).toHaveLength(0);

    // 8. Cross-user isolation: User 2 cannot access or verify User 1's event (403 FORBIDDEN)
    const user2 = await registerAndLoginUser('user2-stage5@example.com');
    const user1OwnedEvent = await PersonalDividendEvent.create({
      userId,
      providerEventKey: 'INE467B01029|PRIVATE|USER1',
      isin: 'INE467B01029',
      companyName: 'TCS Private',
      source: 'UPSTOX_REPORTED',
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: 'ACTIVE',
      rawProviderPayload: { isin: 'INE467B01029' },
    });

    const user2Cal = await user2.agent.get('/api/personal/dividends/calendar');
    expect(user2Cal.status).toBe(200);
    expect(user2Cal.body.data.some((e) => String(e._id) === String(user1OwnedEvent._id))).toBe(false);

    const user2GetPrivate = await user2.agent.get(`/api/personal/dividends/${user1OwnedEvent._id}`);
    expect(user2GetPrivate.status).toBe(403);

    const user2VerifyPrivate = await user2.agent
      .patch(`/api/personal/dividends/${user1OwnedEvent._id}/verify`)
      .set('X-CSRF-Token', user2.csrfToken)
      .send({ verificationReference: 'https://www.nseindia.com/unauthorized-attempt' });
    expect(user2VerifyPrivate.status).toBe(403);

    // 8b. Scanner-discovered event (userId: null) IS inspectable/verifiable without portfolio/watchlist membership
    const user2GetScannerEvent = await user2.agent.get(`/api/personal/dividends/${tcsEvent._id}`);
    expect(user2GetScannerEvent.status).toBe(200);

    // 9. upcoming=true excludes historical and CANCELLED events while returning future ACTIVE/UPDATED events
    await PersonalDividendEvent.create([
      {
        userId,
        providerEventKey: 'INE467B01029|PAST|2025',
        isin: 'INE467B01029',
        companyName: 'TCS Past',
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'ACTIVE',
        exDate: new Date(Date.now() - 10 * 86400000),
        rawProviderPayload: {},
      },
      {
        userId,
        providerEventKey: 'INE467B01029|CANCELLED|FUTURE',
        isin: 'INE467B01029',
        companyName: 'TCS Cancelled Future',
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'CANCELLED',
        exDate: new Date(Date.now() + 10 * 86400000),
        rawProviderPayload: {},
      },
      {
        userId,
        providerEventKey: 'INE467B01029|UPCOMING|FUTURE',
        isin: 'INE467B01029',
        companyName: 'TCS Future Active',
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'ACTIVE',
        dividendAmount: 25,
        exDate: new Date(Date.now() + 15 * 86400000),
        rawProviderPayload: {},
      },
    ]);

    const upcomingCal = await agent.get('/api/personal/dividends/calendar?upcoming=true');
    expect(upcomingCal.status).toBe(200);
    const returnedKeys = upcomingCal.body.data.map((d) => d.providerEventKey);
    expect(returnedKeys).toContain('INE467B01029|UPCOMING|FUTURE');
    expect(returnedKeys).not.toContain('INE467B01029|PAST|2025');
    expect(returnedKeys).not.toContain('INE467B01029|CANCELLED|FUTURE');
  });

  it('serves /api/personal/dividends/unified combining official & personal upcoming records cleanly with privacy and no cross-event merging', async () => {
    expect((await request(app).get('/api/personal/dividends/unified')).status).toBe(401);

    const user1 = await registerAndLoginUser('uni-user1@example.com');
    const user2 = await registerAndLoginUser('uni-user2@example.com');

    await Stock.create({
      symbol: 'INFY',
      name: 'Infosys Limited',
      exchange: 'NSE',
      isin: 'INE009A01021',
      instrumentKey: 'NSE_EQ|INE009A01021',
      currentPrice: 1500,
      dataClassification: 'END_OF_DAY',
    });

    const futureDate1 = new Date(Date.now() + 10 * 86400000);
    const futureDate2 = new Date(Date.now() + 20 * 86400000);
    const pastDate = new Date(Date.now() - 12 * 86400000);
    const paidDate = new Date(Date.now() - 5 * 86400000);

    // 1. Official published future dividend for INFY (₹18 INTERIM)
    await Dividend.create({
      companyName: 'Infosys Limited',
      stockSymbol: 'INFY',
      exchange: 'NSE',
      currentPrice: 1500,
      dividendPerShare: 18,
      dividendYield: 1.2,
      declarationDate: new Date(),
      announcementDate: new Date(),
      exDividendDate: futureDate1,
      recordDate: futureDate1,
      paymentDate: new Date(Date.now() + 25 * 86400000),
      financialYear: 'FY 2026-27',
      dividendType: 'Interim',
      publicationStatus: 'Published',
      isArchived: false,
      dataSource: 'Official Exchange Filing',
    });

    // 2. Duplicate exact same Upstox event (should collapse onto official) + distinct Special dividend on SAME ISIN (must NOT merge!)
    const exIso1 = futureDate1.toISOString().slice(0, 10);
    await PersonalDividendEvent.create([
      {
        providerEventKey: `INE009A01021|INTERIM|${exIso1}|18`,
        isin: 'INE009A01021',
        companyName: 'Infosys Limited',
        symbols: [{ symbol: 'INFY', exchange: 'NSE', instrumentKey: 'NSE_EQ|INE009A01021' }],
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'ACTIVE',
        dividendType: 'INTERIM',
        dividendAmount: 18,
        exDate: futureDate1,
        rawProviderPayload: {},
      },
      {
        providerEventKey: 'INE009A01021|SPECIAL|FUTURE2',
        isin: 'INE009A01021',
        companyName: 'Infosys Limited',
        symbols: [{ symbol: 'INFY', exchange: 'NSE', instrumentKey: 'NSE_EQ|INE009A01021' }],
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'UPDATED',
        dividendType: 'SPECIAL',
        dividendAmount: 30,
        exDate: futureDate2,
        announcementDate: new Date(),
        rawProviderPayload: {},
      },
      {
        providerEventKey: 'INE009A01021|HIST|PAST1',
        isin: 'INE009A01021',
        companyName: 'Infosys Limited',
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'ACTIVE',
        dividendType: 'FINAL',
        dividendAmount: 20,
        exDate: pastDate,
        paymentDate: paidDate,
        rawProviderPayload: {},
      },
      {
        userId: user1.userId,
        providerEventKey: 'INE467B01029|PRIVATE|U1ONLY',
        isin: 'INE467B01029',
        companyName: 'TCS User1 Only',
        source: 'UPSTOX_REPORTED',
        verificationStatus: 'PENDING_VERIFICATION',
        eventStatus: 'ACTIVE',
        dividendType: 'INTERIM',
        dividendAmount: 15,
        exDate: futureDate2,
        rawProviderPayload: {},
      },
    ]);

    // User 1 Upcoming sees: Official INFY Interim + Special INFY Upstox + TCS User1 private (exact dup Interim collapsed)
    const u1Upcoming = await user1.agent.get('/api/personal/dividends/unified?tab=Upcoming');
    expect(u1Upcoming.status).toBe(200);
    expect(u1Upcoming.body.data).toHaveLength(3);
    expect(u1Upcoming.body.data.every((r) => ['UPCOMING', 'EX_DATE_TODAY'].includes(r.datePhase))).toBe(true);
    expect(u1Upcoming.body.data.map((r) => r.sourceLabel)).toEqual(
      expect.arrayContaining(['OFFICIAL / VERIFIED', 'UPSTOX REPORTED / PENDING VERIFICATION'])
    );
    expect(u1Upcoming.body.summary.personal.future).toBe(3);
    expect(u1Upcoming.body.summary.personal.historical).toBe(1);

    // User 1 Historical shows only past ex-date; Paid shows paid event
    const u1Hist = await user1.agent.get('/api/personal/dividends/unified?tab=Historical');
    expect(u1Hist.status).toBe(200);
    expect(u1Hist.body.data).toHaveLength(1);
    const u1Paid = await user1.agent.get('/api/personal/dividends/unified?tab=Paid');
    expect(u1Paid.status).toBe(200);
    expect(u1Paid.body.data).toHaveLength(1);

    // User 2 MUST NOT see User 1's user-owned private event
    const u2Upcoming = await user2.agent.get('/api/personal/dividends/unified?tab=Upcoming');
    expect(u2Upcoming.status).toBe(200);
    expect(u2Upcoming.body.data.some((r) => r.providerEventKey === 'INE467B01029|PRIVATE|U1ONLY')).toBe(false);
    expect(u2Upcoming.body.summary.personal.future).toBe(2);
  });
});
