import mongoose from 'mongoose';

const dataSyncLogSchema = new mongoose.Schema(
  {
    source: {
      type: String,
      required: true,
      trim: true,
    },
    syncStartedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    syncCompletedAt: {
      type: Date,
    },
    recordsFetched: {
      type: Number,
      default: 0,
    },
    recordsInserted: {
      type: Number,
      default: 0,
    },
    recordsUpdated: {
      type: Number,
      default: 0,
    },
    conflictsFound: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['Success', 'Partial', 'Failed', 'In_Progress'],
      default: 'In_Progress',
      index: true,
    },
    errorMessage: {
      type: String,
    },
    logDetails: {
      type: mongoose.Schema.Types.Mixed,
    },
  },
  {
    timestamps: true,
  }
);

dataSyncLogSchema.index({ status: 1, syncStartedAt: -1 });

export const DataSyncLog = mongoose.model('DataSyncLog', dataSyncLogSchema);
export default DataSyncLog;
