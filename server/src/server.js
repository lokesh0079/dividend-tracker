import 'dotenv/config';
import app from './app.js';
import { connectDB, disconnectDB, onDatabaseConnected, isDatabaseConnected } from './config/db.js';
import syncScheduler from './services/syncScheduler.js';
import upstoxWsFeedService from './services/upstoxWsFeedService.js';
import priceStreamBroker from './services/priceStreamBroker.js';
import marketDataService from './services/marketDataService.js';
import { syncPriorityWsSubscriptions } from './controllers/watchlistController.js';

const PORT = process.env.PORT || 5000;
const DEV_JWT_FALLBACK = 'super_secret_jwt_key_change_in_production_dividend_tracker';

let backgroundServicesInitialized = false;

async function initializeBackgroundServices() {
  if (backgroundServicesInitialized || !isDatabaseConnected()) return;
  backgroundServicesInitialized = true;
  try {
    await syncPriorityWsSubscriptions();
    await syncScheduler.recoverFromInterruption();
    syncScheduler.startScheduler();
    upstoxWsFeedService.onTick((tick) => marketDataService.ingestLiveTick(tick));
    await upstoxWsFeedService.start();
  } catch (err) {
    backgroundServicesInitialized = false;
    console.error(`[Server] Background service initialization error: ${err.message}`);
  }
}

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const jwtSecret = (process.env.JWT_SECRET || '').trim();
    if (!jwtSecret || jwtSecret === DEV_JWT_FALLBACK || jwtSecret.length < 32) {
      throw new Error('Fatal security configuration error: strong JWT_SECRET (>= 32 chars) is required in production.');
    }
    if (!process.env.CLIENT_URL) {
      throw new Error('Fatal security configuration error: CLIENT_URL is required in production.');
    }
  }

  const server = app.listen(PORT, () => {
    console.log(`[Server] Dividend Tracker API listening on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
    console.log(`[Server] Healthcheck: http://localhost:${PORT}/api/health`);
  });

  // Register post-connect initializer so delayed reconnects also start background services safely
  onDatabaseConnected(() => initializeBackgroundServices());

  // Attempt DB connection in background without blocking HTTP server startup
  connectDB().then((conn) => {
    if (conn) {
      return initializeBackgroundServices();
    }
    return null;
  });

  // Graceful shutdown handling
  const shutdown = async () => {
    console.log('[Server] Gracefully shutting down...');
    syncScheduler.stopScheduler();
    upstoxWsFeedService.stop();
    priceStreamBroker.closeAll();
    await disconnectDB().catch(() => {});
    server.close(() => {
      console.log('[Server] HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
