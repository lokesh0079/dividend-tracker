import mongoose from 'mongoose';

const holdingSchema = new mongoose.Schema(
  {
    stockSymbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    companyName: {
      type: String,
      trim: true,
    },
    exchange: {
      type: String,
      enum: ['NSE', 'BSE'],
      default: 'NSE',
    },
    shares: {
      type: Number,
      required: true,
      min: [1, 'Shares must be at least 1'],
    },
    purchasePrice: {
      type: Number,
      required: true,
      min: [0, 'Purchase price cannot be negative'],
    },
    purchaseDate: {
      type: Date,
      default: Date.now,
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: true, timestamps: true }
);

const transactionSchema = new mongoose.Schema(
  {
    stockSymbol: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    companyName: {
      type: String,
      trim: true,
    },
    exchange: {
      type: String,
      enum: ['NSE', 'BSE'],
      default: 'NSE',
    },
    type: {
      type: String,
      required: true,
      enum: ['BUY', 'SELL'],
      uppercase: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Transaction quantity must be at least 1'],
    },
    price: {
      type: Number,
      required: true,
      min: [0, 'Transaction price cannot be negative'],
    },
    transactionDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    linkedHoldingId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { _id: true, timestamps: true }
);

const portfolioSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Portfolio name is required'],
      trim: true,
      default: 'Primary Dividend Portfolio',
    },
    holdings: [holdingSchema],
    transactions: [transactionSchema],
    totalInvestment: {
      type: Number,
      default: 0,
    },
    estimatedAnnualIncome: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

export const Portfolio = mongoose.model('Portfolio', portfolioSchema);
export default Portfolio;
