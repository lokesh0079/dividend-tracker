import Dividend from '../models/Dividend.js';
import Stock from '../models/Stock.js';
import { getIstTodayParts } from '../utils/istDate.js';

export const dividendService = {
  /**
   * CRITICAL SECURITY RULE:
   * Central helper that ALWAYS enforces publicationStatus: "Published"
   * and guarantees exclusion of archived/soft-deleted records.
   * No public endpoint or query may EVER bypass this filter.
   */
  publicQuery(filter = {}) {
    return {
      ...filter,
      publicationStatus: 'Published', // Guaranteed override
      isArchived: { $ne: true }, // Guaranteed exclusion of archived/deleted records
    };
  },

  /**
   * Fetch public paginated dividends with filtering, search, and sorting
   */
  async getPublicDividends({
    search = '',
    exchange = '',
    month = '',
    year = '',
    dividendType = '',
    status = '',
    sortBy = 'exDividendDate',
    sortOrder = 'asc',
    page = 1,
    limit = 10,
  }) {
    const rawFilter = {};

    // Search filter across company name and stock symbol
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      rawFilter.$or = [{ companyName: regex }, { stockSymbol: regex }];
    }

    // Exchange filter (NSE / BSE)
    if (exchange && (exchange === 'NSE' || exchange === 'BSE')) {
      rawFilter.exchange = exchange;
    }

    // Dividend Type filter
    if (dividendType) {
      rawFilter.dividendType = dividendType;
    }

    // Month filter on exDividendDate
    if (month) {
      const monthNum = parseInt(month, 10);
      if (!isNaN(monthNum) && monthNum >= 1 && monthNum <= 12) {
        rawFilter.$expr = {
          $eq: [{ $month: '$exDividendDate' }, monthNum],
        };
      }
    }

    // Year filter on exDividendDate
    if (year) {
      const yearNum = parseInt(year, 10);
      if (!isNaN(yearNum)) {
        const startOfYear = new Date(yearNum, 0, 1);
        const endOfYear = new Date(yearNum + 1, 0, 1);
        rawFilter.exDividendDate = {
          ...(rawFilter.exDividendDate || {}),
          $gte: startOfYear,
          $lt: endOfYear,
        };
      }
    }

    // Status filter (Upcoming / Announced / Paid)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (status === 'Upcoming') {
      rawFilter.exDividendDate = { ...(rawFilter.exDividendDate || {}), $gte: today };
    } else if (status === 'Historical') {
      rawFilter.exDividendDate = { ...(rawFilter.exDividendDate || {}), $lt: today };
    } else if (status === 'Paid') {
      rawFilter.paymentDate = { $lt: today };
    } else if (status === 'Announced') {
      rawFilter.announcementDate = { $lte: today };
      rawFilter.exDividendDate = { ...(rawFilter.exDividendDate || {}), $lt: today };
    }

    // ALWAYS enforce public visibility rule
    const secureFilter = this.publicQuery(rawFilter);

    // Build sort object
    const sortField = ['exDividendDate', 'dividendYield', 'dividendPerShare', 'currentPrice', 'companyName'].includes(sortBy)
      ? sortBy
      : 'exDividendDate';
    const sortDirection = sortOrder === 'desc' ? -1 : 1;
    const sortObj = { [sortField]: sortDirection };

    // Execute paginated queries
    const skip = Math.max(0, (page - 1) * limit);
    const [data, total] = await Promise.all([
      Dividend.find(secureFilter)
        .sort(sortObj)
        .skip(skip)
        .limit(limit)
        .lean(),
      Dividend.countDocuments(secureFilter),
    ]);

    return {
      data,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / limit) || 1,
      },
    };
  },

  /**
   * Deduplicate identical corporate actions across NSE and BSE when both share the same ISIN
   * while preserving genuinely different events (Interim, Final, Special, different ex-dates/amounts).
   */
  async dedupeCrossExchangeByIsin(records = []) {
    if (!Array.isArray(records) || records.length <= 1) return records;
    const stockKeys = records.map((r) => ({ symbol: r.stockSymbol, exchange: r.exchange }));
    const stocks = await Stock.find({ $or: stockKeys }, { symbol: 1, exchange: 1, isin: 1 }).lean();
    const isinMap = new Map(stocks.map((s) => [`${s.exchange}|${s.symbol}`, s.isin]));

    const seen = new Map();
    for (const r of records) {
      const isin = isinMap.get(`${r.exchange}|${r.stockSymbol}`) || String(r.companyName || r.stockSymbol).trim().toUpperCase();
      const exISO = r.exDividendDate ? new Date(r.exDividendDate).toISOString().slice(0, 10) : '';
      const dedupeKey = `${isin}|${r.dividendType}|${exISO}|${r.dividendPerShare}`;
      const existing = seen.get(dedupeKey);
      if (!existing || (existing.exchange === 'BSE' && r.exchange === 'NSE')) {
        seen.set(dedupeKey, r);
      }
    }
    return [...seen.values()];
  },

  /**
   * Fetch upcoming published dividends (exDividendDate >= today IST)
   */
  async getPublicUpcomingDividends({ limit = 10 } = {}) {
    const { dayStartUtcOfCalendarDay: today } = getIstTodayParts();

    const filter = this.publicQuery({
      exDividendDate: { $gte: today },
    });

    const raw = await Dividend.find(filter)
      .sort({ exDividendDate: 1 })
      .limit(Number(limit) * 2)
      .lean();

    const deduped = await this.dedupeCrossExchangeByIsin(raw);
    return deduped.slice(0, Number(limit));
  },

  /**
   * Fetch historical published dividends (exDividendDate < today IST)
   */
  async getPublicHistoryDividends({ page = 1, limit = 10 } = {}) {
    const { dayStartUtcOfCalendarDay: today } = getIstTodayParts();

    const filter = this.publicQuery({
      exDividendDate: { $lt: today },
    });

    const skip = Math.max(0, (page - 1) * limit);
    const [data, total] = await Promise.all([
      Dividend.find(filter)
        .sort({ exDividendDate: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      Dividend.countDocuments(filter),
    ]);

    return {
      data,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / limit) || 1,
      },
    };
  },

  /**
   * Fetch published dividends for a calendar month (UTC/IST date bounds)
   */
  async getPublicCalendarDividends({ month, year } = {}) {
    const istNow = getIstTodayParts();
    const currentYear = year ? parseInt(year, 10) : istNow.year;
    const currentMonth = month ? parseInt(month, 10) - 1 : istNow.month - 1; // 0-indexed

    const startOfMonth = new Date(Date.UTC(currentYear, currentMonth, 1, 0, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0, 23, 59, 59, 999));

    const filter = this.publicQuery({
      exDividendDate: {
        $gte: startOfMonth,
        $lte: endOfMonth,
      },
    });

    return await Dividend.find(filter)
      .sort({ exDividendDate: 1 })
      .lean();
  },

  /**
   * Fetch single published dividend by ID
   * Drafts return null to guarantee public privacy.
   */
  async getPublicDividendById(id) {
    const filter = this.publicQuery({ _id: id });
    return await Dividend.findOne(filter).lean();
  },

  /**
   * Dashboard Statistics calculated exclusively from Published records
   */
  async getDashboardStats() {
    const { dayStartUtcOfCalendarDay: today, year: istY, month: istM } = getIstTodayParts();

    const startOfCurrentMonth = new Date(Date.UTC(istY, istM - 1, 1, 0, 0, 0, 0));
    const endOfCurrentMonth = new Date(Date.UTC(istY, istM, 0, 23, 59, 59, 999));

    const publishedBase = this.publicQuery();
    const validYieldFilter = this.publicQuery({
      currentPrice: { $gt: 0 },
      dividendYield: { $gt: 0 },
    });

    const [
      totalAnnouncements,
      upcomingCount,
      announcedThisMonth,
      topYieldResult,
      uniqueCompaniesCount,
      totalListedStocks,
    ] = await Promise.all([
      Dividend.countDocuments(publishedBase),
      Dividend.countDocuments(this.publicQuery({ exDividendDate: { $gte: today } })),
      Dividend.countDocuments(this.publicQuery({
        announcementDate: { $gte: startOfCurrentMonth, $lte: endOfCurrentMonth },
      })),
      Dividend.findOne(validYieldFilter).sort({ dividendYield: -1 }).select('dividendYield stockSymbol companyName').lean(),
      Dividend.distinct('stockSymbol', publishedBase),
      Stock.countDocuments({ isActive: { $ne: false } }),
    ]);

    return {
      totalAnnouncements,
      upcomingCount,
      announcedThisMonth,
      highestYield: topYieldResult?.dividendYield || 0,
      topYieldStock: topYieldResult || null,
      uniqueCompaniesTracked: uniqueCompaniesCount.length,
      totalListedStocks,
      asOf: new Date().toISOString(),
    };
  },

  /**
   * Synchronize an incoming dividend record from an automated feed.
   * ENFORCES:
   * 1. Manual admin records CANNOT be overwritten by automated sync.
   * 2. Conflicting information flags the record for admin review.
   */
  async syncDividendRecord(incoming) {
    const existing = await Dividend.findOne({
      stockSymbol: incoming.stockSymbol,
      financialYear: incoming.financialYear,
      dividendType: incoming.dividendType,
      announcementDate: incoming.announcementDate,
    });

    if (existing) {
      // 1. Manual Precedence: Never overwrite manual admin entries
      if (existing.origin === 'Manual') {
        return {
          action: 'skipped_manual_precedence',
          recordId: existing._id,
          message: 'Preserved manual administrator filing without alteration.',
        };
      }

      // 2. Conflict detection: check if exDate or DPS differs
      const dpsDiff = Math.abs(existing.dividendPerShare - incoming.dividendPerShare) > 0.001;
      const exDateDiff = new Date(existing.exDividendDate).getTime() !== new Date(incoming.exDividendDate).getTime();

      if (dpsDiff || exDateDiff) {
        existing.verificationStatus = 'Conflict';
        existing.conflictNotes = `Sync Discrepancy on ${new Date().toISOString()}: Feed reported DPS ${incoming.dividendPerShare} and ExDate ${incoming.exDividendDate}`;
        existing.publicationStatus = 'Draft'; // Suppress from public view until resolved
        await existing.save();

        return {
          action: 'conflict_flagged',
          recordId: existing._id,
          message: 'Conflicting values detected. Flagged for administrator review.',
        };
      }

      // Up to date; update timestamp
      existing.lastUpdated = new Date();
      await existing.save();
      return { action: 'updated', recordId: existing._id };
    }

    // New record ingestion
    const newRecord = new Dividend({
      ...incoming,
      origin: 'Automatic',
      publicationStatus: incoming.publicationStatus || 'Draft', // Default draft unless verified
      verificationStatus: incoming.verificationStatus || 'Pending_Review',
    });

    await newRecord.save();
    return { action: 'inserted', recordId: newRecord._id };
  },
};

export default dividendService;
