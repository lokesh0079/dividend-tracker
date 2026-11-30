import mongoose from 'mongoose';

const mutualFundSchema = new mongoose.Schema(
  {
    schemeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    isin: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      index: true,
    },
    isinReinvestment: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    amcName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    schemeName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    schemeCategory: {
      type: String,
      trim: true,
      default: '',
    },
    planType: {
      type: String,
      enum: ['Direct', 'Regular', 'Other'],
      default: 'Other',
      index: true,
    },
    optionType: {
      type: String,
      enum: ['Growth', 'IDCW', 'Bonus', 'Other'],
      default: 'Other',
      index: true,
    },
    nav: {
      type: Number,
      default: null,
      min: 0,
    },
    navDate: {
      type: Date,
      default: null,
    },
    source: {
      type: String,
      enum: ['AMFI_INDIA'],
      default: 'AMFI_INDIA',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

mutualFundSchema.index({ amcName: 1, schemeName: 1 });
mutualFundSchema.index({ isActive: 1, planType: 1, optionType: 1 });

export const MutualFund = mongoose.model('MutualFund', mutualFundSchema);
export default MutualFund;
