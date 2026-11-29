/**
 * Market Data Service
 * Orchestrates quotes, indices, and historical data across active providers.
 * Enforces caching, transparent data classification, and resilient fallbacks.
 */
import ReferenceMarketDataProvider from '../providers/market/ReferenceMarketDataProvider.js';
import MockMarketDataProvider from '../providers/market/MockMarketDataProvider.js';
import UpstoxMarketDataProvider from '../providers/market/UpstoxMarketDataProvider.js';
import { DATA_CLASSIFICATIONS } from '../providers/market/BaseMarketDataProvider.js';

class MarketDataService {
  constructor() {
    this.referenceProvider = new ReferenceMarketDataProvider();
    this.upstoxProvider = new UpstoxMarketDataProvider();
    this.primaryProvider = this.referenceProvider;
    this.mockProvider = new MockMarketDataProvider();
    this._providerOverride = null;

    // In-memory cache: symbol_exchange -> { quote, expiresAt }
    this.quoteCache = new Map();
    this.liveKeyCache = new Map();
    this.lastIndexQuotes = null;
    this.cacheTtlMs = 60 * 1000; // 60-second TTL
    this.liveTickTtlMs = 30 * 1000; // 30-second WS tick freshness
  }

  getActiveProvider() {
    if (this._providerOverride) return this._providerOverride;
    const hasUpstoxToken = Boolean((process.env.UPSTOX_ANALYTICS_TOKEN || '').trim());
    if (process.env.NODE_ENV !== 'test' && hasUpstoxToken) {
      return this.upstoxProvider;
    }
    return this.referenceProvider;
  }

  get activeProvider() {
    return this.getActiveProvider();
  }

  set activeProvider(provider) {
    this._providerOverride = provider;
  }

  setActiveProvider(provider) {
    this._providerOverride = provider;
  }

  useMockProvider() {
    this._providerOverride = this.mockProvider;
    return this.mockProvider;
  }

  usePrimaryProvider() {
    this._providerOverride = this.referenceProvider;
    return this.referenceProvider;
  }

  useUpstoxProvider() {
    this._providerOverride = this.upstoxProvider;
    return this.upstoxProvider;
  }

  ingestLiveTick(tick) {
    if (!tick?.instrumentKey) return;
    this.liveKeyCache.set(tick.instrumentKey, {
      ...tick,
      expiresAt: Date.now() + this.liveTickTtlMs,
    });
  }

  getFreshLiveTick(instrumentKey) {
    if (!instrumentKey) return null;
    const entry = this.liveKeyCache.get(instrumentKey);
    if (entry && entry.expiresAt > Date.now() && entry.currentPrice > 0) {
      return entry;
    }
    return null;
  }

  async getQuotesByInstrumentKeys(instrumentKeys = [], metadataByKey = new Map()) {
    const provider = this.getActiveProvider();
    if (typeof provider.getQuotesByInstrumentKeys !== 'function') {
      return this.upstoxProvider.getQuotesByInstrumentKeys(instrumentKeys, metadataByKey);
    }
    return provider.getQuotesByInstrumentKeys(instrumentKeys, metadataByKey);
  }

