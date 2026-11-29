import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import Stock from '../models/Stock.js';
import User from '../models/User.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import SyncLock from '../models/SyncLock.js';
import { OfficialExchangeActionsService } from '../services/officialExchangeActionsService.js';

describe('OfficialExchangeActionsService — BSE & NSE Upcoming Dividend Ingestion', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      Stock.init(),
      User.init(),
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
      User.deleteMany({}),
      PersonalDividendEvent.deleteMany({}),
      SyncLock.deleteMany({}),
    ]);
  });

  it('ingests genuine BSE & NSE upcoming dividends with UTC-midnight dates, preserves missing nulls, keeps PENDING_VERIFICATION, and exposes them in /unified?tab=Upcoming', async () => {
    await Stock.create([
      {
        symbol: 'PATANJALI',
        name: 'Patanjali Foods Limited',
        exchange: 'BSE',
        isin: 'INE619A01035',
        instrumentKey: 'BSE_EQ|INE619A01035',
        isActive: true,
      },
      {
        symbol: 'PATANJALI',
        name: 'PATANJALI FOODS LIMITED',
        exchange: 'NSE',
        isin: 'INE619A01035',
        instrumentKey: 'NSE_EQ|INE619A01035',
        isActive: true,
      },
      {
        symbol: 'INFY',
        name: 'Infosys Limited',
        exchange: 'NSE',
        isin: 'INE009A01021',
        instrumentKey: 'NSE_EQ|INE009A01021',
        isActive: true,
      },
    ]);

    const mockHttp = {
      get: async (url) => {
        if (url.includes('bseindia.com')) {
          return {
            status: 200,
            data: [
              {
                scrip_code: 500368,
                short_name: 'PATANJALI',
                Ex_date: '11 Dec 2026',
                Purpose: 'Interim Dividend - Rs. - 1.2500',
                RD_Date: '11 Dec 2026',
                BCRD_FROM: '',
                payment_date: '',
                long_name: 'Patanjali Foods Ltd',
              },
            ],
          };
        }
        return {
          status: 200,
          data: [
            {
              symbol: 'INFY',
              isin: 'INE009A01021',
              comp: 'Infosys Limited',
              exDate: '20-Dec-2026',
              recDate: '20-Dec-2026',
              caBroadcastDate: '10-Dec-2026',
              subject: 'Special Dividend - Rs 10 Per Share',
            },
          ],
        };
      },
    };

    const service = new OfficialExchangeActionsService({ httpClient: mockHttp });
    const result = await service.syncUpcomingDividends();

    expect(result.bseFetched).toBe(1);
    expect(result.nseFetched).toBe(1);
    expect(result.created).toBe(2);
    expect(result.errors).toHaveLength(0);

    const bseEvent = await PersonalDividendEvent.findOne({ isin: 'INE619A01035' }).lean();
    expect(bseEvent.source).toBe('BSE_OFFICIAL');
    expect(bseEvent.sourceReference).toContain('Scrip 500368');
    expect(bseEvent.sourceUrl).toContain('bseindia.com');
    expect(bseEvent.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(bseEvent.dividendAmount).toBe(1.25);
    expect(bseEvent.dividendType).toBe('INTERIM');
    expect(new Date(bseEvent.exDate).toISOString()).toBe('2026-12-11T00:00:00.000Z');
    expect(new Date(bseEvent.recordDate).toISOString()).toBe('2026-12-11T00:00:00.000Z');
    expect(bseEvent.paymentDate).toBeNull(); // Never fabricated!
    expect(bseEvent.announcementDate).toBeNull();

    const nseEvent = await PersonalDividendEvent.findOne({ isin: 'INE009A01021' }).lean();
    expect(nseEvent.source).toBe('NSE_OFFICIAL');
    expect(nseEvent.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(nseEvent.dividendAmount).toBe(10);
    expect(new Date(nseEvent.exDate).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(new Date(nseEvent.announcementDate).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(nseEvent.paymentDate).toBeNull();

    // Re-running is idempotent (unchanged, no duplicates)
    const result2 = await service.syncUpcomingDividends();
    expect(result2.created).toBe(0);
    expect(result2.unchanged).toBe(2);
    expect(await PersonalDividendEvent.countDocuments({})).toBe(2);

    // Verify visibility in /api/personal/dividends/unified?tab=Upcoming
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/auth/csrf-token');
    await agent
      .post('/api/user/auth/register')
      .set('X-CSRF-Token', csrfRes.body.csrfToken)
      .send({
        name: 'Official Feed User',
        email: 'official_feed@example.com',
        password: 'Password123!',
      });

    const unified = await agent.get('/api/personal/dividends/unified?tab=Upcoming');
    expect(unified.status).toBe(200);
    expect(unified.body.pagination.total).toBe(2);
    expect(unified.body.data.map((d) => d.isin).sort()).toEqual(['INE009A01021', 'INE619A01035']);
    expect(unified.body.data.every((d) => d.datePhase === 'UPCOMING')).toBe(true);
  });
});
