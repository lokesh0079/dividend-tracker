import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import { getDatabaseStatus, pingDatabase } from './config/db.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { verifyCSRF, getTrustedOrigins } from './middleware/csrfMiddleware.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';

import dividendRoutes from './routes/dividendRoutes.js';
import stockRoutes from './routes/stockRoutes.js';
import marketRoutes from './routes/marketRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import userAuthRoutes from './routes/userAuthRoutes.js';
import portfolioRoutes from './routes/portfolioRoutes.js';
import watchlistRoutes from './routes/watchlistRoutes.js';
import personalDividendRoutes from './routes/personalDividendRoutes.js';
import streamRoutes from './routes/streamRoutes.js';
import syncScheduler from './services/syncScheduler.js';

dotenv.config();

const app = express();
const trustProxyHops = Number(process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? 1 : 0));
if (trustProxyHops > 0) {
  app.set('trust proxy', trustProxyHops);
}

// Security and utility middlewares
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", ...getTrustedOrigins()],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(cors({
  origin(requestOrigin, callback) {
    if (!requestOrigin) return callback(null, true);
    const trusted = getTrustedOrigins();
    if (trusted.includes(requestOrigin)) {
      return callback(null, true);
    }
    // Omit CORS allow headers for untrusted origins so browsers block cross-origin reads
    // while downstream CSRF/origin middleware still return structured 403 JSON codes.
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-XSRF-Token'],
}));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Global rate limiting for API
app.use('/api', apiLimiter);

// CSRF protection for state-changing API operations
app.use('/api', verifyCSRF);

// Health check endpoint (separates application health, database readiness, and background job health)
app.get('/api/health', (req, res) => {
  const dbStatus = getDatabaseStatus();
  const dbConnected = dbStatus.state === 'connected';
  const schedulerState = syncScheduler.getSchedulerState();
  res.status(200).json({
    success: true,
    status: 'healthy',
    overallStatus: dbConnected ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    service: 'Dividend Tracker API',
    version: '1.0.0',
    marketFocus: 'NSE & BSE (Indian Stock Market)',
    database: dbStatus.state,
    databaseDetails: {
      connected: dbConnected,
      database: dbStatus.name,
      lastSuccessfulCheckAt: dbStatus.lastSuccessfulCheckAt,
      lastError: dbStatus.lastError,
    },
    applicationHealth: {
      status: 'healthy',
      uptimeSeconds: Math.floor(process.uptime()),
    },
    databaseReadiness: {
      ready: dbConnected,
      state: dbStatus.state,
      database: dbStatus.name,
      lastSuccessfulCheckAt: dbStatus.lastSuccessfulCheckAt,
      lastError: dbStatus.lastError,
    },
    backgroundJobHealth: {
      status: schedulerState.isSyncing ? 'running' : 'idle',
      schedulerEnabled: schedulerState.schedulerEnabled,
      activeJobId: schedulerState.activeJobId,
      upstoxCaScannerActive: schedulerState.upstoxCaScannerActive,
    },
  });
});

// Lightweight database readiness probe (returns 200 only when MongoDB responds to ping, 503 otherwise)
app.get('/api/health/db', async (req, res) => {
  const probe = await pingDatabase(3000);
  const statusCode = probe.ok ? 200 : 503;
  res.status(statusCode).json({
    success: probe.ok,
    ready: probe.ok,
    state: probe.state,
    database: probe.name,
    latencyMs: probe.latencyMs,
    lastSuccessfulCheckAt: probe.lastSuccessfulCheckAt,
    lastError: probe.lastError,
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

// Mount REST APIs
app.use('/api/auth', authRoutes);
app.use('/api/user/auth', userAuthRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/portfolio', portfolioRoutes);
app.use('/api/watchlist', watchlistRoutes);
app.use('/api/personal/dividends', personalDividendRoutes);
app.use('/api/dividends', dividendRoutes);
app.use('/api/stocks', stockRoutes);
app.use('/api/market', marketRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/stream', streamRoutes);

// Error handling middleware
app.use(notFound);
app.use(errorHandler);

export default app;
