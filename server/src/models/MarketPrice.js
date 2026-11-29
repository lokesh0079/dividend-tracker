import mongoose from 'mongoose';

const marketPriceSchema = new mongoose.Schema(
  {
    stockSymbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    exchange: {
      type: String,
      required: true,
      enum: ['NSE', 'BSE'],
      index: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    change: {
      type: Number,
      default: 0,
    },
    changePercent: {
      type: Number,
      default: 0,
    },
    open: {
      type: Number,
    },
    high: {
      type: Number,
    },
    low: {
      type: Number,
    },
    volume: {
      type: Number,
      default: 0,
    },
    asOfTimestamp: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    source: {
      type: String,
      required: true,
      default: 'Official Exchange Reference',
    },
    isRealtime: {
      type: Boolean,
      default: false,
    },
    dataClassification: {
      type: String,
      enum: ['REAL_TIME', 'DELAYED', 'END_OF_DAY', 'CACHED', 'DEMO', 'UNAVAILABLE'],
      default: 'END_OF_DAY',
      index: true,
    },
    delayMinutes: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

marketPriceSchema.index({ stockSymbol: 1, exchange: 1, asOfTimestamp: -1 });

export const MarketPrice = mongoose.model('MarketPrice', marketPriceSchema);
export default MarketPrice;
