import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  TrendingUp, 
  Calendar, 
  Calculator, 
  BarChart3, 
  ArrowUpRight, 
  ShieldAlert, 
  Clock, 
  Percent, 
  Building2, 
  Layers, 
  RefreshCw 
} from 'lucide-react';
import MarketStatusBadge from '../../components/common/MarketStatusBadge';
import IndexTickerCard from '../../components/common/IndexTickerCard';
import DividendTable from '../../components/dividends/DividendTable';
import ApiStatusBanner from '../../components/common/ApiStatusBanner';
import { CardSkeleton } from '../../components/common/LoadingSkeleton';
import dividendService from '../../services/dividendService';
import stockService from '../../services/stockService';
import { subscribeToPriceStream } from '../../services/priceStreamService';
import { useAuth } from '../../context/AuthContext';
import { 
  DEMO_MARKET_INDICES, 
  DEMO_DIVIDENDS 
} from '../../data/demoData';
import { formatStockPrice, formatPercentage } from '../../utils/formatters';

export default function HomePage() {
  const { isAuthenticated } = useAuth();
  const [stats, setStats] = useState(null);
  const [indices, setIndices] = useState(null);
  const [upcomingDividends, setUpcomingDividends] = useState([]);
  const [topYieldDividends, setTopYieldDividends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [backendError, setBackendError] = useState(null);

  const OFFLINE_UNAVAILABLE_INDICES = {
    nifty50: { name: 'NIFTY 50', exchange: 'NSE', dataClassification: 'UNAVAILABLE', value: 0 },
    sensex: { name: 'SENSEX', exchange: 'BSE', dataClassification: 'UNAVAILABLE', value: 0 },
  };

  const fetchDashboardData = async () => {
    setLoading(true);
    setBackendError(null);

    try {
      // Attempt fetching from backend (settled individually so offline cached stats/dividends aren't discarded when live indices fail)
      const [statsResult, indicesResult, upcomingResult] = await Promise.allSettled([
        dividendService.getDashboardStats(),
        stockService.getMarketIndices(),
        dividendService.getUpcomingDividends(5),
      ]);

      const statsRes = statsResult.status === 'fulfilled' ? statsResult.value : null;
      const indicesRes = indicesResult.status === 'fulfilled' ? indicesResult.value : null;
      const upcomingRes = upcomingResult.status === 'fulfilled' ? upcomingResult.value : null;

      if (!statsRes?.success && !upcomingRes?.success) {
        const firstErr =
          statsResult.reason || upcomingResult.reason || indicesResult.reason || new Error('Backend unavailable');
        throw firstErr;
      }

      const offlineNow =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        Boolean(statsRes?.__offlineMeta?.fromCache || upcomingRes?.__offlineMeta?.fromCache);

      if (statsRes?.success && statsRes.data) {
        setStats(statsRes.data);
      }

      if (offlineNow) {
        setIndices(OFFLINE_UNAVAILABLE_INDICES);
        setIsOfflineCached(true);
        setIsLiveBackend(false);
        setLastUpdatedAt(statsRes?.__offlineMeta?.cachedAt || upcomingRes?.__offlineMeta?.cachedAt || null);
      } else {
        setIsOfflineCached(false);
        setLastUpdatedAt(null);
        setIsLiveBackend(Boolean(statsRes?.success));
        if (indicesRes?.success && indicesRes.data) {
          setIndices(indicesRes.data);
        }
      }

      if (upcomingRes?.success && Array.isArray(upcomingRes.data)) {
        const rows = offlineNow
          ? upcomingRes.data.map((d) => ({ ...d, currentPrice: 0 }))
          : upcomingRes.data;
        setUpcomingDividends(rows);
        setTopYieldDividends(
          [...rows]
            .filter((d) => Number(d.currentPrice) > 0 && Number(d.dividendYield) > 0)
            .sort((a, b) => b.dividendYield - a.dividendYield)
            .slice(0, 4)
        );
      }
    } catch (err) {
      console.warn('[Dashboard] Could not fetch from backend API. Using local demonstration preview:', err.message);
      setIsLiveBackend(false);
      setIsOfflineCached(false);
      setLastUpdatedAt(null);
      setBackendError(err.message || 'Server connection refused (Port 5000)');

      // Fallback to explicit demo dataset ONLY when backend is offline
      const upcoming = DEMO_DIVIDENDS.filter(d => d.status === 'Upcoming');
      setIndices(DEMO_MARKET_INDICES);
      setUpcomingDividends(upcoming.slice(0, 5));
      setTopYieldDividends([...upcoming].sort((a, b) => b.dividendYield - a.dividendYield).slice(0, 4));
      setStats({
        totalAnnouncements: DEMO_DIVIDENDS.length,
        upcomingCount: upcoming.length,
        announcedThisMonth: DEMO_DIVIDENDS.filter(d => d.announcementDate.startsWith('2026-11')).length,
        highestYield: Math.max(...DEMO_DIVIDENDS.map(d => d.dividendYield)),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
    const timer = setInterval(() => {
      stockService.getMarketIndices().then((res) => {
        if (res?.success && res.data) setIndices(res.data);
      }).catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    return subscribeToPriceStream(['NSE_INDEX|Nifty 50', 'BSE_INDEX|SENSEX'], {
      onPrice: (tick) => {
        if (!tick?.instrumentKey) return;
        setIndices((prev) => {
          const base = prev || {};
          if (tick.instrumentKey === 'NSE_INDEX|Nifty 50') {
            return {
              ...base,
              nifty50: {
                ...(base.nifty50 || { symbol: '^NSEI', name: 'NIFTY 50', exchange: 'NSE' }),
                value: tick.currentPrice,
                open: tick.open || base.nifty50?.open,
                dayHigh: tick.high || base.nifty50?.dayHigh,
                dayLow: tick.low || base.nifty50?.dayLow,
                previousClose: tick.previousClose || base.nifty50?.previousClose,
                change: tick.change,
                changePercent: tick.changePercent,
                dataClassification: tick.dataClassification,
                dataSource: tick.dataSource,
                isStreaming: Boolean(tick.isStreaming),
                priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                retrievedAt: tick.retrievedAt,
              },
            };
          }
          if (tick.instrumentKey === 'BSE_INDEX|SENSEX') {
            return {
              ...base,
              sensex: {
                ...(base.sensex || { symbol: '^BSESN', name: 'SENSEX', exchange: 'BSE' }),
                value: tick.currentPrice,
                open: tick.open || base.sensex?.open,
                dayHigh: tick.high || base.sensex?.dayHigh,
                dayLow: tick.low || base.sensex?.dayLow,
                previousClose: tick.previousClose || base.sensex?.previousClose,
                change: tick.change,
                changePercent: tick.changePercent,
                dataClassification: tick.dataClassification,
                dataSource: tick.dataSource,
                isStreaming: Boolean(tick.isStreaming),
                priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                retrievedAt: tick.retrievedAt,
              },
            };
          }
          return base;
        });
      },
    });
  }, [isAuthenticated]);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Top Banner / Market Status Bar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Indian Stock Market <span className="text-emerald-600 dark:text-emerald-400">Dividend Dashboard</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Live corporate actions, upcoming ex-dividend declarations, yields, and analytics for NSE & BSE equities.
            </p>
          </div>

          <div className="self-start sm:self-auto">
            {isOfflineCached ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                <ShieldAlert className="w-3.5 h-3.5" />
                CACHED OFFLINE SNAPSHOT
              </span>
            ) : isLiveBackend ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                LIVE DATABASE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
                <ShieldAlert className="w-3.5 h-3.5" />
                DEMO PREVIEW MODE
              </span>
            )}
          </div>
        </div>

        {/* API Connection Banner */}
        <ApiStatusBanner
          isLive={isLiveBackend}
          isOfflineCached={isOfflineCached}
          lastUpdatedAt={lastUpdatedAt}
          error={backendError}
          onRetry={fetchDashboardData}
        />

        <MarketStatusBadge />
      </div>

      {/* Benchmark Indices (NIFTY 50 and SENSEX) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <IndexTickerCard indexData={indices?.nifty50} />
        <IndexTickerCard indexData={indices?.sensex} />
      </div>

      {/* 4 Summary Stat Cards */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-1 text-slate-500 mb-1.5 sm:mb-2">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                Listed Stocks
              </span>
              <Building2 className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
              {stats?.totalListedStocks ? stats.totalListedStocks.toLocaleString('en-IN') : (stats?.totalAnnouncements ?? 0)}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-snug">
              {stats?.totalAnnouncements ?? 0} verified dividend(s)
            </p>
          </div>

          <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-1 text-slate-500 mb-1.5 sm:mb-2">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                Upcoming Ex-Dates
              </span>
              <Calendar className="w-4 h-4 text-teal-500 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono text-teal-600 dark:text-teal-400">
              {stats?.upcomingCount ?? 0}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-snug">Upcoming settlements</p>
          </div>

          <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-1 text-slate-500 mb-1.5 sm:mb-2">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                This Month
              </span>
              <Layers className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono text-indigo-600 dark:text-indigo-400">
              {stats?.announcedThisMonth ?? 0}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-snug">New Board declarations</p>
          </div>

          <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center justify-between gap-1 text-slate-500 mb-1.5 sm:mb-2">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
                Peak Yield
              </span>
              <Percent className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
              {stats?.highestYield ? `${Number(stats.highestYield).toFixed(2)}%` : '0.00%'}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 leading-snug">Top yielding stock</p>
          </div>
        </div>
      )}

      {/* Highest Dividend Yield Spotlight */}
      <div className="space-y-4">
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Percent className="w-5 h-5 text-emerald-500 shrink-0" />
              Highest Dividend-Paying Stocks
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Published equities offering the highest annual yield relative to stock price.
            </p>
          </div>
          <Link
            to="/upcoming-dividends"
            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 shrink-0 min-h-[36px] px-1"
          >
            <span>View All</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {topYieldDividends.length === 0 ? (
            <div className="col-span-full p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              No verified published upcoming dividend yields available yet. Synthetic/demo yields are excluded. Check{' '}
              <Link to="/personal-calendar" className="text-emerald-600 dark:text-emerald-400 font-semibold underline">
                Personal Calendar
              </Link>{' '}
              for Upstox-reported corporate actions pending official verification.
            </div>
          ) : (
            topYieldDividends.map((item) => (
              <div
                key={item._id || item.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-emerald-500/50 transition group"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <span className="font-bold text-base text-slate-900 dark:text-white group-hover:text-emerald-500 transition-colors">
                      {item.stockSymbol || item.symbol}
                    </span>
                    <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {item.exchange}
                    </span>
                    <p className="text-xs text-slate-400 truncate max-w-[150px] mt-0.5">{item.companyName}</p>
                  </div>
                  <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">
                    {Number(item.dividendYield).toFixed(2)}%
                  </span>
                </div>

                <div className="space-y-1 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Stock Price:</span>
                    <span className="font-mono font-semibold">{formatStockPrice(item.currentPrice)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Dividend / Share:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{Number(item.dividendPerShare || 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Ex-Dividend Date:</span>
                    <span className="font-semibold">
                      {new Date(item.exDividendDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Upcoming Ex-Dividend Events Table Preview */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-emerald-500" />
              Upcoming Ex-Dividend Settlement Schedule
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only officially published declarations appear below (Unpublished drafts are strictly suppressed).
            </p>
          </div>
          <Link
            to="/upcoming-dividends"
            className="text-xs font-semibold min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition self-start sm:self-auto flex items-center gap-1.5 shadow-sm"
          >
            <span>Complete Dividend Schedule</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <DividendTable
          dividends={upcomingDividends}
          loading={loading}
          sortBy="exDividendDate"
          sortOrder="asc"
          onSort={() => {}}
        />
      </div>
    </div>
  );
}
