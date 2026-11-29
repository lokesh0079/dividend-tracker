import mongoose from 'mongoose';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import CorporateActionScanCheckpoint from '../models/CorporateActionScanCheckpoint.js';
import CorporateActionRetryItem from '../models/CorporateActionRetryItem.js';
import Portfolio from '../models/Portfolio.js';
import Stock from '../models/Stock.js';
import { checkUpstoxTokenHealth } from '../services/upstoxTokenService.js';
import corporateActionsScanner from '../services/corporateActionsScanner.js';
import dividendService from '../services/dividendService.js';
import marketDataService from '../services/marketDataService.js';
import Dividend from '../models/Dividend.js';
import { isDatabaseConnected } from '../config/db.js';
import { getIstTodayParts, classifyDividendDatePhase } from '../utils/istDate.js';

/**
 * GET /api/personal/dividends/calendar
 * Private personal Upstox-reported dividend calendar for the authenticated user.
 * Completely isolated from the public verified Dividend directory.
 */
export const getPersonalDividendCalendar = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
      });
    }

    const {
      month,
      year,
      fromDate,
      toDate,
      verificationStatus,
      eventStatus,
      datePhase,
      isin,
      holdingsOnly = 'false',
      upcoming = 'false',
      page = 1,
      limit = 50,
    } = req.query;

    const { dayStartUtcOfCalendarDay: istTodayStart, dayEndUtcOfCalendarDay: istTodayEnd } = getIstTodayParts();

    const filter = {
      $or: [{ userId: req.user._id }, { userId: null }],
    };

    if (verificationStatus && ['PENDING_VERIFICATION', 'VERIFIED'].includes(verificationStatus)) {
      filter.verificationStatus = verificationStatus;
    }

    if (eventStatus && ['ACTIVE', 'UPDATED', 'CANCELLED'].includes(eventStatus)) {
      filter.eventStatus = eventStatus;
    }

    if (upcoming === 'true') {
      filter.exDate = { $gte: istTodayStart };
      if (!filter.eventStatus) {
        filter.eventStatus = { $in: ['ACTIVE', 'UPDATED'] };
      }
    } else if (datePhase === 'UPCOMING') {
      filter.exDate = { $gt: istTodayEnd };
      if (!filter.eventStatus) filter.eventStatus = { $in: ['ACTIVE', 'UPDATED'] };
    } else if (datePhase === 'EX_DATE_TODAY') {
      filter.exDate = { $gte: istTodayStart, $lte: istTodayEnd };
      if (!filter.eventStatus) filter.eventStatus = { $in: ['ACTIVE', 'UPDATED'] };
    } else if (datePhase === 'HISTORICAL') {
      filter.$or = [
        { userId: req.user._id, exDate: { $lt: istTodayStart } },
        { userId: null, exDate: { $lt: istTodayStart } },
        { userId: req.user._id, exDate: null },
        { userId: null, exDate: null },
      ];
      delete filter.userId;
    }

    if (isin && isin.trim()) {
      filter.isin = isin.trim().toUpperCase();
    }

    if (month && year) {
      const m = Number(month) - 1;
      const y = Number(year);
      if (Number.isInteger(m) && m >= 0 && m <= 11 && Number.isInteger(y)) {
        const start = new Date(Date.UTC(y, m, 1, 0, 0, 0));
        const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
        filter.exDate = { $gte: start, $lte: end };
      }
    } else if (fromDate || toDate) {
      filter.exDate = {};
      if (fromDate) filter.exDate.$gte = new Date(fromDate);
      if (toDate) filter.exDate.$lte = new Date(toDate);
    }

    if (holdingsOnly === 'true' && req.user?._id) {
      const portfolio = await Portfolio.findOne({ userId: req.user._id }, { holdings: 1 }).lean();
      const pairs = (portfolio?.holdings || [])
        .filter((h) => h.stockSymbol)
        .map((h) => ({ symbol: h.stockSymbol.toUpperCase(), exchange: h.exchange || 'NSE' }));
      if (pairs.length === 0) {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: { page: 1, limit: Number(limit), total: 0, pages: 1 },
          summary: {
            total: 0,
            pendingVerification: 0,
            verified: 0,
            updated: 0,
            cancelled: 0,
            activeCount: 0,
            futureCount: 0,
            exDateTodayCount: 0,
            historicalCount: 0,
          },
        });
      }
      const stocks = await Stock.find({ $or: pairs, isin: { $ne: null } }, { isin: 1 }).lean();
      const holdingIsins = [...new Set(stocks.map((s) => s.isin).filter(Boolean))];
      filter.isin = holdingIsins.length > 0 ? { $in: holdingIsins } : { $in: [] };
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(200, Math.max(1, Number(limit) || 50));
    const skip = (pageNum - 1) * limitNum;

    const userScopeFilter = { $or: [{ userId: req.user._id }, { userId: null }] };

    const [
      rawEvents,
      total,
      pendingCount,
      verifiedCount,
      updatedCount,
      cancelledCount,
      activeCount,
      futureCount,
      exDateTodayCount,
      historicalCount,
    ] = await Promise.all([
      PersonalDividendEvent.find(filter)
        .select('-rawProviderPayload -revisionHistory')
        .sort({ exDate: 1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      PersonalDividendEvent.countDocuments(filter),
      PersonalDividendEvent.countDocuments({ ...filter, verificationStatus: 'PENDING_VERIFICATION' }),
      PersonalDividendEvent.countDocuments({ ...filter, verificationStatus: 'VERIFIED' }),
      PersonalDividendEvent.countDocuments({ ...filter, eventStatus: 'UPDATED' }),
      PersonalDividendEvent.countDocuments({ ...filter, eventStatus: 'CANCELLED' }),
      PersonalDividendEvent.countDocuments({ ...userScopeFilter, eventStatus: { $in: ['ACTIVE', 'UPDATED'] } }),
      PersonalDividendEvent.countDocuments({
        ...userScopeFilter,
        exDate: { $gt: istTodayEnd },
        eventStatus: { $in: ['ACTIVE', 'UPDATED'] },
      }),
      PersonalDividendEvent.countDocuments({
        ...userScopeFilter,
        exDate: { $gte: istTodayStart, $lte: istTodayEnd },
        eventStatus: { $in: ['ACTIVE', 'UPDATED'] },
      }),
      PersonalDividendEvent.countDocuments({
        ...userScopeFilter,
        $or: [{ exDate: { $lt: istTodayStart } }, { exDate: null }],
      }),
    ]);

    const events = rawEvents.map((ev) => ({
      ...ev,
      datePhase: classifyDividendDatePhase(ev.exDate, ev.eventStatus),
    }));

    return res.status(200).json({
      success: true,
      data: events,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum) || 1,
      },
      summary: {
        total,
        pendingVerification: pendingCount,
        verified: verifiedCount,
        updated: updatedCount,
        cancelled: cancelledCount,
        activeCount,
        futureCount: futureCount + exDateTodayCount,
        upcomingAfterTodayCount: futureCount,
        exDateTodayCount,
        historicalCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

function getIstDayBounds() {
  const { dayStartUtcOfCalendarDay, dayEndUtcOfCalendarDay } = getIstTodayParts();
  return { startOfTodayUtc: dayStartUtcOfCalendarDay, endOfTodayUtc: dayEndUtcOfCalendarDay };
}

function deriveUnifiedLifecycle(item, startOfTodayUtc) {
  const exMs = item.exDate ? new Date(item.exDate).getTime() : null;
  const payMs = item.paymentDate ? new Date(item.paymentDate).getTime() : null;
  const todayMs = startOfTodayUtc.getTime();
  if (item.eventStatus === 'CANCELLED') return 'Cancelled';
  if (payMs !== null && payMs < todayMs) return 'Paid';
  if (exMs !== null && exMs >= todayMs) return 'Upcoming';
  if (exMs !== null && exMs < todayMs) return 'Historical';
  return 'Announced';
}

function buildUnifiedTabMatcher(tab, startOfTodayUtc) {
  const todayMs = startOfTodayUtc.getTime();
  switch (tab) {
    case 'Upcoming':
      return (row) =>
        row.exDate &&
        new Date(row.exDate).getTime() >= todayMs &&
        row.eventStatus !== 'CANCELLED';
    case 'Announced':
      return (row) =>
        row.eventStatus !== 'CANCELLED' &&
        (!row.paymentDate || new Date(row.paymentDate).getTime() >= todayMs) &&
        Boolean(row.announcementDate);
    case 'Paid':
      return (row) =>
        row.paymentDate && new Date(row.paymentDate).getTime() < todayMs;
    case 'Historical':
      return (row) =>
        row.exDate && new Date(row.exDate).getTime() < todayMs;
    case 'PendingVerification':
      return (row) => row.verificationStatus === 'PENDING_VERIFICATION';
    case 'ALL':
    default:
      return () => true;
  }
}

/**
 * GET /api/personal/dividends/unified
 * Authenticated unified dividend stream combining officially published public Dividend records
 * with the signed-in user's private Upstox-reported PersonalDividendEvent records.
 * Deduplicates strictly on stable corporate action identity (never merging distinct events on same ISIN/company).
 */
export const getUnifiedDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
      });
    }

    const {
      tab = 'Upcoming',
      search = '',
      exchange = '',
      month = '',
      year = '',
      sortBy = 'exDate',
      sortOrder = tab === 'Historical' || tab === 'Paid' ? 'desc' : 'asc',
      page = 1,
      limit = 25,
    } = req.query;

    const { startOfTodayUtc, endOfTodayUtc } = getIstDayBounds();
    const userScopeFilter = { $or: [{ userId: req.user._id }, { userId: null }] };

    const [publicDocs, personalDocs] = await Promise.all([
      Dividend.find(dividendService.publicQuery()).lean(),
      PersonalDividendEvent.find(userScopeFilter)
        .select('-rawProviderPayload -revisionHistory')
        .lean(),
    ]);

    // Map public Dividend symbols to ISINs where available for stable cross-source identity checks
    const publicSymbolKeys = publicDocs
      .filter((d) => d.stockSymbol)
      .map((d) => ({ symbol: String(d.stockSymbol).toUpperCase(), exchange: d.exchange || 'NSE' }));
    const publicStocks = publicSymbolKeys.length > 0
      ? await Stock.find({ $or: publicSymbolKeys }, { symbol: 1, exchange: 1, isin: 1, instrumentKey: 1, currentPrice: 1, dataClassification: 1 }).lean()
      : [];
    const stockByExSym = new Map(publicStocks.map((s) => [`${s.exchange}|${s.symbol}`, s]));

    const combined = [];
    const officialCorporateIdentitySet = new Set();

    // 1. Official Published Public Dividends
    const publicDeduped = await dividendService.dedupeCrossExchangeByIsin(publicDocs);
    for (const d of publicDeduped) {
      const symbol = String(d.stockSymbol || '').toUpperCase();
      const stockMeta = stockByExSym.get(`${d.exchange}|${symbol}`);
      const isin = stockMeta?.isin ? String(stockMeta.isin).toUpperCase() : null;
      const exIso = d.exDividendDate ? new Date(d.exDividendDate).toISOString().slice(0, 10) : '';
      const divType = String(d.dividendType || 'UNKNOWN').toUpperCase();
      const dps = d.dividendPerShare ?? null;
      const stableCorporateIdentity = isin && exIso && dps != null ? `${isin}|${divType}|${exIso}|${dps}` : null;
      if (stableCorporateIdentity) {
        officialCorporateIdentitySet.add(stableCorporateIdentity);
      }

      const genuineStoredPrice =
        d.currentPrice > 0 && d.dataClassification !== 'DEMO' && d.dataClassification !== 'UNAVAILABLE'
          ? d.currentPrice
          : stockMeta?.currentPrice > 0 && !['DEMO', 'UNAVAILABLE'].includes(stockMeta.dataClassification)
            ? stockMeta.currentPrice
            : null;

      const row = {
        _id: String(d._id),
        originType: 'PUBLIC_OFFICIAL',
        companyName: d.companyName,
        stockSymbol: symbol,
        exchange: d.exchange || 'NSE',
        exchanges: d.exchange ? [d.exchange] : ['NSE'],
        symbols: [{ symbol, exchange: d.exchange || 'NSE', instrumentKey: stockMeta?.instrumentKey || '' }],
        primaryInstrumentKey: stockMeta?.instrumentKey || '',
        isin,
        dividendPerShare: dps,
        dividendType: divType,
        currentPrice: genuineStoredPrice,
        priceClassification: genuineStoredPrice ? (stockMeta?.dataClassification || 'END_OF_DAY') : 'UNAVAILABLE',
        dividendYield:
          genuineStoredPrice > 0 && dps > 0
            ? Number(((dps / genuineStoredPrice) * 100).toFixed(2))
            : null,
        announcementDate: d.announcementDate || null,
        exDate: d.exDividendDate || null,
        recordDate: d.recordDate || null,
        paymentDate: d.paymentDate || null,
        source: 'OFFICIAL',
        sourceLabel: 'OFFICIAL / VERIFIED',
        dataSourceDetail: d.dataSource || 'Official Exchange Filing',
        verificationStatus: 'VERIFIED',
        eventStatus: 'ACTIVE',
      };
      row.lifecycleStatus = deriveUnifiedLifecycle(row, startOfTodayUtc);
      row.datePhase = classifyDividendDatePhase(row.exDate, row.eventStatus);
      combined.push(row);
    }

    // 2. Authenticated User's Personal Upstox-Reported Events
    let personalActive = 0;
    let personalFuture = 0;
    let personalExDateToday = 0;
    let personalHistorical = 0;
    let personalPending = 0;
    let personalVerified = 0;
    let personalUpdated = 0;
    let personalCancelled = 0;

    const todayMs = startOfTodayUtc.getTime();
    const todayEndMs = endOfTodayUtc.getTime();
    for (const ev of personalDocs) {
      const isCancelled = ev.eventStatus === 'CANCELLED';
      const exMs = ev.exDate ? new Date(ev.exDate).getTime() : null;
      if (!isCancelled) personalActive += 1;
      if (!isCancelled && exMs !== null && exMs >= todayMs) personalFuture += 1;
      if (!isCancelled && exMs !== null && exMs >= todayMs && exMs <= todayEndMs) personalExDateToday += 1;
      if (exMs === null || exMs < todayMs) personalHistorical += 1;
      if (ev.verificationStatus === 'PENDING_VERIFICATION') personalPending += 1;
      if (ev.verificationStatus === 'VERIFIED') personalVerified += 1;
      if (ev.eventStatus === 'UPDATED') personalUpdated += 1;
      if (isCancelled) personalCancelled += 1;

      const exIso = ev.exDate ? new Date(ev.exDate).toISOString().slice(0, 10) : '';
      const divType = String(ev.dividendType || 'UNKNOWN').toUpperCase();
      const dps = ev.dividendAmount ?? null;
      const stableCorporateIdentity = ev.isin && exIso && dps != null ? `${ev.isin}|${divType}|${exIso}|${dps}` : null;

      // Only collapse if the exact same corporate action is already officially published
      if (stableCorporateIdentity && officialCorporateIdentitySet.has(stableCorporateIdentity)) {
        continue;
      }

      const symbolsList = Array.isArray(ev.symbols) ? ev.symbols : [];
      const primarySym = symbolsList.find((s) => s.exchange === 'NSE') || symbolsList[0] || null;
      const uniqueExchanges = [...new Set(symbolsList.map((s) => s.exchange).filter(Boolean))];

      const row = {
        _id: String(ev._id),
        personalEventId: String(ev._id),
        providerEventKey: ev.providerEventKey,
        originType: 'PERSONAL_UPSTOX',
        companyName: ev.companyName || ev.isin,
        stockSymbol: primarySym?.symbol || ev.isin,
        exchange: primarySym?.exchange || uniqueExchanges[0] || 'NSE',
        exchanges: uniqueExchanges,
        symbols: symbolsList,
        primaryInstrumentKey: primarySym?.instrumentKey || '',
        isin: ev.isin,
        dividendPerShare: dps,
        dividendType: divType,
        currentPrice: null,
        priceClassification: 'UNAVAILABLE',
        dividendYield: null,
        announcementDate: ev.announcementDate || null,
        exDate: ev.exDate || null,
        recordDate: ev.recordDate || null,
        paymentDate: ev.paymentDate || null,
        source: ev.source || 'UPSTOX_REPORTED',
        sourceReference: ev.sourceReference || '',
        sourceUrl: ev.sourceUrl || '',
        sourceLabel: `${String(ev.source || 'UPSTOX_REPORTED').replace(/_/g, ' ')} / ${
          ev.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'PENDING VERIFICATION'
        }`,
        verificationStatus: ev.verificationStatus || 'PENDING_VERIFICATION',
        eventStatus: ev.eventStatus || 'ACTIVE',
      };
      row.lifecycleStatus = deriveUnifiedLifecycle(row, startOfTodayUtc);
      row.datePhase = classifyDividendDatePhase(row.exDate, row.eventStatus);
      combined.push(row);
    }

    // Compute tab counts over the complete combined scope (before search/tab narrowing)
    const tabCounts = {
      Upcoming: combined.filter(buildUnifiedTabMatcher('Upcoming', startOfTodayUtc)).length,
      Announced: combined.filter(buildUnifiedTabMatcher('Announced', startOfTodayUtc)).length,
      Paid: combined.filter(buildUnifiedTabMatcher('Paid', startOfTodayUtc)).length,
      Historical: combined.filter(buildUnifiedTabMatcher('Historical', startOfTodayUtc)).length,
      PendingVerification: combined.filter(buildUnifiedTabMatcher('PendingVerification', startOfTodayUtc)).length,
      ALL: combined.length,
    };

    // 3. Apply Tab + Search + Exchange + Month + Year Filters
    let filtered = combined.filter(buildUnifiedTabMatcher(tab, startOfTodayUtc));

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          (r.companyName || '').toLowerCase().includes(q) ||
          (r.stockSymbol || '').toLowerCase().includes(q) ||
          (r.isin || '').toLowerCase().includes(q) ||
          (r.symbols || []).some((s) => (s.symbol || '').toLowerCase().includes(q))
      );
    }

    if (exchange && (exchange === 'NSE' || exchange === 'BSE')) {
      filtered = filtered.filter(
        (r) => r.exchange === exchange || (r.exchanges || []).includes(exchange)
      );
    }

    if (month) {
      const monthNum = parseInt(month, 10);
      if (!Number.isNaN(monthNum) && monthNum >= 1 && monthNum <= 12) {
        filtered = filtered.filter(
          (r) => r.exDate && new Date(r.exDate).getUTCMonth() + 1 === monthNum
        );
      }
    }

    if (year) {
      const yearNum = parseInt(year, 10);
      if (!Number.isNaN(yearNum)) {
        filtered = filtered.filter(
          (r) => r.exDate && new Date(r.exDate).getUTCFullYear() === yearNum
        );
      }
    }

    // 4. Sort unified results cleanly
    const dir = sortOrder === 'desc' ? -1 : 1;
    const normalizeSortField = sortBy === 'exDividendDate' ? 'exDate' : sortBy;
    filtered.sort((a, b) => {
      let va;
      let vb;
      switch (normalizeSortField) {
        case 'companyName':
          return dir * String(a.companyName || '').localeCompare(String(b.companyName || ''));
        case 'dividendPerShare':
          va = a.dividendPerShare ?? -1;
          vb = b.dividendPerShare ?? -1;
          return dir * (va - vb);
        case 'currentPrice':
          va = a.currentPrice ?? -1;
          vb = b.currentPrice ?? -1;
          return dir * (va - vb);
        case 'dividendYield':
          va = a.dividendYield ?? -1;
          vb = b.dividendYield ?? -1;
          return dir * (va - vb);
        case 'announcementDate':
          va = a.announcementDate ? new Date(a.announcementDate).getTime() : 0;
          vb = b.announcementDate ? new Date(b.announcementDate).getTime() : 0;
          return dir * (va - vb);
        case 'exDate':
        default:
          va = a.exDate ? new Date(a.exDate).getTime() : Number.MAX_SAFE_INTEGER;
          vb = b.exDate ? new Date(b.exDate).getTime() : Number.MAX_SAFE_INTEGER;
          return dir * (va - vb);
      }
    });

    // 5. Paginate and enrich current page with live/EOD stock prices (when Upstox configured)
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(200, Math.max(1, Number(limit) || 25));
    const total = filtered.length;
    const skip = (pageNum - 1) * limitNum;
    let pageItems = filtered.slice(skip, skip + limitNum);

    const quoteTargets = pageItems
      .filter((r) => r.primaryInstrumentKey)
      .map((r) => ({
        instrumentKey: r.primaryInstrumentKey,
        symbol: r.stockSymbol,
        exchange: r.exchange,
        currentPrice: r.currentPrice || 0,
        dataClassification: r.priceClassification || 'UNAVAILABLE',
      }));

    if (quoteTargets.length > 0) {
      const enrichedQuotes = await marketDataService.enrichStocksWithLiveQuotes(quoteTargets);
      const quoteByKey = new Map(enrichedQuotes.map((q) => [q.instrumentKey, q]));
      pageItems = pageItems.map((r) => {
        const q = r.primaryInstrumentKey ? quoteByKey.get(r.primaryInstrumentKey) : null;
        if (!q || !q.currentPrice || q.currentPrice <= 0 || ['DEMO', 'UNAVAILABLE'].includes(q.dataClassification)) {
          return r;
        }
        const yieldPct =
          r.dividendPerShare > 0
            ? Number(((r.dividendPerShare / q.currentPrice) * 100).toFixed(2))
            : null;
        return {
          ...r,
          currentPrice: q.currentPrice,
          priceClassification: q.dataClassification || 'END_OF_DAY',
          dividendYield: yieldPct,
        };
      });
    }

    return res.status(200).json({
      success: true,
      data: pageItems,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum) || 1,
      },
      tabCounts,
      summary: {
        publicPublished: publicDeduped.length,
        publicUpcoming: publicDeduped.filter(buildUnifiedTabMatcher('Upcoming', startOfTodayUtc)).length,
        personal: {
          total: personalDocs.length,
          active: personalActive,
          future: personalFuture,
          exDateToday: personalExDateToday,
          upcomingAfterToday: Math.max(0, personalFuture - personalExDateToday),
          historical: personalHistorical,
          pendingVerification: personalPending,
          verified: personalVerified,
          updated: personalUpdated,
          cancelled: personalCancelled,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/personal/dividends/scanner/status
 * Returns scanner checkpoint status and Upstox token health summary (without exposing token).
 */
export const getPersonalScannerStatus = async (req, res, next) => {
  try {
    const [checkpoints, tokenHealth, totalActiveIsins, retryStats, nextDueRetry] = await Promise.all([
      CorporateActionScanCheckpoint.find({}).lean(),
      checkUpstoxTokenHealth(),
      Stock.distinct('isin', {
        isActive: { $ne: false },
        isSuspended: { $ne: true },
        isin: { $nin: [null, ''] },
      }).then((arr) => arr.length),
      CorporateActionRetryItem.aggregate([
        {
          $group: {
            _id: { tier: '$tier', resolved: { $ne: ['$resolvedAt', null] }, retryable: '$retryable' },
            count: { $sum: 1 },
          },
        },
      ]),
      CorporateActionRetryItem.findOne({ resolvedAt: null, retryable: true, nextRetryAt: { $ne: null } })
        .sort({ nextRetryAt: 1 })
        .lean(),
    ]);

    const getCountsForTier = (tier) => {
      let unresolved = 0;
      let pendingRetries = 0;
      let resolvedRetries = 0;
      for (const row of retryStats) {
        if (row._id?.tier !== tier) continue;
        if (row._id?.resolved) {
          resolvedRetries += row.count;
        } else {
          unresolved += row.count;
          if (row._id?.retryable) pendingRetries += row.count;
        }
      }
      return { unresolved, pendingRetries, resolvedRetries };
    };

    const priorityCp = checkpoints.find((c) => c.tier === 'PRIORITY');
    const universeCp = checkpoints.find((c) => c.tier === 'UNIVERSE');
    const universeRetry = getCountsForTier('UNIVERSE');
    const priorityRetry = getCountsForTier('PRIORITY');

    const scannedIsins = universeCp ? (universeCp.processedCount || 0) : 0;
    const totalEligibleIsins = universeCp?.totalIsins || totalActiveIsins;
    const unresolvedFailures =
      universeRetry.unresolved || universeCp?.unresolvedFailuresCount || universeCp?.failedCount || 0;
    const completedFullTraversal = Boolean(
      universeCp?.completedFullTraversal ||
        (totalEligibleIsins > 0 && scannedIsins >= totalEligibleIsins && universeCp?.cursorIndex === 0)
    );
    const successfullyScannedIsins =
      universeCp?.successfullyScannedCount ??
      Math.max(0, (completedFullTraversal ? totalEligibleIsins : scannedIsins) - unresolvedFailures);
    const remainingIsins = Math.max(0, totalEligibleIsins - scannedIsins);
    const progressPercent = totalEligibleIsins > 0
      ? Number(((scannedIsins / totalEligibleIsins) * 100).toFixed(2))
      : 0;
    const estimatedFullScanMinutes = Number(
      ((totalEligibleIsins * corporateActionsScanner.requestDelayMs) / 60000).toFixed(2)
    );
    const slicesRemaining = Math.ceil(remainingIsins / Math.max(1, corporateActionsScanner.universeBatchSize));
    const estimatedRemainingWallClockMinutes = slicesRemaining * corporateActionsScanner.universeIntervalMinutes;

    return res.status(200).json({
      success: true,
      data: {
        tokenHealth,
        checkpoints,
        progress: {
          totalEligibleIsins,
          scannedIsins,
          successfullyScannedIsins,
          remainingIsins,
          failedCount: unresolvedFailures,
          unresolvedFailures,
          pendingRetries: universeRetry.pendingRetries || universeCp?.pendingRetriesCount || 0,
          resolvedRetries: universeRetry.resolvedRetries || universeCp?.resolvedRetriesCount || 0,
          currentlyRunningRequests:
            (universeCp?.currentlyRunningRequests || 0) + (priorityCp?.currentlyRunningRequests || 0) ||
            corporateActionsScanner.currentlyRunningRequests,
          completedFullTraversal,
          progressPercent,
          priorityIntervalMinutes: corporateActionsScanner.priorityIntervalMinutes,
          universeIntervalMinutes: corporateActionsScanner.universeIntervalMinutes,
          universeBatchSize: corporateActionsScanner.universeBatchSize,
          requestDelayMs: corporateActionsScanner.requestDelayMs,
          estimatedFullScanMinutes,
          estimatedRemainingWallClockMinutes,
          lastSuccessfulScanAt: universeCp?.lastRunCompletedAt || priorityCp?.lastRunCompletedAt || null,
          nextScheduledScanAt: universeCp?.nextEligibleAt || priorityCp?.nextEligibleAt || null,
          nextRetryAt: nextDueRetry?.nextRetryAt || null,
          priorityLastSuccessfulScanAt: priorityCp?.lastRunCompletedAt || null,
          priorityNextScheduledScanAt: priorityCp?.nextEligibleAt || null,
          priority: {
            totalEligibleIsins: priorityCp?.totalIsins || 0,
            successfullyScannedIsins:
              priorityCp?.successfullyScannedCount ??
              Math.max(0, (priorityCp?.totalIsins || 0) - priorityRetry.unresolved),
            unresolvedFailures: priorityRetry.unresolved || priorityCp?.unresolvedFailuresCount || priorityCp?.failedCount || 0,
            pendingRetries: priorityRetry.pendingRetries || priorityCp?.pendingRetriesCount || 0,
            resolvedRetries: priorityRetry.resolvedRetries || priorityCp?.resolvedRetriesCount || 0,
          },
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Checks whether the authenticated user is authorized to access/verify a PersonalDividendEvent.
 * - Admin or explicit event owner (event.userId === req.user._id) is allowed.
 * - User-owned events (event.userId != null) strictly reject other users with 403 FORBIDDEN.
 * - Scanner-discovered personal calendar events (event.userId === null) are accessible to the
 *   authenticated owner for inspection and manual verification without requiring portfolio/watchlist membership.
 */
async function canUserAccessPersonalEvent(req, event) {
  if (!event || !req.user?._id) return false;
  if (req.user.role === 'admin') return true;
  if (event.userId) {
    return String(event.userId) === String(req.user._id);
  }
  return true;
}

/**
 * GET /api/personal/dividends/:id
 * Returns full event details including rawProviderPayload and revisionHistory.
 */
export const getPersonalDividendById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid personal dividend event ID.',
        code: 'INVALID_ID',
      });
    }

    const event = await PersonalDividendEvent.findById(id)
      .populate('verifiedBy', 'name email role')
      .lean();

    if (!event) {
      return res.status(404).json({
        success: false,
        message: 'Personal dividend event not found.',
        code: 'NOT_FOUND',
      });
    }

    const allowed = await canUserAccessPersonalEvent(req, event);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to access this personal dividend event.',
        code: 'FORBIDDEN',
      });
    }

    // Redact another user's PII (name/email) on shared scanner-discovered events
    if (
      !event.userId &&
      event.verifiedBy &&
      req.user.role !== 'admin' &&
      String(event.verifiedBy._id || event.verifiedBy) !== String(req.user._id)
    ) {
      event.verifiedBy = { _id: event.verifiedBy._id || event.verifiedBy, role: event.verifiedBy.role || 'user' };
    }

    return res.status(200).json({
      success: true,
      data: event,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/personal/dividends/:id/verify
 * Marks an Upstox-reported event as VERIFIED only with explicit official company or NSE/BSE reference.
 * Preserves separate source (UPSTOX_REPORTED) and eventStatus (ACTIVE | UPDATED | CANCELLED).
 */
export const verifyPersonalDividendEvent = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid personal dividend event ID.',
        code: 'INVALID_ID',
      });
    }

    const verificationReference = String(req.body?.verificationReference || '').trim();
    if (!verificationReference || verificationReference.length < 5) {
      return res.status(400).json({
        success: false,
        message: 'An official company or NSE/BSE exchange announcement reference (min 5 chars) is required to verify.',
        code: 'VALIDATION_ERROR',
      });
    }

    const event = await PersonalDividendEvent.findById(id);
    if (!event) {
      return res.status(404).json({
        success: false,
        message: 'Personal dividend event not found.',
        code: 'NOT_FOUND',
      });
    }

    const allowed = await canUserAccessPersonalEvent(req, event);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to verify this personal dividend event.',
        code: 'FORBIDDEN',
      });
    }

    event.verificationStatus = 'VERIFIED';
    event.verifiedBy = req.user._id;
    event.verifiedAt = new Date();
    event.verificationReference = verificationReference;
    await event.save();

    return res.status(200).json({
      success: true,
      message: 'Personal dividend event verified against official announcement reference.',
      data: event,
    });
  } catch (error) {
    next(error);
  }
};
