import mongoose from 'mongoose';

/**
 * Mask MongoDB connection string for safe logging
 */
function maskMongoUri(uri) {
  if (!uri) return '';
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:****@');
}

const MAX_RECONNECT_ATTEMPTS = Number(process.env.MONGODB_MAX_RECONNECT_ATTEMPTS || 8);
const BASE_RECONNECT_DELAY_MS = Number(process.env.MONGODB_RECONNECT_BASE_MS || 2000);
const MAX_RECONNECT_DELAY_MS = 32000;

let connectPromise = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let isIntentionalShutdown = false;
let listenersRegistered = false;
let lastSuccessfulCheckAt = null;
let lastError = null;
const onConnectedCallbacks = new Set();

export function onDatabaseConnected(cb) {
  if (typeof cb === 'function') {
    onConnectedCallbacks.add(cb);
  }
  return () => onConnectedCallbacks.delete(cb);
}

function notifyConnectedCallbacks(conn) {
  for (const cb of onConnectedCallbacks) {
    Promise.resolve(cb(conn)).catch((err) => {
      console.error('[MongoDB] Post-connect hook error:', err.message);
    });
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect() {
  if (isIntentionalShutdown || process.env.NODE_ENV === 'test') return;
  if (mongoose.connection.readyState === 1 || connectPromise || reconnectTimer) return;
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.error(`[MongoDB] Reached max bounded reconnect attempts (${MAX_RECONNECT_ATTEMPTS}). Waiting for manual recovery or process restart.`);
    return;
  }

  const exp = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * Math.pow(2, reconnectAttempts));
  const jitter = Math.floor(Math.random() * 500);
  const delayMs = exp + jitter;
  reconnectAttempts += 1;

  console.warn(`[MongoDB] Scheduling reconnect attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} in ${delayMs}ms...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectDB().catch(() => {});
  }, delayMs);
  if (typeof reconnectTimer.unref === 'function') reconnectTimer.unref();
}

function registerListenersOnce() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    reconnectAttempts = 0;
    lastSuccessfulCheckAt = new Date().toISOString();
    lastError = null;
    clearReconnectTimer();
    console.log(`[MongoDB] Connected to database: ${mongoose.connection.name}`);
  });

  mongoose.connection.on('reconnected', () => {
    reconnectAttempts = 0;
    lastSuccessfulCheckAt = new Date().toISOString();
    lastError = null;
    clearReconnectTimer();
    console.log('[MongoDB] Reconnected successfully.');
    notifyConnectedCallbacks(mongoose.connection);
  });

  mongoose.connection.on('error', (err) => {
    lastError = err.message;
    console.error(`[MongoDB] Runtime error: ${err.message}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Disconnected from database.');
    scheduleReconnect();
  });
}

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    lastSuccessfulCheckAt = lastSuccessfulCheckAt || new Date().toISOString();
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  isIntentionalShutdown = false;
  clearReconnectTimer();
  registerListenersOnce();

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
  const maskedUri = maskMongoUri(uri);

  const poolOptions = {
    maxPoolSize: Number(process.env.MONGODB_MAX_POOL_SIZE || 10),
    minPoolSize: Number(process.env.MONGODB_MIN_POOL_SIZE || 1),
    serverSelectionTimeoutMS: Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || 15000),
    connectTimeoutMS: Number(process.env.MONGODB_CONNECT_TIMEOUT_MS || 15000),
    socketTimeoutMS: Number(process.env.MONGODB_SOCKET_TIMEOUT_MS || 45000),
    heartbeatFrequencyMS: 10000,
    autoIndex: true,
  };

  connectPromise = mongoose
    .connect(uri, poolOptions)
    .then((conn) => {
      reconnectAttempts = 0;
      lastSuccessfulCheckAt = new Date().toISOString();
      lastError = null;
      console.log(`[MongoDB] Initial connection established: ${conn.connection.host}/${conn.connection.name}`);
      notifyConnectedCallbacks(conn);
      return conn;
    })
    .catch((error) => {
      lastError = error.message;
      console.warn(
        `[MongoDB] Warning: Could not connect to MongoDB at ${maskedUri}. Operating in detached state: ${error.message}`
      );
      scheduleReconnect();
      return null;
    })
    .finally(() => {
      connectPromise = null;
    });

  return connectPromise;
}

/**
 * Lightweight active database readiness probe using admin().ping()
 */
export async function pingDatabase(timeoutMs = 3000) {
  const status = getDatabaseStatus();
  if (!isDatabaseConnected() || !mongoose.connection.db) {
    return {
      ok: false,
      latencyMs: null,
      ...status,
    };
  }

  const startedAt = Date.now();
  try {
    await mongoose.connection.db.admin().ping({ maxTimeMS: timeoutMs });
    lastSuccessfulCheckAt = new Date().toISOString();
    lastError = null;
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      ...getDatabaseStatus(),
    };
  } catch (error) {
    lastError = error.message;
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      ...getDatabaseStatus(),
    };
  }
}

/**
 * Check if MongoDB is currently in ready state (1 = connected)
 */
export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

/**
 * Get detailed connection status for health checks
 */
export function getDatabaseStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    state: states[mongoose.connection.readyState] || 'unknown',
    readyState: mongoose.connection.readyState,
    host: mongoose.connection.host || null,
    name: mongoose.connection.name || null,
    lastSuccessfulCheckAt,
    lastError,
    reconnectAttempts,
  };
}

export async function disconnectDB() {
  isIntentionalShutdown = true;
  clearReconnectTimer();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('[MongoDB] Disconnected gracefully.');
  }
}