  /**
   * Enriches Stock DB documents with live WS ticks or REST V3 snapshots when Upstox is configured.
   * Clears DEMO/stale placeholder prices so unavailable prices are strictly UNAVAILABLE rather than fake.
   */
  async enrichStocksWithLiveQuotes(stocks = []) {
    if (!Array.isArray(stocks) || stocks.length === 0) return [];

    const hasUpstoxToken = Boolean((process.env.UPSTOX_ANALYTICS_TOKEN || '').trim());
    if (!hasUpstoxToken || (process.env.NODE_ENV === 'test' && this._providerOverride !== this.upstoxProvider)) {
      return stocks;
    }

    const keysToFetch = [];
    const metaByKey = new Map();
    const liveByKey = new Map();

    for (const s of stocks) {
      if (!s.instrumentKey) continue;
      const freshWs = this.getFreshLiveTick(s.instrumentKey);
      if (freshWs) {
        liveByKey.set(s.instrumentKey, freshWs);
      } else {
        keysToFetch.push(s.instrumentKey);
        metaByKey.set(s.instrumentKey, s);
      }
    }

    const restByKey = new Map();
    if (keysToFetch.length > 0) {
      try {
        const snapshots = await this.upstoxProvider.getQuotesByInstrumentKeys(keysToFetch, metaByKey);
        for (const q of snapshots) {
          if (q?.instrumentKey) {
            restByKey.set(q.instrumentKey, q);
          }
        }
      } catch {
        // Leave restByKey empty; unavailable entries will be marked UNAVAILABLE
      }
    }

    return stocks.map((s) => {
      const wsTick = s.instrumentKey ? liveByKey.get(s.instrumentKey) : null;
      const restQuote = s.instrumentKey ? restByKey.get(s.instrumentKey) : null;
      const live = wsTick || (restQuote && restQuote.currentPrice > 0 ? restQuote : null);

      const sanitizedBase =
        s.dataClassification === 'DEMO'
          ? {
              ...s,
              dividendYield: 0,
              peRatio: undefined,
              yearHigh52: 0,
              yearLow52: 0,
              marketCap: '—',
              historicalPrices: [],
            }
          : s;

      if (live) {
        return {
          ...sanitizedBase,
          currentPrice: live.currentPrice,
          open: live.open ?? sanitizedBase.open,
          dayHigh: live.high ?? sanitizedBase.dayHigh,
          dayLow: live.low ?? sanitizedBase.dayLow,
          previousClose: live.previousClose ?? sanitizedBase.previousClose,
          change: live.change ?? 0,
          changePercent: live.changePercent ?? 0,
          volume: live.volume ?? sanitizedBase.volume,
          yearHigh52: live.yearHigh52 || sanitizedBase.yearHigh52 || 0,
          yearLow52: live.yearLow52 || sanitizedBase.yearLow52 || 0,
          priceDataSource: live.dataSource,
          priceLastUpdated: live.retrievedAt,
          dataClassification: live.dataClassification || DATA_CLASSIFICATIONS.REAL_TIME,
          isRealtime: Boolean(live.isStreaming),
          isStreaming: Boolean(live.isStreaming),
          priceSourceType: live.priceSourceType || (live.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
          delayMinutes: 0,
        };
      }

      // Never expose stale DEMO prices as live stock prices
      return {
        ...sanitizedBase,
        currentPrice: null,
        change: 0,
        changePercent: 0,
        priceDataSource: 'Upstox Quote Unavailable',
        dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
        isRealtime: false,
        isStreaming: false,
        priceSourceType: 'UNAVAILABLE',
      };
    });
  }

  clearCache() {
    this.quoteCache.clear();
  }

  async getQuote(symbol, exchange = 'NSE') {
    const key = `${symbol.toUpperCase().trim()}_${exchange.toUpperCase()}`;
    const cached = this.quoteCache.get(key);
    const now = Date.now();

    // Return from cache with CACHED classification if still fresh
    if (cached && cached.expiresAt > now) {
      return {
        ...cached.quote,
        dataClassification: DATA_CLASSIFICATIONS.CACHED,
        retrievedAt: cached.quote.retrievedAt,
      };
    }

    try {
      const quote = await this.activeProvider.getQuote(symbol, exchange);
      if (quote && quote.currentPrice > 0) {
        this.quoteCache.set(key, {
          quote,
          expiresAt: now + this.cacheTtlMs,
        });
      }
      return quote;
    } catch (err) {
      // If provider failed but we have stale cache, serve it as CACHED
      if (cached) {
        return {
          ...cached.quote,
          dataClassification: DATA_CLASSIFICATIONS.CACHED,
          staleWarning: 'Provider unavailable; serving cached quote',
        };
      }

      // Return UNAVAILABLE rather than inventing prices
      return {
        stockSymbol: symbol.toUpperCase().trim(),
        exchange,
        companyName: symbol.toUpperCase().trim(),
        currentPrice: 0,
        dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
        retrievedAt: new Date(),
        dataSource: this.activeProvider.providerName,
        errorMessage: err.message,
      };
    }
  }

  async getQuotes(symbols = [], exchange = 'NSE') {
    return Promise.all(symbols.map((s) => this.getQuote(s, exchange)));
  }

  async getHistoricalPrices(symbol, options = {}) {
    try {
      return await this.activeProvider.getHistoricalPrices(symbol, options);
    } catch (err) {
      return [];
    }
  }

  async getIndexQuotes() {
    const provider = this.getActiveProvider();
    const wsNifty = this.getFreshLiveTick('NSE_INDEX|Nifty 50');
    const wsSensex = this.getFreshLiveTick('BSE_INDEX|SENSEX');

    try {
      const rest = await provider.getIndexQuotes();
      const merged = {
        nifty50: wsNifty
          ? {
              ...rest.nifty50,
              value: wsNifty.currentPrice,
              open: wsNifty.open || rest.nifty50.open,
              dayHigh: wsNifty.high || rest.nifty50.dayHigh,
              dayLow: wsNifty.low || rest.nifty50.dayLow,
              previousClose: wsNifty.previousClose || rest.nifty50.previousClose,
              change: wsNifty.change,
              changePercent: wsNifty.changePercent,
              dataClassification: wsNifty.dataClassification || DATA_CLASSIFICATIONS.END_OF_DAY,
              dataSource: wsNifty.dataSource,
              isStreaming: Boolean(wsNifty.isStreaming),
              priceSourceType: wsNifty.priceSourceType || 'END_OF_DAY',
              retrievedAt: wsNifty.retrievedAt,
            }
          : rest.nifty50,
        sensex: wsSensex
          ? {
              ...rest.sensex,
              value: wsSensex.currentPrice,
              open: wsSensex.open || rest.sensex.open,
              dayHigh: wsSensex.high || rest.sensex.dayHigh,
              dayLow: wsSensex.low || rest.sensex.dayLow,
              previousClose: wsSensex.previousClose || rest.sensex.previousClose,
              change: wsSensex.change,
              changePercent: wsSensex.changePercent,
              dataClassification: wsSensex.dataClassification || DATA_CLASSIFICATIONS.END_OF_DAY,
              dataSource: wsSensex.dataSource,
              isStreaming: Boolean(wsSensex.isStreaming),
              priceSourceType: wsSensex.priceSourceType || 'END_OF_DAY',
              retrievedAt: wsSensex.retrievedAt,
            }
          : rest.sensex,
      };
      this.lastIndexQuotes = merged;
      return merged;
    } catch (err) {
      if (this.lastIndexQuotes) {
        return {
          nifty50: {
            ...this.lastIndexQuotes.nifty50,
            dataClassification: DATA_CLASSIFICATIONS.CACHED,
            isStreaming: false,
            priceSourceType: 'CACHED',
            staleWarning: err.message,
          },
          sensex: {
            ...this.lastIndexQuotes.sensex,
            dataClassification: DATA_CLASSIFICATIONS.CACHED,
            isStreaming: false,
            priceSourceType: 'CACHED',
            staleWarning: err.message,
          },
        };
      }

      return {
        nifty50: {
          symbol: '^NSEI',
          name: 'NIFTY 50',
          exchange: 'NSE',
          value: 0,
          dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
          dataSource: provider.providerName,
          isStreaming: false,
          priceSourceType: 'UNAVAILABLE',
          errorMessage: err.message,
          retrievedAt: new Date(),
        },
        sensex: {
          symbol: '^BSESN',
          name: 'SENSEX',
          exchange: 'BSE',
          value: 0,
          dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
          dataSource: provider.providerName,
          isStreaming: false,
          priceSourceType: 'UNAVAILABLE',
          errorMessage: err.message,
          retrievedAt: new Date(),
        },
      };
    }
  }

  async getProviderStatus() {
    return await this.activeProvider.healthCheck();
  }
}

export const marketDataService = new MarketDataService();
export default marketDataService;
