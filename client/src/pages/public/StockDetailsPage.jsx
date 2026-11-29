import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { 
  ArrowLeft, 
  TrendingUp, 
  TrendingDown, 
  Calendar,
  Bookmark
} from 'lucide-react';
import StockChart from '../../components/stocks/StockChart';
import DividendTable from '../../components/dividends/DividendTable';
import ApiStatusBanner from '../../components/common/ApiStatusBanner';
import DataClassificationBadge from '../../components/common/DataClassificationBadge';
import stockService from '../../services/stockService';
import watchlistService from '../../services/watchlistService';
import personalDividendService from '../../services/personalDividendService';
import { subscribeToPriceStream } from '../../services/priceStreamService';
import { useAuth } from '../../context/AuthContext';
import { DEMO_STOCKS, DEMO_DIVIDENDS } from '../../data/demoData';
import { formatStockPrice, formatCurrency, formatPercentage, formatOptionalDate } from '../../utils/formatters';

export default function StockDetailsPage() {
  const { symbol = 'TCS' } = useParams();
  const [searchParams] = useSearchParams();
  const exchangeParam = searchParams.get('exchange') || '';
  const { isAuthenticated } = useAuth();

  const [stock, setStock] = useState(null);
  const [publishedDividends, setPublishedDividends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [backendError, setBackendError] = useState(null);
  const [watchlistId, setWatchlistId] = useState(null);
  const [personalEvents, setPersonalEvents] = useState([]);

  const fetchStockDetails = async () => {
    setLoading(true);
    setBackendError(null);

    try {
      const res = await stockService.getStockBySymbol(symbol, exchangeParam);
      if (res?.success && res.data) {
        setStock(res.data);
        setPublishedDividends(res.data.publishedDividends || []);
        setIsLiveBackend(true);
      } else {
        throw new Error('Stock not found');
      }
    } catch (err) {
      console.warn(`[StockDetails] Backend error for ${symbol}:`, err.message);
      setIsLiveBackend(false);
      setBackendError(err.message || 'Server connection refused');
      if (!err?.status || err.status >= 500) {
        applyDemoStock();
      }
    } finally {
      setLoading(false);
    }
  };

  const applyDemoStock = () => {
    const demo = DEMO_STOCKS.find((s) => s.symbol.toUpperCase() === symbol.toUpperCase()) || DEMO_STOCKS[0];
    setStock(demo);
    const divs = DEMO_DIVIDENDS.filter((d) => d.symbol.toUpperCase() === demo.symbol.toUpperCase());
    setPublishedDividends(divs);
  };

  useEffect(() => {
    if (!isAuthenticated || !stock?.isin) {
      setPersonalEvents([]);
      return;
    }
    personalDividendService
      .getPersonalCalendar({ isin: stock.isin, limit: 25 })
      .then((res) => setPersonalEvents(res?.data || []))
      .catch(() => setPersonalEvents([]));
  }, [isAuthenticated, stock?.isin]);

  useEffect(() => {
    fetchStockDetails();
  }, [symbol, exchangeParam]);

  useEffect(() => {
    if (!isAuthenticated || !stock?.isin) {
      setPersonalEvents([]);
      return;
    }
    personalDividendService
      .getPersonalCalendar({ isin: stock.isin, limit: 25 })
      .then((res) => setPersonalEvents(res?.data || []))
      .catch(() => setPersonalEvents([]));
  }, [isAuthenticated, stock?.isin]);

  useEffect(() => {
    if (!isAuthenticated || !stock?.instrumentKey) return;
    watchlistService.getWatchlist().then((res) => {
      const found = (res?.data || []).find((w) => w.instrumentKey === stock.instrumentKey);
      setWatchlistId(found?.watchlistId || null);
    }).catch(() => {});
  }, [isAuthenticated, stock?.instrumentKey]);

  useEffect(() => {
    if (!isAuthenticated || !stock?.isin) {
      setPersonalEvents([]);
      return;
    }
    personalDividendService
      .getPersonalCalendar({ isin: stock.isin, limit: 25 })
      .then((res) => setPersonalEvents(res?.data || []))
      .catch(() => setPersonalEvents([]));
  }, [isAuthenticated, stock?.isin]);

  useEffect(() => {
    if (!isAuthenticated || !stock?.instrumentKey) return undefined;
    return subscribeToPriceStream([stock.instrumentKey], {
      onPrice: (tick) => {
        if (tick?.instrumentKey === stock.instrumentKey) {
          setStock((prev) => ({
            ...prev,
            currentPrice: tick.currentPrice,
            change: tick.change,
            changePercent: tick.changePercent,
            previousClose: tick.previousClose,
            volume: tick.volume ?? prev?.volume,
            priceDataSource: tick.dataSource,
            priceLastUpdated: tick.retrievedAt,
            dataClassification: tick.dataClassification,
            isStreaming: Boolean(tick.isStreaming),
            priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
          }));
        }
      },
    });
  }, [isAuthenticated, stock?.instrumentKey]);

  const handleToggleWatchlist = async () => {
    if (!isAuthenticated || !stock?.instrumentKey) return;
    if (watchlistId) {
      await watchlistService.removeFromWatchlist(watchlistId);
      setWatchlistId(null);
    } else {
      const res = await watchlistService.addToWatchlist({
        stockId: stock._id,
        symbol: stock.symbol,
        exchange: stock.exchange,
        instrumentKey: stock.instrumentKey,
      });
      setWatchlistId(res?.data?._id || 'added');
    }
  };

  const activeStock = stock;
  if (!activeStock) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        {loading ? 'Loading stock details...' : (backendError || 'Stock not found.')}
      </div>
    );
  }
  const priceVal = activeStock.currentPrice ?? activeStock.price;
  const hasPrice = Number(priceVal) > 0 && activeStock.dataClassification !== 'UNAVAILABLE';
  const isPositive = (activeStock.change ?? 0) >= 0;

  return (
    <div className="space-y-6">
      <Link
        to="/stocks"
        className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Stock Directory
      </Link>

      <ApiStatusBanner
        isLive={isLiveBackend}
        error={backendError}
        onRetry={fetchStockDetails}
      />

      {/* Stock Overview Header Banner */}
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                {activeStock.name}
              </h1>
              <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                {activeStock.symbol} • {activeStock.exchange}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              ISIN: <strong className="font-mono text-slate-700 dark:text-slate-300">{activeStock.isin || '—'}</strong> •{' '}
              Source: {activeStock.priceDataSource || 'Upstox Quote'} ({activeStock.priceSourceType || 'REST_SNAPSHOT'})
              {activeStock.priceLastUpdated ? ` • Updated ${new Date(activeStock.priceLastUpdated).toLocaleTimeString('en-IN')}` : ''}
            </p>
            {isAuthenticated && activeStock.instrumentKey && (
              <button
                type="button"
                onClick={handleToggleWatchlist}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Bookmark className={`w-3.5 h-3.5 ${watchlistId ? 'fill-amber-500 text-amber-500' : 'text-slate-400'}`} />
                {watchlistId ? 'In Watchlist (Remove)' : 'Add to Watchlist'}
              </button>
            )}
          </div>

          <div className="text-right self-start sm:self-auto flex flex-col items-end gap-1">
            <span className="text-3xl font-extrabold font-mono text-slate-900 dark:text-white block">
              {formatStockPrice(priceVal)}
            </span>
            <div className="flex items-center gap-2">
              {hasPrice && (
                <span
                  className={`inline-flex items-center text-xs font-bold ${
                    isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isPositive ? <TrendingUp className="w-3.5 h-3.5 mr-0.5" /> : <TrendingDown className="w-3.5 h-3.5 mr-0.5" />}
                  {isPositive ? `+${Number(activeStock.change ?? 0).toFixed(2)}` : Number(activeStock.change ?? 0).toFixed(2)} ({formatPercentage(activeStock.changePercent)})
                </span>
              )}
              <DataClassificationBadge
                classification={hasPrice ? (activeStock.dataClassification || 'END_OF_DAY') : 'UNAVAILABLE'}
                delayMinutes={activeStock.delayMinutes}
                source={activeStock.priceDataSource}
              />
            </div>
          </div>
        </div>

        {/* Chart */}
        <StockChart
          data={activeStock.historicalPrices || []}
          symbol={activeStock.symbol}
          color={isPositive ? '#10B981' : '#F43F5E'}
        />

        {/* Financial Multiples */}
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
            <span className="text-slate-400 block text-[10px]">Trading Volume</span>
            <span className="font-bold font-mono text-slate-800 dark:text-slate-200 text-sm">
              {(activeStock.volume || 0).toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </div>

      {/* Dividend Corporate Actions History */}
      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Calendar className="w-5 h-5 text-emerald-500" />
          Verified Published Corporate Actions for {activeStock.symbol}
        </h2>
        <DividendTable
          dividends={publishedDividends}
          loading={loading}
          sortBy="exDividendDate"
          sortOrder="desc"
          onSort={() => {}}
        />
      </div>

      {/* Private Upstox Corporate Actions (Signed-in Users) */}
      {isAuthenticated && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Personal Upstox-Detected Corporate Actions ({activeStock.isin || activeStock.symbol})
            </h2>
            <Link
              to="/personal-calendar"
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Open Personal Calendar
            </Link>
          </div>
          {personalEvents.length === 0 ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500">
              No private Upstox-detected corporate actions recorded yet for {activeStock.isin || activeStock.symbol}.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
              <table className="w-full text-left text-xs text-slate-600 dark:text-slate-400">
                <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase font-semibold text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">DPS</th>
                    <th className="px-4 py-3">Announced</th>
                    <th className="px-4 py-3">Ex-Date</th>
                    <th className="px-4 py-3">Record Date</th>
                    <th className="px-4 py-3">Payment Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {personalEvents.map((ev) => (
                    <tr key={ev._id}>
                      <td className="px-4 py-3 font-semibold">{ev.dividendType}</td>
                      <td className="px-4 py-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {ev.dividendAmount != null ? formatCurrency(ev.dividendAmount) : 'Not announced'}
                      </td>
                      <td className="px-4 py-3 font-mono">{formatOptionalDate(ev.announcementDate, 'Not announced')}</td>
                      <td className="px-4 py-3 font-semibold">{formatOptionalDate(ev.exDate, 'Not provided')}</td>
                      <td className="px-4 py-3 font-mono">{formatOptionalDate(ev.recordDate, 'Not announced')}</td>
                      <td className="px-4 py-3 font-mono">{formatOptionalDate(ev.paymentDate, 'Not announced')}</td>
                      <td className="px-4 py-3">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          {ev.source} • {ev.verificationStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/personal-calendar?eventId=${ev._id}`}
                          className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                        >
                          Inspect / Verify
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
