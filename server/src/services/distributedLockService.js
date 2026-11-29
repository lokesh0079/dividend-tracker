/**
 * Distributed Lock / Lease Service backed by MongoDB.
 * Coordinates mutually exclusive background jobs across multiple Node.js processes.
 */
import crypto from 'crypto';
import os from 'os';
import SyncLock from '../models/SyncLock.js';
import { isDatabaseConnected } from '../config/db.js';

export function generateOwnerId(prefix = 'worker') {
  return `${prefix}-${os.hostname()}-${process.pid}-${crypto.randomUUID()}`;
}

export const distributedLockService = {
  /**
   * Atomically acquire a distributed lease for `lockName`.
   * Succeeds if the lock does not exist, its lease has expired (abandoned job recovery),
   * or it is already owned by `ownerId`.
   */
  async acquireLock(lockName, ownerId, leaseDurationMs = 5 * 60 * 1000, metadata = {}) {
    if (!isDatabaseConnected()) {
      return { acquired: false, reason: 'DB_OFFLINE', lock: null };
    }

    const now = new Date();
    const lockedUntil = new Date(now.getTime() + leaseDurationMs);

    try {
      const lock = await SyncLock.findOneAndUpdate(
        {
          lockName,
          $or: [{ lockedUntil: { $lte: now } }, { ownerId }],
        },
        {
          $set: {
            ownerId,
            acquiredAt: now,
            lockedUntil,
            metadata,
          },
          $setOnInsert: {
            lockName,
          },
        },
        {
          upsert: true,
          returnDocument: 'after',
        }
      );

      return { acquired: true, reason: 'ACQUIRED', lock };
    } catch (err) {
      // E11000 duplicate key means another instance holds a valid, unexpired lease
      if (err.code === 11000) {
        const current = await SyncLock.findOne({ lockName }).lean();
        return { acquired: false, reason: 'LOCK_HELD', lock: current };
      }
      throw err;
    }
  },

  /**
   * Attach active DataSyncLog jobId to the held lock for monitoring visibility.
   */
  async attachJobId(lockName, ownerId, jobId) {
    if (!isDatabaseConnected()) return null;
    return SyncLock.findOneAndUpdate(
      { lockName, ownerId },
      { $set: { jobId } },
      { returnDocument: 'after' }
    );
  },

  /**
   * Extend lease expiration (heartbeat) while a long-running job is still active.
   */
  async renewLock(lockName, ownerId, leaseDurationMs = 5 * 60 * 1000) {
    if (!isDatabaseConnected()) return { renewed: false };
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + leaseDurationMs);

    const updated = await SyncLock.findOneAndUpdate(
      { lockName, ownerId, lockedUntil: { $gt: now } },
      { $set: { lockedUntil } },
      { returnDocument: 'after' }
    );

    return { renewed: Boolean(updated), lock: updated };
  },

  /**
   * Safely release a lock ONLY if `ownerId` still owns it.
   * Prevents a stalled process whose lease expired from deleting another instance's lock.
   */
  async releaseLock(lockName, ownerId) {
    if (!isDatabaseConnected()) return { released: false };
    const res = await SyncLock.deleteOne({ lockName, ownerId });
    return { released: res.deletedCount > 0 };
  },

  /**
   * Inspect current lock state for operational monitoring.
   */
  async getLockStatus(lockName) {
    if (!isDatabaseConnected()) return { locked: false, lock: null };
    const lock = await SyncLock.findOne({ lockName }).lean();
    if (!lock) return { locked: false, lock: null };

    const isExpired = new Date(lock.lockedUntil).getTime() <= Date.now();
    return {
      locked: !isExpired,
      isExpired,
      lock,
    };
  },
};

export default distributedLockService;
