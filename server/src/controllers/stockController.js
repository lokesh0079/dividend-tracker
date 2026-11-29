import Stock from '../models/Stock.js';
import Dividend from '../models/Dividend.js';
import dividendService from '../services/dividendService.js';
import marketDataService from '../services/marketDataService.js';
import { isDatabaseConnected } from '../config/db.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
      includeInactive = 'false',
      includeSuspended = 'true',
      sortBy = 'marketCap',
      sortOrder = 'desc',
      page = 1,
      limit = 20,
    } = req.query;

    const filter = {};

    if (includeInactive !== 'true') {
      filter.isActive = { $ne: false };
    }
    if (includeSuspended === 'false') {
      filter.isSuspended = { $ne: true };
    }

    if (search && search.trim()) {
      const term = search.trim();
      const escaped = escapeRegex(term);
      const upper = term.toUpperCase();
      const lower = term.toLowerCase();
      const regex = new RegExp(escaped, 'i');
      const prefixRegex = new RegExp(`^${escapeRegex(lower)}`);
      filter.$or = [
        { normalizedName: prefixRegex },
        { symbol: new RegExp(`^${escapeRegex(upper)}`) },
        { isin: upper },
        { name: regex },
      ];
    }

    if (exchange && (exchange === 'NSE' || exchange === 'BSE')) {
      filter.exchange = exchange;
    }

    if (sector && sector.trim()) {
      filter.sector = new RegExp(escapeRegex(sector.trim()), 'i');
    }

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

    // Prioritize exact symbol / ISIN matches at top of search results
    if (search && search.trim()) {
      const upperTerm = search.trim().toUpperCase();
      rawData.sort((a, b) => {
        const aExact = a.symbol === upperTerm || a.isin === upperTerm ? 0 : 1;
        const bExact = b.symbol === upperTerm || b.isin === upperTerm ? 0 : 1;
        return aExact - bExact;
      });
    }

    const data = await marketDataService.enrichStocksWithLiveQuotes(rawData);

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
