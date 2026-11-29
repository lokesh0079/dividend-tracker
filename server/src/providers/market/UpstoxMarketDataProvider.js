import axios from 'axios';
import BaseMarketDataProvider, { DATA_CLASSIFICATIONS } from './BaseMarketDataProvider.js';
import Stock from '../../models/Stock.js';
import { checkUpstoxTokenHealth } from '../../services/upstoxTokenService.js';
import { isIndianMarketOpenNow } from '../../utils/tradingCalendar.js';

const UPSTOX_QUOTES_V3_URL = 'https://api.upstox.com/v3/market-quote/quotes';
const UPSTOX_HISTORICAL_V3_BASE = 'https://api.upstox.com/v3/historical-candle';
const MAX_KEYS_PER_QUOTE_REQUEST = 500;

export class UpstoxMarketDataProvider extends BaseMarketDataProvider {
  constructor(options = {}) {
    super({
      providerId: 'upstox_rest_v3',
      providerName: 'Upstox Market Quotes V3',
      defaultClassification: DATA_CLASSIFICATIONS.REAL_TIME,
      delayMinutes: 0,
      description: 'Upstox REST V3 Market Quote and Historical Candle provider',
    });
    this.httpClient = options.httpClient || axios;
    this.getToken = options.getToken || (() => (process.env.UPSTOX_ANALYTICS_TOKEN || '').trim());
    this.timeoutMs = Number(options.timeoutMs ?? 8000);
    this.isMarketOpen =
      options.isMarketOpen ||
      (() => (process.env.NODE_ENV === 'test' ? true : isIndianMarketOpenNow()));
  }

  async healthCheck() {
    const tokenHealth = await checkUpstoxTokenHealth({
      token: this.getToken(),
      httpClient: this.httpClient,
    });
    const isHealthy = tokenHealth.status === 'HEALTHY' || tokenHealth.status === 'EXPIRING_SOON';
    this.isAvailable = isHealthy;
    this.lastHealthCheck = new Date();
    this.lastError = isHealthy ? null : tokenHealth.message;
    return {
      ...(await super.healthCheck()),
      tokenStatus: tokenHealth.status,
      advisoryExpiresAt: tokenHealth.advisoryExpiresAt,
      daysRemaining: tokenHealth.daysRemaining,
    };
  }

  _requireToken() {
    const token = this.getToken();
    if (!token) {
      throw new Error('UPSTOX_ANALYTICS_TOKEN is not configured');
    }
    return token;
  }

