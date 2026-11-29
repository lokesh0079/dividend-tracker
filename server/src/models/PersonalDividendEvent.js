import mongoose from 'mongoose';

const revisionEntrySchema = new mongoose.Schema(
  {
    revisionNumber: { type: Number, required: true },
    changedAt: { type: Date, default: Date.now },
    changedFields: [{ type: String }],
    previousValues: { type: mongoose.Schema.Types.Mixed },
    previousRawPayload: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: false }
);

const personalDividendEventSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    providerEventKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    isin: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    companyName: {
      type: String,
      trim: true,
      default: '',
    },
    symbols: [
      {
        _id: false,
        symbol: { type: String, uppercase: true, trim: true },
        exchange: { type: String, enum: ['NSE', 'BSE'] },
        instrumentKey: { type: String, trim: true },
      },
    ],

    // Provenance, Verification, and Event Lifecycle are strictly separate
    source: {
      type: String,
      enum: ['UPSTOX_REPORTED', 'BSE_OFFICIAL', 'NSE_OFFICIAL'],
      default: 'UPSTOX_REPORTED',
      required: true,
    },
    sourceReference: {
      type: String,
      trim: true,
      default: '',
    },
    sourceUrl: {
      type: String,
      trim: true,
      default: '',
    },
    verificationStatus: {
      type: String,
      enum: ['PENDING_VERIFICATION', 'VERIFIED'],
      default: 'PENDING_VERIFICATION',
      required: true,
      index: true,
    },
    eventStatus: {
      type: String,
      enum: ['ACTIVE', 'UPDATED', 'CANCELLED'],
      default: 'ACTIVE',
      required: true,
      index: true,
    },

    // Explicit manual/official confirmation fields
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verificationReference: {
      type: String,
      trim: true,
      default: '',
    },

    // Normalized parsed data (null when missing/unparseable; never fabricated)
    dividendType: {
      type: String,
      enum: ['INTERIM', 'FINAL', 'SPECIAL', 'UNKNOWN'],
      default: 'UNKNOWN',
    },
    dividendAmount: {
      type: Number,
      default: null,
    },
    exDate: {
      type: Date,
      default: null,
      index: true,
    },
    recordDate: {
      type: Date,
      default: null,
    },
    announcementDate: {
      type: Date,
      default: null,
    },
    paymentDate: {
      type: Date,
      default: null,
    },
    purpose: {
      type: String,
      trim: true,
      default: '',
    },
    parseWarnings: [{ type: String }],

    // Raw response & revision audit trail
    rawProviderPayload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    revisionNumber: {
      type: Number,
      default: 1,
    },
    revisionHistory: [revisionEntrySchema],
    firstSeenAt: {
      type: Date,
      default: Date.now,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

personalDividendEventSchema.index({ isin: 1, exDate: -1 });
personalDividendEventSchema.index({ eventStatus: 1, exDate: 1 });

export const PersonalDividendEvent = mongoose.model(
  'PersonalDividendEvent',
  personalDividendEventSchema
);
export default PersonalDividendEvent;
