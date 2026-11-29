import mongoose from 'mongoose';
import Watchlist from '../models/Watchlist.js';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import marketDataService from '../services/marketDataService.js';
import upstoxWsFeedService from '../services/upstoxWsFeedService.js';

/**
 * Synchronizes prioritized WebSocket V3 buckets (`holdings` and `watchlist`)
 * from persisted Portfolio holdings and Watchlist instruments.
 */
export async function syncPriorityWsSubscriptions() {
  try {
    const [portfolios, watchlistKeys] = await Promise.all([
      Portfolio.find({}, { 'holdings.stockSymbol': 1, 'holdings.exchange': 1 }).lean(),
      Watchlist.distinct('instrumentKey'),
    ]);

    const holdingPairs = [];
    for (const p of portfolios) {
      for (const h of p.holdings || []) {
        if (h.stockSymbol) {
          holdingPairs.push({ symbol: h.stockSymbol.toUpperCase(), exchange: h.exchange || 'NSE' });
        }
      }
    }

    let holdingKeys = [];
    if (holdingPairs.length > 0) {
      const stocks = await Stock.find(
        { $or: holdingPairs, instrumentKey: { $nin: [null, ''] } },
        { instrumentKey: 1 }
      ).lean();
      holdingKeys = stocks.map((s) => s.instrumentKey).filter(Boolean);
    }

    upstoxWsFeedService.setBucketKeys('holdings', holdingKeys);
    upstoxWsFeedService.setBucketKeys('watchlist', watchlistKeys.filter(Boolean));
  } catch {
    // Non-blocking background sync
  }
}

export const getWatchlist = async (req, res, next) => {
  try {
    const items = await Watchlist.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    if (items.length === 0) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }

    const stockInputs = items.map((w) => ({
      _id: w.stockId,
      watchlistId: w._id,
      symbol: w.symbol,
      exchange: w.exchange,
      isin: w.isin,
      instrumentKey: w.instrumentKey,
      name: w.companyName || w.symbol,
      addedAt: w.createdAt,
    }));

    const enriched = await marketDataService.enrichStocksWithLiveQuotes(stockInputs);

    return res.status(200).json({
      success: true,
      count: enriched.length,
      data: enriched,
    });
  } catch (error) {
    next(error);
  }
};

export const addToWatchlist = async (req, res, next) => {
  try {
    const { stockId, symbol, exchange, instrumentKey } = req.body || {};

    let stock = null;
    if (stockId && mongoose.Types.ObjectId.isValid(stockId)) {
      stock = await Stock.findById(stockId).lean();
    } else if (instrumentKey) {
      stock = await Stock.findOne({ instrumentKey: String(instrumentKey).trim() }).lean();
    } else if (symbol) {
      const q = { symbol: String(symbol).toUpperCase().trim() };
      if (exchange === 'NSE' || exchange === 'BSE') q.exchange = exchange;
      stock = await Stock.findOne(q).lean();
    }

    if (!stock) {
      return res.status(404).json({
        success: false,
        message: 'Requested NSE/BSE instrument not found in database.',
        code: 'STOCK_NOT_FOUND',
      });
    }

    const resolvedKey = stock.instrumentKey || `${stock.exchange}_EQ|${stock.isin || stock.symbol}`;
    const existing = await Watchlist.findOne({
      userId: req.user._id,
      instrumentKey: resolvedKey,
    }).lean();

    if (existing) {
      return res.status(409).json({
        success: false,
        message: `${stock.symbol} (${stock.exchange}) is already in your watchlist.`,
        code: 'DUPLICATE_WATCHLIST_ITEM',
      });
    }

    const created = await Watchlist.create({
      userId: req.user._id,
      stockId: stock._id,
      symbol: stock.symbol,
      exchange: stock.exchange,
      isin: stock.isin || '',
      instrumentKey: resolvedKey,
      companyName: stock.name,
    });

    await syncPriorityWsSubscriptions();

    return res.status(201).json({
      success: true,
      message: `${stock.symbol} (${stock.exchange}) added to watchlist.`,
      data: created,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Instrument is already in your watchlist.',
        code: 'DUPLICATE_WATCHLIST_ITEM',
      });
    }
    next(error);
  }
};

export const removeFromWatchlist = async (req, res, next) => {
  try {
    const { id } = req.params;
    const filter = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ _id: id }, { stockId: id }], userId: req.user._id }
      : { instrumentKey: decodeURIComponent(id), userId: req.user._id };

    const deleted = await Watchlist.findOneAndDelete(filter);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Watchlist entry not found.',
        code: 'NOT_FOUND',
      });
    }

    await syncPriorityWsSubscriptions();

    return res.status(200).json({
      success: true,
      message: `${deleted.symbol} (${deleted.exchange}) removed from watchlist.`,
    });
  } catch (error) {
    next(error);
  }
};
