import Stock from '../models/Stock.js';
import marketDataService from '../services/marketDataService.js';
import { isDatabaseConnected } from '../config/db.js';
import { isTradingDay } from '../utils/tradingCalendar.js';

/**
 * Helper to compute operational market status for Indian exchanges (NSE & BSE)
 */
export function getIndianMarketSession() {
  const istOffsetMinutes = 330;
  const now = new Date();
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
  const istDate = new Date(utc + (istOffsetMinutes * 60000));

  const isoDate = `${istDate.getFullYear()}-${String(istDate.getMonth() + 1).padStart(2, '0')}-${String(istDate.getDate()).padStart(2, '0')}`;
  const minuteOfDay = istDate.getHours() * 60 + istDate.getMinutes();

  const openMinute = 9 * 60 + 15; // 09:15 AM
  const closeMinute = 15 * 60 + 30; // 03:30 PM

  const tradingDay = isTradingDay(isoDate);
  const isOpen = tradingDay && minuteOfDay >= openMinute && minuteOfDay < closeMinute;

  return {
    isOpen,
    status: isOpen ? 'Market Open' : 'MARKET CLOSED',
    exchanges: 'NSE & BSE',
    asOfIST: istDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }) + ' IST',
  };
}

export const getPrices = async (req, res, next) => {
  try {
    const { symbols } = req.query;
    const session = getIndianMarketSession();

    if (!isDatabaseConnected()) {
      return res.status(200).json({
        success: true,
        source: 'Delayed Reference Cache',
        marketSession: session,
        data: [],
      });
    }

    let filter = {};
    if (symbols) {
      const symbolList = symbols.split(',').map((s) => s.trim().toUpperCase());
      filter.symbol = { $in: symbolList };
    }

    const stocks = await Stock.find(filter)
      .select('symbol name exchange isin instrumentKey currentPrice change changePercent dayHigh dayLow previousClose priceDataSource priceLastUpdated isRealtime dataClassification delayMinutes volume')
      .limit(50)
      .lean();

    const normalized = await marketDataService.enrichStocksWithLiveQuotes(stocks);

    res.status(200).json({
      success: true,
      count: normalized.length,
      marketSession: session,
      data: normalized,
    });
  } catch (error) {
    next(error);
  }
};

export const getQuote = async (req, res, next) => {
  try {
    const { symbol } = req.params;
    const { exchange = 'NSE' } = req.query;
    const session = getIndianMarketSession();

    const quote = await marketDataService.getQuote(symbol, exchange);

    res.status(200).json({
      success: true,
      marketSession: session,
      data: quote,
    });
  } catch (error) {
    next(error);
  }
};

export const getIndices = async (req, res, next) => {
  try {
    const session = getIndianMarketSession();
    const indices = await marketDataService.getIndexQuotes();

    res.status(200).json({
      success: true,
      marketSession: session,
      data: indices,
    });
  } catch (error) {
    next(error);
  }
};

export const getHistory = async (req, res, next) => {
  try {
    const { symbol } = req.params;
    const { days = 30 } = req.query;

    const history = await marketDataService.getHistoricalPrices(symbol, { days: parseInt(days, 10) });

    res.status(200).json({
      success: true,
      symbol: symbol.toUpperCase(),
      count: history.length,
      data: history,
    });
  } catch (error) {
    next(error);
  }
};

export const getSnapshots = async (req, res, next) => {
  try {
    const rawKeys = typeof req.query.keys === 'string' ? req.query.keys : '';
    const keys = rawKeys.split(',').map((k) => k.trim()).filter(Boolean).slice(0, 50);
    if (keys.length === 0) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }

    const stocks = await Stock.find({ instrumentKey: { $in: keys } }, { symbol: 1, exchange: 1, name: 1, instrumentKey: 1 }).lean();
    const metaMap = new Map(stocks.map((s) => [s.instrumentKey, s]));
    const quotes = await marketDataService.getQuotesByInstrumentKeys(keys, metaMap);

    res.status(200).json({
      success: true,
      marketSession: getIndianMarketSession(),
      count: quotes.length,
      data: quotes,
    });
  } catch (error) {
    next(error);
  }
};

export const getMarketStatus = async (req, res, next) => {
  try {
    const session = getIndianMarketSession();
    const providerHealth = await marketDataService.getProviderStatus();

    res.status(200).json({
      success: true,
      marketSession: session,
      provider: providerHealth,
    });
  } catch (error) {
    next(error);
  }
};
