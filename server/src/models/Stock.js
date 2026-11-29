import mongoose from 'mongoose';

const stockSchema = new mongoose.Schema(
  {
    symbol: {
      type: String,
      required: [true, 'Stock symbol is required'],
      uppercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Company name is required'],
      trim: true,
      index: true,
    },
    normalizedName: {
      type: String,
      trim: true,
      lowercase: true,
    },
    isin: {
      type: String,
      trim: true,
      uppercase: true,
    },
    instrumentKey: {
      type: String,
      trim: true,
    },
    segment: {
      type: String,
      trim: true,
    },
    instrumentType: {
      type: String,
      trim: true,
    },
    securityType: {
      type: String,
      trim: true,
    },
    shortName: {
      type: String,
      trim: true,
    },
    exchangeToken: {
      type: String,
      trim: true,
    },
    lotSize: {
      type: Number,
      default: 1,
    },
    tickSize: {
      type: Number,
      default: 0.05,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isSuspended: {
      type: Boolean,
      default: false,
      index: true,
    },
    isUpstoxImported: {
      type: Boolean,
      default: false,
      index: true,
    },
    mappingStatus: {
      type: String,
      enum: ['MAPPED', 'UNMAPPED_AMBIGUOUS', 'LEGACY'],
      default: 'LEGACY',
    },
    instrumentSyncBatchId: {
      type: String,
      trim: true,
    },
    instrumentLastSyncedAt: {
      type: Date,
    },
    exchange: {
      type: String,
      required: [true, 'Exchange identifier is required'],
      enum: {
        values: ['NSE', 'BSE'],
        message: 'Exchange must be NSE or BSE',
      },
      index: true,
    },
    sector: {
      type: String,
      trim: true,
      default: 'General',
    },
    industry: {
      type: String,
      trim: true,
    },
    currentPrice: {
      type: Number,
      required: true,
      min: [0, 'Current price cannot be negative'],
      default: 0,
    },
    previousClose: {
      type: Number,
      min: [0, 'Previous close cannot be negative'],
      default: 0,
    },
    change: {
      type: Number,
      default: 0,
    },
    changePercent: {
      type: Number,
      default: 0,
    },
    dayHigh: {
      type: Number,
      default: 0,
    },
    dayLow: {
      type: Number,
      default: 0,
    },
    yearHigh52: {
      type: Number,
      default: 0,
    },
    yearLow52: {
      type: Number,
      default: 0,
    },
    peRatio: {
      type: Number,
    },
    dividendYield: {
      type: Number,
      min: [0, 'Dividend yield cannot be negative'],
      default: 0,
      index: true,
    },
    volume: {
      type: Number,
      default: 0,
    },
    marketCap: {
      type: String,
      default: '—',
    },
    priceDataSource: {
      type: String,
      default: 'Official Exchange Filing / Delayed',
    },
    priceLastUpdated: {
      type: Date,
      default: Date.now,
    },
    isRealtime: {
      type: Boolean,
      default: false,
    },
    dataClassification: {
      type: String,
      enum: ['REAL_TIME', 'DELAYED', 'END_OF_DAY', 'CACHED', 'DEMO', 'UNAVAILABLE'],
      default: 'END_OF_DAY',
    },
    delayMinutes: {
      type: Number,
      default: 0,
    },
    historicalPrices: [
      {
        date: { type: String, required: true },
        price: { type: Number, required: true },
      },
    ],
  },
  {
    timestamps: true,
  }
);

stockSchema.pre('save', function normalizeStockName() {
  if (this.name) {
    this.normalizedName = this.name.trim().toLowerCase();
  }
});

// Search and uniqueness indexes (dual-listed NSE/BSE stocks share symbol/isin, differ by exchange/instrumentKey)
stockSchema.index({ exchange: 1, symbol: 1 }, { unique: true });
stockSchema.index({ instrumentKey: 1 }, { unique: true, sparse: true });
stockSchema.index({ isin: 1 }, { sparse: true });
stockSchema.index({ normalizedName: 1 });
stockSchema.index({ exchange: 1, dividendYield: -1 });

export const Stock = mongoose.model('Stock', stockSchema);
export default Stock;
