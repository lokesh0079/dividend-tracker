import mongoose from 'mongoose';

const syncLockSchema = new mongoose.Schema(
  {
    lockName: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    ownerId: {
      type: String,
      required: true,
      trim: true,
    },
    acquiredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lockedUntil: {
      type: Date,
      required: true,
      index: true,
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DataSyncLog',
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

export const SyncLock = mongoose.model('SyncLock', syncLockSchema);
export default SyncLock;
