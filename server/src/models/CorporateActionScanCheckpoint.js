import mongoose from 'mongoose';

const corporateActionScanCheckpointSchema = new mongoose.Schema(
  {
    tier: {
      type: String,
      enum: ['PRIORITY', 'UNIVERSE'],
      required: true,
      unique: true,
    },
    runId: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: ['IDLE', 'IN_PROGRESS', 'COMPLETED', 'FAILED'],
      default: 'IDLE',
    },
    lastProcessedIsin: {
      type: String,
      default: null,
    },
    cursorIndex: {
      type: Number,
      default: 0,
    },
    processedCount: {
      type: Number,
      default: 0,
    },
    totalIsins: {
      type: Number,
      default: 0,
    },
    eventsCreated: {
      type: Number,
      default: 0,
    },
    eventsUpdated: {
      type: Number,
      default: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
    },
    successfullyScannedCount: {
      type: Number,
      default: 0,
    },
    unresolvedFailuresCount: {
      type: Number,
      default: 0,
    },
    pendingRetriesCount: {
      type: Number,
      default: 0,
    },
    resolvedRetriesCount: {
      type: Number,
      default: 0,
    },
    currentlyRunningRequests: {
      type: Number,
      default: 0,
    },
    completedFullTraversal: {
      type: Boolean,
      default: false,
    },
    failedIsins: [
      {
        _id: false,
        isin: String,
        error: String,
        errorStatus: { type: Number, default: null },
        attemptCount: { type: Number, default: 1 },
        retryAfterMs: { type: Number, default: null },
        nextRetryAt: { type: Date, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    lastRunStartedAt: {
      type: Date,
      default: null,
    },
    lastRunCompletedAt: {
      type: Date,
      default: null,
    },
    nextEligibleAt: {
      type: Date,
      default: null,
    },
    estimatedFullScanMinutes: {
      type: Number,
      default: 0,
    },
    lastError: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const CorporateActionScanCheckpoint = mongoose.model(
  'CorporateActionScanCheckpoint',
  corporateActionScanCheckpointSchema
);
export default CorporateActionScanCheckpoint;
