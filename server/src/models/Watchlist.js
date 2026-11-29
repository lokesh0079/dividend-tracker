import mongoose from 'mongoose';

const watchlistSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    stockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Stock',
      required: true,
    },
    symbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    exchange: {
      type: String,
      enum: ['NSE', 'BSE'],
      required: true,
    },
    isin: {
      type: String,
      uppercase: true,
      trim: true,
    },
    instrumentKey: {
      type: String,
      required: true,
      trim: true,
    },
    companyName: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

// Prevent duplicate entries for the same user and instrument
watchlistSchema.index({ userId: 1, instrumentKey: 1 }, { unique: true });

export const Watchlist = mongoose.model('Watchlist', watchlistSchema);
export default Watchlist;
