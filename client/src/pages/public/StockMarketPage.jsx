import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { 
  BarChart3, 
  Search, 
  TrendingUp, 
  TrendingDown, 
} from 'lucide-react';
import StockCard from '../../components/stocks/StockCard';
import MutualFundCard from '../../components/stocks/MutualFundCard';
import StockChart from '../../components/stocks/StockChart';
import MarketStatusBadge from '../../components/common/MarketStatusBadge';
import DataClassificationBadge from '../../components/common/DataClassificationBadge';
import EmptyState from '../../components/common/EmptyState';
import ApiStatusBanner from '../../components/common/ApiStatusBanner';
import Pagination from '../../components/common/Pagination';
import { TableRowSkeleton } from '../../components/common/LoadingSkeleton';
import stockService from '../../services/stockService';
import watchlistService from '../../services/watchlistService';
import { subscribeToPriceStream } from '../../services/priceStreamService';
import { useAuth } from '../../context/AuthContext';
import { DEMO_STOCKS } from '../../data/demoData';
import { formatStockPrice, formatCurrency, formatPercentage } from '../../utils/formatters';

export default function StockMarketPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated } = useAuth();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [assetType, setAssetType] = useState(() => {
    const t = String(searchParams.get('type') || 'ALL').toUpperCase();
    return ['ALL', 'SHARES', 'MUTUAL_FUNDS'].includes(t) ? t : 'ALL';
  });
  const [exchangeFilter, setExchangeFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [sharesPage, setSharesPage] = useState(1);
  const [mfPage, setMfPage] = useState(1);
  const pageSize = 18;
  const [sharesTotal, setSharesTotal] = useState(0);
  const [sharesTotalPages, setSharesTotalPages] = useState(1);
  const [mfTotal, setMfTotal] = useState(0);
  const [mfTotalPages, setMfTotalPages] = useState(1);
  const [stocks, setStocks] = useState([]);
  const [mutualFunds, setMutualFunds] = useState([]);
  const [selectedStock, setSelectedStock] = useState(null);
  const [chartPeriod, setChartPeriod] = useState('1M');
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [backendError, setBackendError] = useState(null);
  const [watchlistMap, setWatchlistMap] = useState({});

  useEffect(() => {
    const paramQ = searchParams.get('search') || '';
    if (paramQ !== searchTerm) {
      setSearchTerm(paramQ);
      setSharesPage(1);
      setMfPage(1);
    }
  }, [searchParams]);

  const fetchWatchlist = async () => {
    if (!isAuthenticated) {
      setWatchlistMap({});
      return;
    }
    try {
      const res = await watchlistService.getWatchlist();
      const map = {};
      for (const item of res?.data || []) {
        if (item.instrumentKey) map[item.instrumentKey] = item.watchlistId;
      }
      setWatchlistMap(map);
    } catch {
      // Ignore watchlist fetch error
    }
  };

  useEffect(() => {
    fetchWatchlist();
  }, [isAuthenticated]);

  const fetchStocks = async () => {
    setLoading(true);
    setBackendError(null);

    try {
      const res = await stockService.searchInvestments({
        assetType,
        search: searchTerm,
        exchange: exchangeFilter,
        planType: planFilter,
        sharesPage,
        mfPage,
        limit: pageSize,
      });

      if (res?.success) {
        const offlineNow =
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          Boolean(res.__offlineMeta?.fromCache);
        const shareItems = (res.shares?.items || []).map((item) =>
          offlineNow
            ? { ...item, currentPrice: 0, dataClassification: 'UNAVAILABLE', isStreaming: false }
            : item
        );
        const mfItems = res.mutualFunds?.items || [];
        setStocks(shareItems);
        setSharesTotal(res.shares?.pagination?.total ?? shareItems.length);
        setSharesTotalPages(res.shares?.pagination?.pages ?? 1);
        setMutualFunds(mfItems);
        setMfTotal(res.mutualFunds?.pagination?.total ?? mfItems.length);
        setMfTotalPages(res.mutualFunds?.pagination?.pages ?? 1);
        setSelectedStock(shareItems[0] || null);
        setIsOfflineCached(offlineNow);
        setLastUpdatedAt(offlineNow ? (res.__offlineMeta?.cachedAt || null) : null);
        setIsLiveBackend(!offlineNow);
      } else {
        throw new Error('Unexpected response from investments search API');
      }
    } catch (err) {
      console.warn('[Stocks] Backend offline. Using demo stock list:', err.message);
      setIsLiveBackend(false);
      setIsOfflineCached(false);
      setLastUpdatedAt(null);
      setBackendError(err.message || 'Server connection refused');
      applyDemoStocks();
    } finally {
      setLoading(false);
    }
  };

  const applyDemoStocks = () => {
    let filtered = assetType === 'MUTUAL_FUNDS' ? [] : [...DEMO_STOCKS];
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter(s => s.name.toLowerCase().includes(q) || s.symbol.toLowerCase().includes(q));
    }
    if (exchangeFilter) {
      filtered = filtered.filter(s => s.exchange === exchangeFilter);
    }
    setStocks(filtered);
    setSharesTotal(filtered.length);
    setSharesTotalPages(1);
    setMutualFunds([]);
    setMfTotal(0);
    setMfTotalPages(1);
    setSelectedStock(filtered[0] || null);
  };

  useEffect(() => {
    fetchStocks();
  }, [assetType, searchTerm, exchangeFilter, planFilter, sharesPage, mfPage]);

  const visibleKeys = useMemo(
    () => stocks.map((s) => s.instrumentKey).filter(Boolean).slice(0, 30),
    [stocks]
  );

  useEffect(() => {
    if (!isAuthenticated || visibleKeys.length === 0) return undefined;
    return subscribeToPriceStream(visibleKeys, {
      onPrice: (tick) => {
        if (!tick?.instrumentKey) return;
        setStocks((prev) =>
          prev.map((s) =>
            s.instrumentKey === tick.instrumentKey
              ? {
                  ...s,
                  currentPrice: tick.currentPrice,
                  change: tick.change,
                  changePercent: tick.changePercent,
                  previousClose: tick.previousClose,
                  volume: tick.volume ?? s.volume,
                  priceDataSource: tick.dataSource,
                  priceLastUpdated: tick.retrievedAt,
                  dataClassification: tick.dataClassification,
                  isStreaming: Boolean(tick.isStreaming),
                  priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                }
              : s
          )
        );
        setSelectedStock((prev) =>
          prev && prev.instrumentKey === tick.instrumentKey
            ? {
                ...prev,
                currentPrice: tick.currentPrice,
                change: tick.change,
                changePercent: tick.changePercent,
                previousClose: tick.previousClose,
                volume: tick.volume ?? prev.volume,
                priceDataSource: tick.dataSource,
                priceLastUpdated: tick.retrievedAt,
                dataClassification: tick.dataClassification,
                isStreaming: Boolean(tick.isStreaming),
                priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
              }
            : prev
        );
      },
    });
  }, [isAuthenticated, visibleKeys]);

  const handleToggleWatchlist = async (stock) => {
    if (!isAuthenticated || !stock?.instrumentKey) return;
    const existingId = watchlistMap[stock.instrumentKey];
    try {
      if (existingId) {
        await watchlistService.removeFromWatchlist(existingId);
      } else {
        await watchlistService.addToWatchlist({
          stockId: stock._id,
          symbol: stock.symbol,
          exchange: stock.exchange,
          instrumentKey: stock.instrumentKey,
        });
      }
      await fetchWatchlist();
    } catch {
      // Ignore error
    }
  };

  const activeStock = selectedStock || stocks[0] || null;
  const isPositive = (activeStock?.change ?? 0) >= 0;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-emerald-500" />
              Indian Stock Market Directory
            </h1>
            {isLiveBackend ? (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300">
                LIVE DATABASE
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200">
                DEMO PREVIEW
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Search imported NSE &amp; BSE equity instruments by company name, trading symbol, or ISIN (excludes bonds, ETFs, and derivatives).
          </p>
        </div>

        <MarketStatusBadge compact />
      </div>

      {/* Backend Status Alert */}
      <ApiStatusBanner
        isLive={isLiveBackend}
        isOfflineCached={isOfflineCached}
        lastUpdatedAt={lastUpdatedAt}
        error={backendError}
        onRetry={fetchStocks}
      />

      {/* Featured Stock Price Chart & Analytics Section */}
      {activeStock && (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {activeStock.name}
                </h2>
                <span className="px-2 py-0.5 rounded font-mono font-bold text-xs bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                  {activeStock.symbol} • {activeStock.exchange}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                ISIN: <strong className="font-mono text-slate-700 dark:text-slate-300">{activeStock.isin || '—'}</strong> •{' '}
                Source: {activeStock.priceDataSource || 'Upstox Quote'} ({activeStock.priceSourceType || 'REST_SNAPSHOT'})
              </p>
            </div>

            <div className="flex flex-col sm:items-end gap-1">
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
                  {formatStockPrice(activeStock.currentPrice ?? activeStock.price)}
                </span>
                {Number(activeStock.currentPrice ?? activeStock.price) > 0 && (
                  <span
                    className={`inline-flex items-center text-sm font-bold ${
                      isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isPositive ? <TrendingUp className="w-4 h-4 mr-0.5" /> : <TrendingDown className="w-4 h-4 mr-0.5" />}
                    {isPositive ? `+${Number(activeStock.change ?? 0).toFixed(2)}` : Number(activeStock.change ?? 0).toFixed(2)} ({formatPercentage(activeStock.changePercent)})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <DataClassificationBadge
                  classification={Number(activeStock.currentPrice ?? activeStock.price) > 0 ? (activeStock.dataClassification || 'END_OF_DAY') : 'UNAVAILABLE'}
                  delayMinutes={activeStock.delayMinutes}
                  source={activeStock.priceDataSource}
                />
                <Link
                  to={`/stocks/${encodeURIComponent(activeStock.symbol)}?exchange=${encodeURIComponent(activeStock.exchange)}`}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 underline"
                >
                  Open Stock Details
                </Link>
              </div>
            </div>
          </div>

          {/* Period Selector Tabs */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 mr-2">Chart Period:</span>
              {['1D', '1W', '1M', '1Y'].map((period) => (
                <button
                  key={period}
                  onClick={() => setChartPeriod(period)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    chartPeriod === period
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {period}
                </button>
              ))}
            </div>

            <div className="text-[11px] text-slate-400 font-mono hidden sm:block">
              Price Updated: {activeStock.priceLastUpdated ? new Date(activeStock.priceLastUpdated).toLocaleTimeString('en-IN') : 'EOD Close'} IST
            </div>
          </div>

          {/* Recharts Price Area Chart */}
          <StockChart
            data={activeStock.historicalPrices || []}
            symbol={activeStock.symbol}
            color={isPositive ? '#10B981' : '#F43F5E'}
          />

          {/* Detailed Metric Multiples */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Dividend Yield</span>
              <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400 text-sm">
                {Number(activeStock.dividendYield) > 0 ? `${Number(activeStock.dividendYield).toFixed(2)}%` : 'N/A'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">P/E Ratio</span>
              <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
                {activeStock.peRatio || '—'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">52-Week High</span>
              <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
                {Number(activeStock.yearHigh52) > 0 ? formatCurrency(activeStock.yearHigh52) : '—'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">52-Week Low</span>
              <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
                {Number(activeStock.yearLow52) > 0 ? formatCurrency(activeStock.yearLow52) : '—'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Market Cap</span>
              <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
                {activeStock.marketCap || '—'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Volume</span>
              <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
                {(activeStock.volume || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Asset Type Selector (All / Shares / Mutual Funds) */}
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start" role="tablist" aria-label="Asset Type Filter">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'SHARES', label: 'Shares' },
              { id: 'MUTUAL_FUNDS', label: 'Mutual Funds' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={assetType === tab.id}
                onClick={() => {
                  setAssetType(tab.id);
                  setSharesPage(1);
                  setMfPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  assetType === tab.id
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 lg:max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                const val = e.target.value;
                setSearchTerm(val);
                setSharesPage(1);
                setMfPage(1);
                setSearchParams(val ? { search: val } : {});
              }}
              placeholder="Search shares or mutual funds (e.g. HDFC, SBI, Tata, Nifty 50)..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            {(assetType === 'ALL' || assetType === 'SHARES') && (
              <select
                value={exchangeFilter}
                aria-label="Exchange filter"
                onChange={(e) => {
                  setExchangeFilter(e.target.value);
                  setSharesPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              >
                <option value="">All Exchanges (NSE & BSE)</option>
                <option value="NSE">NSE Only</option>
                <option value="BSE">BSE Only</option>
              </select>
            )}
            {(assetType === 'ALL' || assetType === 'MUTUAL_FUNDS') && (
              <select
                value={planFilter}
                aria-label="Mutual fund plan filter"
                onChange={(e) => {
                  setPlanFilter(e.target.value);
                  setMfPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="">All MF Plans</option>
                <option value="Direct">Direct Plan</option>
                <option value="Regular">Regular Plan</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Results Area */}
      {loading ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <table className="w-full">
            <tbody>
              {Array.from({ length: 4 }).map((_, i) => (
                <TableRowSkeleton key={i} columns={4} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Equity Shares Section */}
          {(assetType === 'ALL' || assetType === 'SHARES') && (
            <section className="space-y-4" aria-label="Equity Shares">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Equity Shares (NSE / BSE)
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-xs font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {sharesTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {stocks.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <EmptyState
                    title="No equity shares match your query"
                    description="Try clearing filters or switch to Mutual Funds if you are searching for an index or mutual fund scheme."
                    actionLabel="Reset Search"
                    onAction={() => {
                      setSearchTerm('');
                      setExchangeFilter('');
                      setPlanFilter('');
                      setSharesPage(1);
                      setMfPage(1);
                      setSearchParams({});
                    }}
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {stocks.map((stock) => (
                      <StockCard
                        key={stock._id || stock.instrumentKey || `${stock.exchange}-${stock.symbol}`}
                        stock={{
                          ...stock,
                          price: stock.currentPrice ?? stock.price,
                        }}
                        isWatchlisted={Boolean(stock.instrumentKey && watchlistMap[stock.instrumentKey])}
                        onToggleWatchlist={isAuthenticated ? handleToggleWatchlist : null}
                        onSelect={(stk) => {
                          setSelectedStock(stk);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      />
                    ))}
                  </div>
                  {sharesTotalPages > 1 && (
                    <Pagination
                      currentPage={sharesPage}
                      totalPages={sharesTotalPages}
                      totalItems={sharesTotal}
                      pageSize={pageSize}
                      onPageChange={(p) => {
                        setSharesPage(p);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                </>
              )}
            </section>
          )}

          {/* Mutual Funds Section */}
          {(assetType === 'ALL' || assetType === 'MUTUAL_FUNDS') && (
            <section className="space-y-4" aria-label="Mutual Funds">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Mutual Fund Schemes (AMFI)
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-xs font-mono font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    {mfTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {mutualFunds.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
                  <EmptyState
                    title="No mutual fund schemes found"
                    description={
                      isLiveBackend
                        ? 'No AMFI mutual fund schemes matched your query. Try searching by AMC name (e.g. HDFC, SBI, ICICI, Tata) or scheme code.'
                        : 'Mutual fund schemes require a live backend connection to the AMFI dataset.'
                    }
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {mutualFunds.map((fund) => (
                      <MutualFundCard
                        key={fund._id || fund.schemeCode}
                        fund={fund}
                      />
                    ))}
                  </div>
                  {mfTotalPages > 1 && (
                    <Pagination
                      currentPage={mfPage}
                      totalPages={mfTotalPages}
                      totalItems={mfTotal}
                      pageSize={pageSize}
                      onPageChange={(p) => {
                        setMfPage(p);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
