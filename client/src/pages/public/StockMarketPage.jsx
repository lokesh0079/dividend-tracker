import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { 
  BarChart3, 
  Search, 
  TrendingUp, 
  TrendingDown, 
} from 'lucide-react';
import StockCard from '../../components/stocks/StockCard';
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
  const [exchangeFilter, setExchangeFilter] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 18;
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [stocks, setStocks] = useState([]);
  const [selectedStock, setSelectedStock] = useState(null);
  const [chartPeriod, setChartPeriod] = useState('1M');
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [backendError, setBackendError] = useState(null);
  const [watchlistMap, setWatchlistMap] = useState({});

  useEffect(() => {
    const paramQ = searchParams.get('search') || '';
    if (paramQ !== searchTerm) {
      setSearchTerm(paramQ);
      setCurrentPage(1);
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
      const res = await stockService.getStocks({
        search: searchTerm,
        exchange: exchangeFilter,
        page: currentPage,
        limit: pageSize,
      });

      if (res?.success && Array.isArray(res.data)) {
        setStocks(res.data);
        setTotalItems(res.pagination?.total ?? res.data.length);
        setTotalPages(res.pagination?.pages ?? 1);
        setSelectedStock(res.data[0] || null);
        setIsLiveBackend(true);
      } else {
        throw new Error('Unexpected response from stock directory API');
      }
    } catch (err) {
      console.warn('[Stocks] Backend offline. Using demo stock list:', err.message);
      setIsLiveBackend(false);
      setBackendError(err.message || 'Server connection refused');
      applyDemoStocks();
    } finally {
      setLoading(false);
    }
  };

  const applyDemoStocks = () => {
    let filtered = [...DEMO_STOCKS];
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter(s => s.name.toLowerCase().includes(q) || s.symbol.toLowerCase().includes(q));
    }
    if (exchangeFilter) {
      filtered = filtered.filter(s => s.exchange === exchangeFilter);
    }
    setStocks(filtered);
    setTotalItems(filtered.length);
    setTotalPages(1);
    setSelectedStock(filtered[0] || null);
  };

  useEffect(() => {
    fetchStocks();
  }, [searchTerm, exchangeFilter, currentPage]);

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
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              const val = e.target.value;
              setSearchTerm(val);
              setCurrentPage(1);
              setSearchParams(val ? { search: val } : {});
            }}
            placeholder="Search by company name, symbol, or ISIN (e.g. TCS, INE467B01029)..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
          <span className="text-xs text-slate-500 font-mono">
            {totalItems.toLocaleString('en-IN')} instruments
          </span>
          <select
            value={exchangeFilter}
            onChange={(e) => {
              setExchangeFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="">All Exchanges (NSE & BSE)</option>
            <option value="NSE">NSE Only</option>
            <option value="BSE">BSE Only</option>
          </select>
        </div>
      </div>

      {/* Stock Cards Grid */}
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
      ) : stocks.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <EmptyState
            title="No stocks match your query"
            description="Clear your search terms or select 'All Exchanges' to browse all NSE & BSE instruments."
            actionLabel="Reset Search"
            onAction={() => {
              setSearchTerm('');
              setExchangeFilter('');
              setCurrentPage(1);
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
          {totalPages > 1 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={(p) => {
                setCurrentPage(p);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
