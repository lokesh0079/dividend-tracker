import mongoose from 'mongoose';

const corporateActionRetryItemSchema = new mongoose.Schema(
  {
    tier: {
      type: String,
      enum: ['PRIORITY', 'UNIVERSE'],
      required: true,
      index: true,
    },
    isin: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    errorStatus: {
      type: Number,
      default: null,
    },
    errorMessage: {
      type: String,
      default: '',
    },
    retryable: {
      type: Boolean,
      default: true,
      index: true,
    },
    attemptCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    lastAttemptAt: {
      type: Date,
      default: Date.now,
    },
    nextRetryAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    retryAfterMs: {
      type: Number,
      default: null,
    },
    retryAfterRaw: {
      type: String,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Deduplicate per tier + ISIN
corporateActionRetryItemSchema.index({ tier: 1, isin: 1 }, { unique: true });
corporateActionRetryItemSchema.index({ tier: 1, resolvedAt: 1, retryable: 1, nextRetryAt: 1 });

export const CorporateActionRetryItem = mongoose.model(
  'CorporateActionRetryItem',
  corporateActionRetryItemSchema
);
export default CorporateActionRetryItem;
