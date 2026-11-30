import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../app.js';
import { connectDB, disconnectDB, pingDatabase, getDatabaseStatus } from '../config/db.js';
import Stock from '../models/Stock.js';

describe('MongoDB Connection Resilience, Disconnect/Reconnect & Health Readiness', () => {
  let mongoServer;
  let originalUri;

  beforeAll(async () => {
    originalUri = process.env.MONGODB_URI;
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongoServer.getUri();
  });

  afterAll(async () => {
    await disconnectDB();
    process.env.MONGODB_URI = originalUri;
    await mongoServer.stop();
  });

  it('reports degraded / 503 when disconnected, shares a single connectDB promise, and recovers to 200 on reconnect', async () => {
    // 1. Disconnected state before connect
    await disconnectDB();
    const healthOffline = await request(app).get('/api/health');
    expect(healthOffline.status).toBe(200);
    expect(healthOffline.body.status).toBe('healthy');
    expect(healthOffline.body.overallStatus).toBe('degraded');
    expect(healthOffline.body.databaseDetails.connected).toBe(false);
    expect(healthOffline.body.databaseReadiness.ready).toBe(false);

    const dbHealthOffline = await request(app).get('/api/health/db');
    expect(dbHealthOffline.status).toBe(503);
    expect(dbHealthOffline.body.ready).toBe(false);

    const stocksOffline = await request(app).get('/api/stocks');
    expect(stocksOffline.status).toBe(503);

    // 2. Simultaneous connectDB calls share one connection promise
    const [c1, c2] = await Promise.all([connectDB(), connectDB()]);
    expect(c1).toBeTruthy();
    expect(c2).toBe(c1);
    await Stock.init();

    // 3. Health & DB readiness recover cleanly
    const healthOnline = await request(app).get('/api/health');
    expect(healthOnline.status).toBe(200);
    expect(healthOnline.body.overallStatus).toBe('healthy');
    expect(healthOnline.body.databaseDetails.connected).toBe(true);
    expect(healthOnline.body.databaseReadiness.ready).toBe(true);
    expect(healthOnline.body.databaseReadiness.lastSuccessfulCheckAt).toBeTruthy();

    const dbHealthOnline = await request(app).get('/api/health/db');
    expect(dbHealthOnline.status).toBe(200);
    expect(dbHealthOnline.body.ready).toBe(true);
    expect(typeof dbHealthOnline.body.latencyMs).toBe('number');

    // 4. API request recovers after reconnection
    const stocksOnline = await request(app).get('/api/stocks');
    expect(stocksOnline.status).toBe(200);

    // 5. Simulated disconnect -> reconnect cycle
    await disconnectDB();
    expect(getDatabaseStatus().state).toBe('disconnected');
    const pingOffline = await pingDatabase(1000);
    expect(pingOffline.ok).toBe(false);

    await connectDB();
    const pingOnline = await pingDatabase(1000);
    expect(pingOnline.ok).toBe(true);
  });
});
