import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Plus, Trash2, RefreshCw } from 'lucide-react';
import watchlistService from '../../services/watchlistService';
import stockService from '../../services/stockService';
import { subscribeToPriceStream } from '../../services/priceStreamService';
import { formatStockPrice, formatPercentage } from '../../utils/formatters';
import DataClassificationBadge from '../common/DataClassificationBadge';

export default function WatchlistPanel({ isAuthenticated }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState([]);
  const [addingKey, setAddingKey] = useState('');

  const loadWatchlist = async () => {
    if (!isAuthenticated) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await watchlistService.getWatchlist();
      setItems(res?.data || []);
    } catch (err) {
      setError(err?.message || 'Failed to load watchlist.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWatchlist();
  }, [isAuthenticated]);

  const watchKeys = useMemo(
    () => items.map((w) => w.instrumentKey).filter(Boolean),
    [items]
  );

  useEffect(() => {
    if (!isAuthenticated || watchKeys.length === 0) return undefined;
    return subscribeToPriceStream(watchKeys, {
      onPrice: (tick) => {
        if (!tick?.instrumentKey) return;
        setItems((prev) =>
          prev.map((w) =>
            w.instrumentKey === tick.instrumentKey
              ? {
                  ...w,
                  currentPrice: tick.currentPrice,
                  change: tick.change,
                  changePercent: tick.changePercent,
                  priceDataSource: tick.dataSource,
                  priceLastUpdated: tick.retrievedAt,
                  dataClassification: tick.dataClassification,
                  isStreaming: Boolean(tick.isStreaming),
                  priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                }
              : w
          )
        );
      },
    });
  }, [isAuthenticated, watchKeys]);

  const handleSearchStocks = async (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchMatches([]);
      return;
    }
    try {
      const res = await stockService.getStocks({ search: q, limit: 8 });
      setSearchMatches(res?.data || []);
    } catch (err) {
      setError(err?.message || 'Stock search failed.');
    }
  };

  const handleAdd = async (stock) => {
    setError('');
    setAddingKey(stock.instrumentKey || stock._id);
    try {
      await watchlistService.addToWatchlist({
        stockId: stock._id,
        symbol: stock.symbol,
        exchange: stock.exchange,
        instrumentKey: stock.instrumentKey,
      });
      setSearchMatches([]);
      setSearchQuery('');
      await loadWatchlist();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Could not add to watchlist.');
    } finally {
      setAddingKey('');
    }
  };

  const handleRemove = async (watchlistId) => {
    setError('');
    try {
      await watchlistService.removeFromWatchlist(watchlistId);
      setItems((prev) => prev.filter((w) => w.watchlistId !== watchlistId));
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Could not remove from watchlist.');
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-amber-500" />
            Private Stock Watchlist
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Watchlisted stocks are prioritized for live WebSocket price streaming and automatic Upstox corporate-action dividend discovery.
          </p>
        </div>
        <button
          type="button"
          onClick={loadWatchlist}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Prices
        </button>
      </div>

      {/* Add to Watchlist quick search */}
      <form onSubmit={handleSearchStocks} className="flex gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search NSE/BSE stock or ISIN to watch (e.g. INFY, RELIANCE)..."
          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
        >
          Find Stock
        </button>
      </form>

      {searchMatches.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
          {searchMatches.map((s) => (
            <div key={s._id || s.instrumentKey} className="flex items-center justify-between px-3 py-2 text-xs">
              <div>
                <span className="font-bold text-slate-900 dark:text-white">{s.symbol}</span>
                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono">
                  {s.exchange}
                </span>
                <span className="ml-2 text-slate-500">{s.name}</span>
                {s.isin && <span className="ml-2 text-[10px] font-mono text-slate-400">{s.isin}</span>}
              </div>
              <button
                type="button"
                disabled={addingKey === (s.instrumentKey || s._id)}
                onClick={() => handleAdd(s)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold"
              >
                <Plus className="w-3 h-3" />
                Watch
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="text-xs text-rose-600 dark:text-rose-400">{error}</div>
      )}

      {items.length === 0 ? (
        <div className="text-xs text-slate-500 py-4 text-center">
          No instruments in your watchlist yet. Search above or click the bookmark icon on any stock card.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Instrument</th>
                <th className="px-3 py-2 text-left">Price</th>
                <th className="px-3 py-2 text-left">Change</th>
                <th className="px-3 py-2 text-left">Source / Mode</th>
                <th className="px-3 py-2 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((w) => {
                const hasPrice = Number(w.currentPrice) > 0 && w.dataClassification !== 'UNAVAILABLE';
                return (
                  <tr key={w.watchlistId}>
                    <td className="px-3 py-2.5">
                      <Link
                        to={`/stocks/${encodeURIComponent(w.symbol)}?exchange=${encodeURIComponent(w.exchange)}`}
                        className="font-bold text-slate-900 dark:text-white hover:text-emerald-600 underline"
                      >
                        {w.symbol} • {w.exchange}
                      </Link>
                      <div className="text-[11px] text-slate-400">{w.name} ({w.isin})</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900 dark:text-white">
                      {formatStockPrice(w.currentPrice)}
                    </td>
                    <td className={`px-3 py-2.5 font-mono font-semibold ${(w.change ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {hasPrice ? formatPercentage(w.changePercent) : '—'}
                    </td>
                    <td className="px-3 py-2.5 space-y-0.5">
                      <DataClassificationBadge
                        classification={hasPrice ? (w.dataClassification || 'REST_SNAPSHOT') : 'UNAVAILABLE'}
                        source={w.priceDataSource}
                      />
                      <div className="text-[10px] text-slate-400 font-mono">
                        {w.priceSourceType || 'REST_SNAPSHOT'}
                        {w.priceLastUpdated ? ` • ${new Date(w.priceLastUpdated).toLocaleTimeString('en-IN')}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemove(w.watchlistId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                        title="Remove from watchlist"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
