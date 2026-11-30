import Stock from '../models/Stock.js';
import MutualFund from '../models/MutualFund.js';
import Dividend from '../models/Dividend.js';
import dividendService from '../services/dividendService.js';
import marketDataService from '../services/marketDataService.js';
import { isDatabaseConnected } from '../config/db.js';
import { classifyStockAssetCategory, buildEquitySharesOnlyFilter } from '../utils/assetClassifier.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildStockFilter({
  search = '',
  exchange = '',
  sector = '',
  includeInactive = 'false',
  includeSuspended = 'true',
  sharesOnly = false,
} = {}) {
  const clauses = [];

  if (includeInactive !== 'true') {
    clauses.push({ isActive: { $ne: false } });
  }
  if (includeSuspended === 'false') {
    clauses.push({ isSuspended: { $ne: true } });
  }
  if (sharesOnly) {
    clauses.push(buildEquitySharesOnlyFilter());
  }
  if (search && search.trim()) {
    const term = search.trim();
    const escaped = escapeRegex(term);
    const upper = term.toUpperCase();
    const lower = term.toLowerCase();
    const regex = new RegExp(escaped, 'i');
    const prefixRegex = new RegExp(`^${escapeRegex(lower)}`);
    clauses.push({
      $or: [
        { normalizedName: prefixRegex },
        { symbol: new RegExp(`^${escapeRegex(upper)}`) },
        { isin: upper },
        { name: regex },
      ],
    });
  }
  if (exchange && (exchange === 'NSE' || exchange === 'BSE')) {
    clauses.push({ exchange });
  }
  if (sector && sector.trim()) {
    clauses.push({ sector: new RegExp(escapeRegex(sector.trim()), 'i') });
  }

  return clauses.length > 0 ? { $and: clauses } : {};
}

function prioritizeExactMatches(rows, search) {
  if (!search || !search.trim()) return rows;
  const upperTerm = search.trim().toUpperCase();
  return rows.sort((a, b) => {
    const aExact = a.symbol === upperTerm || a.isin === upperTerm ? 0 : 1;
    const bExact = b.symbol === upperTerm || b.isin === upperTerm ? 0 : 1;
    return aExact - bExact;
  });
}

export const getStocks = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: [],
      });
    }

    const {
      search = '',
      exchange = '',
      sector = '',
      assetType = 'ALL',
      includeInactive = 'false',
      includeSuspended = 'true',
      sortBy = 'marketCap',
      sortOrder = 'desc',
      page = 1,
      limit = 20,
    } = req.query;

    const sharesOnly = String(assetType).toUpperCase() === 'SHARE' || String(assetType).toUpperCase() === 'SHARES';
    const filter = buildStockFilter({
      search,
      exchange,
      sector,
      includeInactive,
      includeSuspended,
      sharesOnly,
    });

    const sortField = ['currentPrice', 'changePercent', 'dividendYield', 'symbol', 'name'].includes(sortBy)
      ? sortBy
      : 'symbol';
    const sortDirection = sortBy === 'marketCap' ? 1 : (sortOrder === 'asc' ? 1 : -1);
    const sortObj = { isSuspended: 1, [sortField]: sortDirection };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [rawData, total] = await Promise.all([
      Stock.find(filter)
        .sort(sortObj)
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Stock.countDocuments(filter),
    ]);

    prioritizeExactMatches(rawData, search);

    const enriched = await marketDataService.enrichStocksWithLiveQuotes(rawData);
    const data = enriched.map((item) => ({
      ...item,
      assetCategory: classifyStockAssetCategory(item),
    }));

    res.status(200).json({
      success: true,
      count: data.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum) || 1,
      },
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/stocks/investments
 * Bifurcated search across Equity Shares (NSE/BSE) and Mutual Funds (AMFI),
 * keeping share-specific fields and mutual-fund-specific fields strictly separate.
 */
