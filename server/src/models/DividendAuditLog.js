import mongoose from 'mongoose';

const dividendAuditLogSchema = new mongoose.Schema(
  {
    dividendId: {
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
    action: {
      type: String,
      required: true,
      enum: ['CREATE', 'UPDATE', 'PUBLISH', 'UNPUBLISH', 'ARCHIVE', 'DELETE'],
      index: true,
    },
    performedBy: {
      type: String,
      required: true,
      trim: true,
    },
    reason: {
      type: String,
      default: '',
      trim: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const DividendAuditLog = mongoose.model('DividendAuditLog', dividendAuditLogSchema);
export default DividendAuditLog;
