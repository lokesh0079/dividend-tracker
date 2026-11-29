/**
 * Notification Service
 * Manages in-app operational notifications for administrators and portfolio notifications for users.
 * Enforces strict user isolation, preference checks, deduplication, and non-guaranteed dividend disclosures.
 */
import Notification, { NOTIFICATION_TYPES } from '../models/Notification.js';
import User from '../models/User.js';
import Portfolio from '../models/Portfolio.js';
import Dividend from '../models/Dividend.js';
import dividendService from './dividendService.js';
import portfolioService from './portfolioService.js';
import { isDatabaseConnected } from '../config/db.js';
import { toISODateString } from '../utils/tradingCalendar.js';

const PREFERENCE_MAP = {
  [NOTIFICATION_TYPES.UPCOMING_DIVIDEND]: 'upcomingDividends',
  [NOTIFICATION_TYPES.DIVIDEND_PUBLISHED]: 'upcomingDividends',
  [NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED]: 'dividendDateChanges',
  [NOTIFICATION_TYPES.ELIGIBILITY_CHANGED]: 'eligibilityChanges',
  [NOTIFICATION_TYPES.PORTFOLIO_DATA_UNAVAILABLE]: 'dataAvailabilityAlerts',
};

export const notificationService = {
  /**
   * Create an administrator operational notification.
   */
  async notifyAdmins({
    type,
    severity = 'info',
    title,
    message,
    link = '/admin/sync',
    metadata = {},
    dedupeKey = null,
  }) {
    if (!isDatabaseConnected()) return null;

    if (dedupeKey) {
      const existing = await Notification.findOne({
        recipientRole: 'admin',
        dedupeKey,
        isRead: false,
      });
      if (existing) return existing;
    }

    return await Notification.create({
      recipientRole: 'admin',
      userId: null,
      type,
      severity,
      title,
      message,
      link,
      dedupeKey,
      metadata,
    });
  },

  /**
   * Create a portfolio notification for a specific registered user.
   * Respects user's notification preferences and deduplicates by dedupeKey.
   */
  async notifyUser(
    userId,
    {
      type,
      severity = 'info',
      title,
      message,
      link = '/portfolio',
      metadata = {},
      dedupeKey = null,
    }
  ) {
    if (!isDatabaseConnected() || !userId) return null;

    const user = await User.findById(userId).select('notificationPreferences role').lean();
    if (!user) return null;

    const prefKey = PREFERENCE_MAP[type];
    if (prefKey && user.notificationPreferences && user.notificationPreferences[prefKey] === false) {
      return null; // User opted out of this notification category
    }

    if (dedupeKey) {
      const existing = await Notification.findOne({
        recipientRole: 'user',
        userId,
        dedupeKey,
      });
      if (existing) return existing;
    }

    return await Notification.create({
      recipientRole: 'user',
      userId,
      type,
      severity,
      title,
      message,
      link,
      dedupeKey,
      metadata,
    });
  },

  /**
   * Scan a user's portfolio against verified Published dividends and data availability,
   * generating accurate, non-guaranteed notifications.
   */
  async generatePortfolioNotificationsForUser(userId) {
    if (!isDatabaseConnected() || !userId) return [];

    const detailed = await portfolioService.getDetailedPortfolio(userId);
    const created = [];
    const todayISO = toISODateString(new Date());

    // 1. Upcoming Published dividends on user's holdings
    for (const ent of detailed.dividendEntitlements || []) {
      const exISO = toISODateString(ent.exDividendDate);
      if (!exISO || exISO < todayISO) continue; // Only upcoming or today's ex-date

      const statusText = ent.isPendingVerification
        ? 'Pending Verification'
        : ent.isEligible
          ? `Estimated eligible payout: ₹${ent.estimatedPayout}`
          : 'Currently ineligible based on ex-date cutoff';

      const notif = await this.notifyUser(userId, {
        type: NOTIFICATION_TYPES.UPCOMING_DIVIDEND,
        severity: ent.isEligible ? 'info' : 'warning',
        title: `Upcoming Dividend: ${ent.stockSymbol} (₹${ent.dividendPerShare}/share)`,
        message: `${ent.companyName || ent.stockSymbol} has an upcoming ${ent.dividendType} dividend (Ex-Date: ${exISO}). ${statusText}. Note: Dividend entitlements and payments are estimates and are not guaranteed.`,
        link: '/portfolio',
        dedupeKey: `upcoming_${ent.dividendId || ent.stockSymbol}_${exISO}_${ent.eligibilityState}_${ent.eligibleShares}`,
        metadata: {
          stockSymbol: ent.stockSymbol,
          dividendId: ent.dividendId,
          exDividendDate: ent.exDividendDate,
          eligibilityState: ent.eligibilityState,
          estimatedPayout: ent.estimatedPayout,
        },
      });
      if (notif) created.push(notif);
    }

    // 2. Data availability alerts for held positions with UNAVAILABLE quotes
    for (const pos of detailed.positions || []) {
      if (pos.dataClassification === 'UNAVAILABLE') {
        const notif = await this.notifyUser(userId, {
          type: NOTIFICATION_TYPES.PORTFOLIO_DATA_UNAVAILABLE,
          severity: 'warning',
          title: `Market Data Unavailable: ${pos.stockSymbol}`,
          message: `Current market quote for ${pos.stockSymbol} is temporarily UNAVAILABLE. Portfolio valuation is using your average cost basis as a fallback.`,
          link: '/portfolio',
          dedupeKey: `unavailable_${pos.stockSymbol}_${todayISO}`,
          metadata: { stockSymbol: pos.stockSymbol },
        });
        if (notif) created.push(notif);
      }
    }

    return created;
  },

  /**
   * Notify all users holding `dividend.stockSymbol` when a dividend is published or its dates change.
   * Strictly only fires for Published dividends.
   */
  async notifyHoldersOfDividendEvent({ dividend, eventType = NOTIFICATION_TYPES.DIVIDEND_PUBLISHED }) {
    if (!isDatabaseConnected() || !dividend) return 0;
    if (dividend.publicationStatus !== 'Published' || dividend.isArchived) return 0;

    const symbol = (dividend.stockSymbol || '').toUpperCase().trim();
    if (!symbol) return 0;

    const portfolios = await Portfolio.find({
      $or: [
        { 'holdings.stockSymbol': symbol },
        { 'transactions.stockSymbol': symbol },
      ],
    })
      .select('userId')
      .lean();

    const uniqueUserIds = [...new Set(portfolios.map((p) => String(p.userId)).filter(Boolean))];
    const exISO = toISODateString(dividend.exDividendDate) || 'TBD';
    const recISO = toISODateString(dividend.recordDate) || 'TBD';

    let count = 0;
    for (const uid of uniqueUserIds) {
      const isDateChange = eventType === NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED;
      const title = isDateChange
        ? `Dividend Date Updated: ${symbol}`
        : `New Published Dividend: ${symbol}`;
      const message = isDateChange
        ? `Corporate action dates for ${symbol} (${dividend.dividendType} ₹${dividend.dividendPerShare}/share) were updated (Ex-Date: ${exISO}, Record Date: ${recISO}). Please review your estimated eligibility. Dividend payments are not guaranteed.`
        : `${dividend.companyName || symbol} published a ${dividend.dividendType} dividend of ₹${dividend.dividendPerShare}/share (Ex-Date: ${exISO}, Record Date: ${recISO}). Check your portfolio for estimated eligibility (not guaranteed).`;

      const created = await this.notifyUser(uid, {
        type: eventType,
        severity: isDateChange ? 'warning' : 'info',
        title,
        message,
        link: '/portfolio',
        dedupeKey: `${eventType}_${dividend._id}_${exISO}_${recISO}`,
        metadata: {
          dividendId: dividend._id,
          stockSymbol: symbol,
          exDividendDate: dividend.exDividendDate,
          recordDate: dividend.recordDate,
        },
      });
      if (created) count++;
    }
    return count;
  },

  /**
   * Admin notification queries
   */
  async getAdminNotifications({ unreadOnly = false, page = 1, limit = 20 } = {}) {
    if (!isDatabaseConnected()) {
      return { notifications: [], unreadCount: 0, total: 0 };
    }

    const filter = { recipientRole: 'admin' };
    if (unreadOnly) filter.isRead = false;

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipientRole: 'admin', isRead: false }),
    ]);

    return { notifications, total, unreadCount };
  },

  async markAdminNotificationRead(notificationId) {
    if (!isDatabaseConnected()) return null;
    return await Notification.findOneAndUpdate(
      { _id: notificationId, recipientRole: 'admin' },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: 'after' }
    );
  },

  async markAllAdminNotificationsRead() {
    if (!isDatabaseConnected()) return { modifiedCount: 0 };
    return await Notification.updateMany(
      { recipientRole: 'admin', isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
  },

  /**
   * User notification queries (strictly scoped by userId)
   */
  async getUserNotifications(userId, { unreadOnly = false, page = 1, limit = 20 } = {}) {
    if (!isDatabaseConnected() || !userId) {
      return { notifications: [], unreadCount: 0, total: 0 };
    }

    const filter = { recipientRole: 'user', userId };
    if (unreadOnly) filter.isRead = false;

    const skip = (Math.max(1, Number(page)) - 1) * Number(limit);
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipientRole: 'user', userId, isRead: false }),
    ]);

    return { notifications, total, unreadCount };
  },

  async markUserNotificationRead(userId, notificationId) {
    if (!isDatabaseConnected() || !userId) return null;
    return await Notification.findOneAndUpdate(
      { _id: notificationId, userId, recipientRole: 'user' },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: 'after' }
    );
  },

  async markAllUserNotificationsRead(userId) {
    if (!isDatabaseConnected() || !userId) return { modifiedCount: 0 };
    return await Notification.updateMany(
      { userId, recipientRole: 'user', isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
  },
};

export default notificationService;
