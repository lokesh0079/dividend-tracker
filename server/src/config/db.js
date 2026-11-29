import mongoose from 'mongoose';

/**
 * Mask MongoDB connection string for safe logging
 */
function maskMongoUri(uri) {
  if (!uri) return '';
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:****@');
}

let isConnecting = false;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (isConnecting) {
    return null;
  }

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
  const maskedUri = maskMongoUri(uri);

  try {
    isConnecting = true;
    
    // Set up connection event listeners once
    if (mongoose.connection.listeners('error').length === 0) {
      mongoose.connection.on('connected', () => {
        console.log(`[MongoDB] Connected to database: ${mongoose.connection.name}`);
      });

      mongoose.connection.on('error', (err) => {
        console.error(`[MongoDB] Runtime error: ${err.message}`);
      });

      mongoose.connection.on('disconnected', () => {
        console.warn('[MongoDB] Disconnected from database.');
      });

      mongoose.connection.on('reconnected', () => {
        console.log('[MongoDB] Reconnected successfully.');
      });
    }

    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 3000,
      autoIndex: true,
    });

    isConnecting = false;
    console.log(`[MongoDB] Initial connection established: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (error) {
    isConnecting = false;
    console.warn(`[MongoDB] Warning: Could not connect to MongoDB at ${maskedUri}. Operating in detached state until configured: ${error.message}`);
    return null;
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
  };
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('[MongoDB] Disconnected gracefully.');
  }
}