  _headers(token) {
    return {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
  }

  _normalizeUpstoxQuoteEntry(instrumentKey, entry, fallbackMeta = {}) {
    if (!entry) return null;
    const ohlc = entry.ohlc || {};
    const lastPrice = Number(entry.last_price ?? entry.ltp ?? 0);
    const hasNetChange = entry.net_change !== undefined && entry.net_change !== null;
    const change = hasNetChange ? Number(Number(entry.net_change).toFixed(2)) : undefined;
    const previousClose = entry.prev_close_price !== undefined && entry.prev_close_price !== null
      ? Number(entry.prev_close_price)
      : hasNetChange
        ? Number((lastPrice - Number(entry.net_change)).toFixed(2))
        : Number(ohlc.close ?? entry.cp ?? lastPrice);

    const [segment, isinOrName] = String(instrumentKey).split('|');
    const exchange = fallbackMeta.exchange || (segment?.startsWith('BSE') ? 'BSE' : 'NSE');
    const symbol = fallbackMeta.symbol || (entry.symbol && entry.symbol !== 'NA' ? entry.symbol : null) || isinOrName || instrumentKey;
    const retrievedAt = entry.last_trade_time && !Number.isNaN(Number(entry.last_trade_time))
      ? new Date(Number(entry.last_trade_time))
      : entry.timestamp
        ? new Date(entry.timestamp)
        : new Date();

    const marketOpen = Boolean(this.isMarketOpen());
    const classification =
      lastPrice <= 0
        ? DATA_CLASSIFICATIONS.UNAVAILABLE
        : marketOpen
        ? DATA_CLASSIFICATIONS.REAL_TIME
        : DATA_CLASSIFICATIONS.END_OF_DAY;

    return {
      ...this.formatQuote({
        stockSymbol: symbol,
        exchange,
        companyName: fallbackMeta.name || symbol,
        currentPrice: lastPrice,
        open: Number(ohlc.open ?? lastPrice),
        high: Number(ohlc.high ?? lastPrice),
        low: Number(ohlc.low ?? lastPrice),
        previousClose,
        change,
        volume: Number(entry.volume ?? 0),
        dataSource: marketOpen ? this.providerName : `${this.providerName} (EOD Close)`,
        retrievedAt,
        dataClassification: classification,
        delayMinutes: 0,
      }),
      yearHigh52: Number(entry.year_high || 0),
      yearLow52: Number(entry.year_low || 0),
      instrumentKey,
      isStreaming: false,
      priceSourceType: 'REST_SNAPSHOT',
    };
  }

  async _fetchQuotesChunk(instrumentKeys, token) {
    const response = await this.httpClient.get(UPSTOX_QUOTES_V3_URL, {
      params: { instrument_key: instrumentKeys.join(',') },
      headers: this._headers(token),
      timeout: this.timeoutMs,
      validateStatus: () => true,
    });

    if (response.status === 429) {
      const retryAfter = response.headers?.['retry-after'] || 'unknown';
      const err = new Error(`Upstox rate limit exceeded (HTTP 429, Retry-After: ${retryAfter})`);
      err.status = 429;
      err.retryAfter = retryAfter;
      throw err;
    }

    if (response.status < 200 || response.status >= 300) {
      const err = new Error(`Upstox quotes request failed with HTTP ${response.status}`);
      err.status = response.status;
      throw err;
    }

    return response.data?.data || {};
  }

  /**
   * Fetches REST V3 quotes for up to N instrument keys, chunking into max 500 keys/request.
   */
  async getQuotesByInstrumentKeys(instrumentKeys = [], metadataByKey = new Map()) {
    const uniqueKeys = [...new Set(instrumentKeys.filter(Boolean))];
    if (uniqueKeys.length === 0) return [];

    const token = this._requireToken();
    const results = [];

    for (let i = 0; i < uniqueKeys.length; i += MAX_KEYS_PER_QUOTE_REQUEST) {
      const chunk = uniqueKeys.slice(i, i + MAX_KEYS_PER_QUOTE_REQUEST);
      const dataMap = await this._fetchQuotesChunk(chunk, token);

      for (const key of chunk) {
        // Upstox response keys may use ':' instead of '|' (e.g. 'NSE_EQ:TCS' or 'NSE_EQ|INE...')
        const entry =
          dataMap[key] ||
          dataMap[key.replace('|', ':')] ||
          Object.values(dataMap).find((v) => v?.instrument_token === key);

        const meta = metadataByKey.get(key) || {};
        if (entry) {
          results.push(this._normalizeUpstoxQuoteEntry(key, entry, meta));
        } else {
          results.push(
            this.formatQuote({
              stockSymbol: meta.symbol || key,
              exchange: meta.exchange || 'NSE',
              companyName: meta.name || meta.symbol || key,
              currentPrice: 0,
              dataSource: this.providerName,
              dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
            })
          );
        }
      }
    }

    return results;
  }

  async getQuote(symbol, exchange = 'NSE') {
    const cleanSymbol = String(symbol || '').toUpperCase().trim();
    const cleanExchange = String(exchange || 'NSE').toUpperCase().trim();
    const stock = await Stock.findOne(
      { symbol: cleanSymbol, exchange: cleanExchange },
      { symbol: 1, exchange: 1, name: 1, instrumentKey: 1 }
    ).lean();

    if (!stock?.instrumentKey) {
      return this.formatQuote({
        stockSymbol: cleanSymbol,
        exchange: cleanExchange,
        companyName: stock?.name || cleanSymbol,
        currentPrice: 0,
        dataSource: this.providerName,
        dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
      });
    }

    const metaMap = new Map([[stock.instrumentKey, stock]]);
    const [quote] = await this.getQuotesByInstrumentKeys([stock.instrumentKey], metaMap);
    return quote;
  }

  async getQuotes(symbols = [], exchange = 'NSE') {
    const cleanExchange = String(exchange || 'NSE').toUpperCase().trim();
    const cleanSymbols = [...new Set(symbols.map((s) => String(s).toUpperCase().trim()).filter(Boolean))];
    if (cleanSymbols.length === 0) return [];

    const stocks = await Stock.find(
      { symbol: { $in: cleanSymbols }, exchange: cleanExchange, instrumentKey: { $ne: null } },
      { symbol: 1, exchange: 1, name: 1, instrumentKey: 1 }
    ).lean();

    const metaMap = new Map();
    const keys = [];
    for (const s of stocks) {
      metaMap.set(s.instrumentKey, s);
      keys.push(s.instrumentKey);
    }

    return this.getQuotesByInstrumentKeys(keys, metaMap);
  }

  async getIndexQuotes() {
    const niftyKey = 'NSE_INDEX|Nifty 50';
    const sensexKey = 'BSE_INDEX|SENSEX';
    const metaMap = new Map([
      [niftyKey, { symbol: '^NSEI', exchange: 'NSE', name: 'NIFTY 50' }],
      [sensexKey, { symbol: '^BSESN', exchange: 'BSE', name: 'SENSEX' }],
    ]);

    const quotes = await this.getQuotesByInstrumentKeys([niftyKey, sensexKey], metaMap);
    const nifty = quotes.find((q) => q.instrumentKey === niftyKey) || {};
    const sensex = quotes.find((q) => q.instrumentKey === sensexKey) || {};

    return {
      nifty50: {
        symbol: '^NSEI',
        instrumentKey: niftyKey,
        name: 'NIFTY 50',
        exchange: 'NSE',
        value: nifty.currentPrice || 0,
        open: nifty.open || 0,
        dayHigh: nifty.high || 0,
        dayLow: nifty.low || 0,
        previousClose: nifty.previousClose || 0,
        change: nifty.change || 0,
        changePercent: nifty.changePercent || 0,
        dataClassification: nifty.dataClassification || DATA_CLASSIFICATIONS.UNAVAILABLE,
        dataSource: this.providerName,
        isStreaming: false,
        priceSourceType: 'REST_SNAPSHOT',
        retrievedAt: nifty.retrievedAt || new Date(),
      },
      sensex: {
        symbol: '^BSESN',
        instrumentKey: sensexKey,
        name: 'SENSEX',
        exchange: 'BSE',
        value: sensex.currentPrice || 0,
        open: sensex.open || 0,
        dayHigh: sensex.high || 0,
        dayLow: sensex.low || 0,
        previousClose: sensex.previousClose || 0,
        change: sensex.change || 0,
        changePercent: sensex.changePercent || 0,
        dataClassification: sensex.dataClassification || DATA_CLASSIFICATIONS.UNAVAILABLE,
        dataSource: this.providerName,
        isStreaming: false,
        priceSourceType: 'REST_SNAPSHOT',
        retrievedAt: sensex.retrievedAt || new Date(),
      },
    };
  }

  async getHistoricalPrices(symbol, options = {}) {
    const token = this._requireToken();
    const cleanSymbol = String(symbol || '').toUpperCase().trim();
    const cleanExchange = String(options.exchange || 'NSE').toUpperCase().trim();
    const days = Number(options.days ?? 30);

    let instrumentKey = options.instrumentKey;
    if (!instrumentKey) {
      const stock = await Stock.findOne(
        { symbol: cleanSymbol, exchange: cleanExchange },
        { instrumentKey: 1 }
      ).lean();
      instrumentKey = stock?.instrumentKey;
    }
    if (!instrumentKey) return [];

    const toDate = (options.toDate || new Date()).toISOString().slice(0, 10);
    const fromDateObj = new Date();
    fromDateObj.setDate(fromDateObj.getDate() - days);
    const fromDate = (options.fromDate ? new Date(options.fromDate) : fromDateObj).toISOString().slice(0, 10);

    const url = `${UPSTOX_HISTORICAL_V3_BASE}/${encodeURIComponent(instrumentKey)}/days/1/${toDate}/${fromDate}`;
    const response = await this.httpClient.get(url, {
      headers: this._headers(token),
      timeout: this.timeoutMs,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Upstox historical candles failed with HTTP ${response.status}`);
    }

    const candles = response.data?.data?.candles || [];
    // Upstox candle tuple: [timestamp, open, high, low, close, volume, oi]
    return candles
      .map((c) => ({
        date: String(c[0]).slice(0, 10),
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        price: Number(c[4]),
        volume: Number(c[5] || 0),
        dataClassification: DATA_CLASSIFICATIONS.END_OF_DAY,
        dataSource: this.providerName,
      }))
      .reverse();
  }
}

export default UpstoxMarketDataProvider;
