import mongoose from 'mongoose';

const dividendConflictSchema = new mongoose.Schema(
  {
    existingDividendId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Dividend',
      required: true,
      index: true,
    },
    stockSymbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    companyName: {
      type: String,
      required: true,
      trim: true,
    },
    exchange: {
      type: String,
      enum: ['NSE', 'BSE'],
      required: true,
    },
    sourceName: {
      type: String,
      required: true,
      trim: true,
    },
    sourceUrl: {
      type: String,
      trim: true,
      default: '',
    },
    retrievedAt: {
      type: Date,
      default: Date.now,
    },
    // Snapshot of the current state of the existing dividend in DB
    existingSnapshot: {
      dividendPerShare: { type: Number, required: true },
      dividendType: { type: String, required: true },
      announcementDate: { type: Date },
      exDividendDate: { type: Date, required: true },
      recordDate: { type: Date },
      paymentDate: { type: Date },
      financialYear: { type: String, required: true },
      origin: { type: String, default: 'Manual' },
      publicationStatus: { type: String, default: 'Draft' },
      verificationStatus: { type: String, default: 'Pending_Review' },
      dataSource: { type: String },
    },
    // Snapshot of the newly ingested automated record that conflicted
    incomingSnapshot: {
      dividendPerShare: { type: Number, required: true },
      dividendType: { type: String, required: true },
      announcementDate: { type: Date },
      exDividendDate: { type: Date, required: true },
      recordDate: { type: Date },
      paymentDate: { type: Date },
      financialYear: { type: String, required: true },
      origin: { type: String, default: 'Automatic' },
      dataSource: { type: String },
      rawPayload: { type: mongoose.Schema.Types.Mixed },
    },
    // Array of fields that differ between existing and incoming
    conflictingFields: [
      {
        field: { type: String, required: true },
        existingValue: { type: mongoose.Schema.Types.Mixed },
        incomingValue: { type: mongoose.Schema.Types.Mixed },
        description: { type: String },
      },
    ],
    conflictType: {
      type: String,
      enum: [
        'AMOUNT_MISMATCH',
        'DATE_MISMATCH',
        'TYPE_MISMATCH',
        'MANUAL_RECORD_COLLISION',
        'MULTIPLE_DIFFS',
      ],
      default: 'MULTIPLE_DIFFS',
    },
    status: {
      type: String,
      enum: ['Pending', 'Resolved', 'Dismissed'],
      default: 'Pending',
      index: true,
    },
    resolvedAt: {
      type: Date,
    },
    resolvedBy: {
      type: String,
      trim: true,
    },
    resolutionAction: {
      type: String,
      enum: ['Keep_Existing', 'Apply_Incoming', 'Custom_Merge'],
    },
    resolutionNotes: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

dividendConflictSchema.index({ status: 1, stockSymbol: 1 });
dividendConflictSchema.index({ existingDividendId: 1, status: 1 });

export const DividendConflict = mongoose.model('DividendConflict', dividendConflictSchema);
export default DividendConflict;
