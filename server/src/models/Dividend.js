import mongoose from 'mongoose';

const dividendSchema = new mongoose.Schema(
  {
    stockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Stock',
    },
    companyName: {
      type: String,
      required: [true, 'Company name is required'],
      trim: true,
      index: true,
    },
    stockSymbol: {
      type: String,
      required: [true, 'Stock symbol is required'],
      uppercase: true,
      trim: true,
      index: true,
    },
    exchange: {
      type: String,
      required: [true, 'Exchange is required'],
      enum: {
        values: ['NSE', 'BSE'],
        message: 'Exchange must be NSE or BSE',
      },
      index: true,
    },
    currentPrice: {
      type: Number,
      min: [0, 'Stock price cannot be negative'],
      default: 0,
    },
    dividendPerShare: {
      type: Number,
      required: [true, 'Dividend per share is required'],
      min: [0.01, 'Dividend per share must be greater than zero'],
    },
    dividendYield: {
      type: Number,
      min: [0, 'Dividend yield cannot be negative'],
      default: 0,
    },
    dividendType: {
      type: String,
      required: [true, 'Dividend type is required'],
      enum: {
        values: ['Interim', 'Final', 'Special'],
        message: 'Dividend type must be Interim, Final, or Special',
      },
      index: true,
    },
    announcementDate: {
      type: Date,
      required: [true, 'Announcement date is required'],
    },
    exDividendDate: {
      type: Date,
      required: [true, 'Ex-dividend date is required'],
      index: true,
    },
    recordDate: {
      type: Date,
      required: [true, 'Record date is required'],
    },
    paymentDate: {
      type: Date,
    },
    financialYear: {
      type: String,
      required: [true, 'Financial year is required (e.g., FY 2024-25)'],
      trim: true,
      index: true,
    },
    dataSource: {
      type: String,
      required: [true, 'Data source is required'],
      trim: true,
    },
    sourceUrl: {
      type: String,
      trim: true,
      default: '',
    },
    createdBy: {
      type: String,
      default: 'System Administrator',
      trim: true,
    },
    lastModifiedBy: {
      type: String,
      default: 'System Administrator',
      trim: true,
    },
    remarks: {
      type: String,
      trim: true,
      default: '',
    },
    origin: {
      type: String,
      required: true,
      enum: {
        values: ['Manual', 'Automatic'],
        message: 'Origin must be Manual or Automatic',
      },
      default: 'Manual',
    },
    publicationStatus: {
      type: String,
      required: true,
      enum: {
        values: ['Draft', 'Published'],
        message: 'Publication status must be Draft or Published',
      },
      default: 'Draft',
      index: true,
    },
    hasConflict: {
      type: Boolean,
      default: false,
      index: true,
    },
    conflictId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DividendConflict',
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: {
        values: ['Verified', 'Pending_Review', 'Conflict'],
        message: 'Verification status must be Verified, Pending_Review, or Conflict',
      },
      default: 'Pending_Review',
      index: true,
    },
    conflictNotes: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    archivedBy: {
      type: String,
      default: null,
      trim: true,
    },
    archiveReason: {
      type: String,
      default: '',
      trim: true,
    },
    lastUpdated: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// Compound Unique Index to prevent duplicate corporate filings
dividendSchema.index(
  {
    stockSymbol: 1,
    financialYear: 1,
    dividendType: 1,
    announcementDate: 1,
  },
  { unique: true }
);

// High-performance index for public listings
dividendSchema.index({ publicationStatus: 1, exDividendDate: 1 });
dividendSchema.index({ publicationStatus: 1, exchange: 1 });
dividendSchema.index({ publicationStatus: 1, dividendYield: -1 });

export const Dividend = mongoose.model('Dividend', dividendSchema);
export default Dividend;
