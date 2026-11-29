import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import mongoose from 'mongoose';

describe('Public Endpoints Verification with Disconnected MongoDB', () => {
  beforeAll(async () => {
    // Ensure disconnected state
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it('1. GET /api/health returns 200 with database disconnected status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database).toBe('disconnected');
    expect(res.body.databaseDetails.connected).toBe(false);
  });

  it('2. GET /api/dividends returns 503 gracefully with empty data', async () => {
    const res = await request(app).get('/api/dividends');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Database service is currently unavailable');
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBe(0);
  });

  it('3. GET /api/dividends/upcoming returns 503 gracefully', async () => {
    const res = await request(app).get('/api/dividends/upcoming');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toEqual([]);
  });

  it('4. GET /api/dividends/history returns 503 gracefully', async () => {
    const res = await request(app).get('/api/dividends/history');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toEqual([]);
  });

  it('5. GET /api/dividends/calendar returns 503 gracefully', async () => {
    const res = await request(app).get('/api/dividends/calendar?month=12&year=2026');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toEqual([]);
  });

  it('6. GET /api/dividends/:id returns 503 gracefully', async () => {
    const res = await request(app).get('/api/dividends/67431234567890abcdef1234');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeNull();
  });

  it('7. GET /api/stocks returns 503 gracefully', async () => {
    const res = await request(app).get('/api/stocks');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toEqual([]);
  });

  it('8. GET /api/stocks/:symbol returns 503 gracefully', async () => {
    const res = await request(app).get('/api/stocks/TCS');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeNull();
  });

  it('9. GET /api/market/prices returns 200 with market session and empty/cached data', async () => {
    const res = await request(app).get('/api/market/prices');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.source).toBe('Delayed Reference Cache');
    expect(res.body.marketSession).toBeDefined();
    expect(res.body.marketSession.exchanges).toContain('NSE & BSE');
  });

  it('10. GET /api/market/indices returns 200 with benchmark indices (NIFTY 50 and SENSEX)', async () => {
    const res = await request(app).get('/api/market/indices');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.marketSession).toBeDefined();
    expect(res.body.data.nifty50).toBeDefined();
    expect(res.body.data.nifty50.name).toBe('NIFTY 50');
    expect(res.body.data.sensex).toBeDefined();
    expect(res.body.data.sensex.name).toBe('SENSEX');
  });

  it('11. GET /api/dashboard/stats returns 503 gracefully', async () => {
    const res = await request(app).get('/api/dashboard/stats');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeNull();
  });
});