export const searchInvestments = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
      });
    }

    const {
      assetType = 'ALL',
      search = '',
      exchange = '',
      planType = '',
      page = 1,
      sharesPage,
      mfPage,
      limit = 18,
    } = req.query;

    const normalizedType = ['ALL', 'SHARES', 'MUTUAL_FUNDS'].includes(String(assetType).toUpperCase())
      ? String(assetType).toUpperCase()
      : 'ALL';
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 18));
    const sPage = Math.max(1, Number(sharesPage || page) || 1);
    const mPage = Math.max(1, Number(mfPage || page) || 1);

    const includeShares = normalizedType === 'ALL' || normalizedType === 'SHARES';
    const includeMfs = normalizedType === 'ALL' || normalizedType === 'MUTUAL_FUNDS';

    let sharesResult = {
      items: [],
      pagination: { page: sPage, limit: limitNum, total: 0, pages: 1 },
    };
    let mutualFundsResult = {
      items: [],
      pagination: { page: mPage, limit: limitNum, total: 0, pages: 1 },
    };

    const tasks = [];

    if (includeShares) {
      const shareFilter = buildStockFilter({
        search,
        exchange,
        sharesOnly: true,
      });
      tasks.push(
        Promise.all([
          Stock.find(shareFilter)
            .sort({ isSuspended: 1, symbol: 1 })
            .skip((sPage - 1) * limitNum)
            .limit(limitNum)
            .lean(),
          Stock.countDocuments(shareFilter),
        ]).then(async ([rawShares, totalShares]) => {
          prioritizeExactMatches(rawShares, search);
          const enriched = await marketDataService.enrichStocksWithLiveQuotes(rawShares);
          sharesResult = {
            items: enriched.map((s) => ({
              _id: s._id,
              assetCategory: 'SHARE',
              name: s.name,
              symbol: s.symbol,
              exchange: s.exchange,
              isin: s.isin || null,
              instrumentKey: s.instrumentKey || '',
              currentPrice: s.currentPrice ?? null,
              previousClose: s.previousClose ?? null,
              change: s.change ?? null,
              changePercent: s.changePercent ?? null,
              dataClassification: s.dataClassification || 'UNAVAILABLE',
              dataSource: s.dataSource || null,
              isStreaming: Boolean(s.isStreaming),
              priceSourceType: s.priceSourceType || 'UNAVAILABLE',
              sector: s.sector || 'General',
              industry: s.industry || '',
            })),
            pagination: {
              page: sPage,
              limit: limitNum,
              total: totalShares,
              pages: Math.ceil(totalShares / limitNum) || 1,
            },
          };
        })
      );
    }

    if (includeMfs) {
      const mfClauses = [{ isActive: { $ne: false } }];
      if (planType && ['Direct', 'Regular', 'Other'].includes(planType)) {
        mfClauses.push({ planType });
      }
      if (search && search.trim()) {
        const term = search.trim();
        const escaped = escapeRegex(term);
        const rx = new RegExp(escaped, 'i');
        const upper = term.toUpperCase();
        mfClauses.push({
          $or: [
            { schemeName: rx },
            { amcName: rx },
            { schemeCode: upper },
            { isin: upper },
            { schemeCategory: rx },
          ],
        });
      }
      const mfFilter = mfClauses.length > 1 ? { $and: mfClauses } : mfClauses[0];

      tasks.push(
        Promise.all([
          MutualFund.find(mfFilter)
            .sort({ amcName: 1, schemeName: 1 })
            .skip((mPage - 1) * limitNum)
            .limit(limitNum)
            .lean(),
          MutualFund.countDocuments(mfFilter),
        ]).then(([rawMfs, totalMfs]) => {
          mutualFundsResult = {
            items: rawMfs.map((mf) => ({
              _id: mf._id,
              assetCategory: 'MUTUAL_FUND',
              amcName: mf.amcName,
              schemeName: mf.schemeName,
              schemeCategory: mf.schemeCategory || '',
              planType: mf.planType || 'Other',
              optionType: mf.optionType || 'Other',
              schemeCode: mf.schemeCode,
              isin: mf.isin || null,
              nav: mf.nav ?? null,
              navDate: mf.navDate || null,
              source: mf.source || 'AMFI_INDIA',
            })),
            pagination: {
              page: mPage,
              limit: limitNum,
              total: totalMfs,
              pages: Math.ceil(totalMfs / limitNum) || 1,
            },
          };
        })
      );
    }

    await Promise.all(tasks);

    return res.status(200).json({
      success: true,
      assetType: normalizedType,
      shares: sharesResult,
      mutualFunds: mutualFundsResult,
    });
  } catch (error) {
    next(error);
  }
};

export const getStockBySymbol = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: null,
      });
    }

    const { symbol } = req.params;
    const { exchange } = req.query;
    const query = { symbol: symbol.toUpperCase(), isActive: { $ne: false } };
    if (exchange === 'NSE' || exchange === 'BSE') {
      query.exchange = exchange;
    }
    const stock = await Stock.findOne(query).lean();

    if (!stock) {
      return res.status(404).json({
        success: false,
        message: `Stock with symbol '${symbol.toUpperCase()}' not found in registry.`,
      });
    }

    // Attach published dividends for this stock using central publicQuery rule
    const [enrichedList, publishedDividends] = await Promise.all([
      marketDataService.enrichStocksWithLiveQuotes([stock]),
      Dividend.find(dividendService.publicQuery({ stockSymbol: stock.symbol }))
        .sort({ exDividendDate: -1 })
        .lean(),
    ]);

    const enrichedStock = enrichedList[0] || stock;

    // Fetch live EOD historical candles if not already populated
    let historicalPrices = enrichedStock.historicalPrices || [];
    if (historicalPrices.length === 0 && Boolean((process.env.UPSTOX_ANALYTICS_TOKEN || '').trim()) && process.env.NODE_ENV !== 'test') {
      historicalPrices = await marketDataService.getHistoricalPrices(enrichedStock.symbol, {
        exchange: enrichedStock.exchange,
        instrumentKey: enrichedStock.instrumentKey,
        days: 30,
      });
    }

    res.status(200).json({
      success: true,
      data: {
        ...enrichedStock,
        historicalPrices,
        publishedDividends,
      },
    });
  } catch (error) {
    next(error);
  }
};
