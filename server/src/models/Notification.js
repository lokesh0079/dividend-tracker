import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = {
  // Admin operational notifications
  SYNC_FAILED: 'SYNC_FAILED',
  SYNC_PARTIAL: 'SYNC_PARTIAL',
  CONFLICT_DETECTED: 'CONFLICT_DETECTED',
  CONFLICT_RESOLVED: 'CONFLICT_RESOLVED',
  PENDING_REVIEW: 'PENDING_REVIEW',
  ADAPTER_STATUS_CHANGED: 'ADAPTER_STATUS_CHANGED',

  // User portfolio notifications
  UPCOMING_DIVIDEND: 'UPCOMING_DIVIDEND',
  DIVIDEND_PUBLISHED: 'DIVIDEND_PUBLISHED',
  DIVIDEND_DATE_CHANGED: 'DIVIDEND_DATE_CHANGED',
  ELIGIBILITY_CHANGED: 'ELIGIBILITY_CHANGED',
  PORTFOLIO_DATA_UNAVAILABLE: 'PORTFOLIO_DATA_UNAVAILABLE',
};

const notificationSchema = new mongoose.Schema(
  {
    recipientRole: {
      type: String,
      required: true,
      enum: ['admin', 'user'],
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    type: {
      type: String,
      required: true,
      enum: Object.values(NOTIFICATION_TYPES),
      index: true,
    },
    severity: {
      type: String,
      enum: ['info', 'warning', 'error', 'success'],
      default: 'info',
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    link: {
      type: String,
      trim: true,
      default: '',
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
    dedupeKey: {
      type: String,
      default: null,
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    // 90-day automatic retention policy
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for fast notification feed & unread count queries
notificationSchema.index({ recipientRole: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

// TTL index for automatic 90-day retention cleanup
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
