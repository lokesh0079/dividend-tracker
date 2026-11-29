import React from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, TrendingDown, ArrowRight, Bookmark } from 'lucide-react';
import { formatStockPrice, formatCurrency, formatPercentage } from '../../utils/formatters';
import DataClassificationBadge from '../common/DataClassificationBadge';

export default function StockCard({ stock, onSelect, isWatchlisted = false, onToggleWatchlist = null }) {
  const isPositive = (stock.change ?? 0) >= 0;
  const priceVal = stock.price ?? stock.currentPrice;
  const hasPrice = Number(priceVal) > 0 && stock.dataClassification !== 'UNAVAILABLE';

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-emerald-500/50 dark:hover:border-emerald-500/50 transition duration-200 flex flex-col justify-between">
      <div>
        {/* Top Header */}
        <div className="flex items-start justify-between mb-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-lg text-slate-900 dark:text-white">
                {stock.symbol}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                  stock.exchange === 'NSE'
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                }`}
              >
                {stock.exchange}
              </span>
              {stock.isDemo && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500">
                  DEMO
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 truncate max-w-[210px] mt-0.5">
              {stock.name}
            </p>
            {stock.isin && (
              <span className="text-[10px] font-mono text-slate-400 block">
                ISIN: {stock.isin}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onToggleWatchlist && (
              <button
                type="button"
                onClick={() => onToggleWatchlist(stock)}
                title={isWatchlisted ? 'Remove from Watchlist' : 'Add to Watchlist'}
                className={`p-1.5 rounded-lg border transition ${
                  isWatchlisted
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 text-amber-600 dark:text-amber-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isWatchlisted ? 'fill-current' : ''}`} />
              </button>
            )}
            {hasPrice && (
              <span
                className={`inline-flex items-center text-xs font-bold px-2 py-0.5 rounded-md ${
                  isPositive
                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50'
                    : 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50'
                }`}
              >
                {isPositive ? <TrendingUp className="w-3.5 h-3.5 mr-0.5" /> : <TrendingDown className="w-3.5 h-3.5 mr-0.5" />}
                {formatPercentage(stock.changePercent)}
              </span>
            )}
          </div>
        </div>

        {/* Current Price */}
        <div className="my-3 flex items-center justify-between gap-2">
          <div>
            <span className="text-2xl font-bold font-mono text-slate-900 dark:text-white">
              {formatStockPrice(priceVal)}
            </span>
            {hasPrice && (
              <span className="text-[11px] text-slate-400 ml-2 font-mono">
                {isPositive ? `+${Number(stock.change ?? 0).toFixed(2)}` : Number(stock.change ?? 0).toFixed(2)}
              </span>
            )}
            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
              {hasPrice ? (stock.priceSourceType || (stock.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT')) : 'UNAVAILABLE'}
              {hasPrice && stock.priceLastUpdated ? ` • ${new Date(stock.priceLastUpdated).toLocaleTimeString('en-IN')}` : ''}
            </div>
          </div>
          <DataClassificationBadge
            classification={hasPrice ? (stock.dataClassification || (stock.isDemo ? 'DEMO' : 'END_OF_DAY')) : 'UNAVAILABLE'}
            delayMinutes={stock.delayMinutes}
            source={stock.priceDataSource}
          />
        </div>

        {/* Financial Multiples Grid */}
        <div className="grid grid-cols-2 gap-2 py-3 border-t border-b border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 text-[10px] block">Dividend Yield</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
              {Number(stock.dividendYield) > 0 ? `${Number(stock.dividendYield).toFixed(2)}%` : 'N/A'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">P/E Ratio</span>
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {stock.peRatio || '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">52W High</span>
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {Number(stock.yearHigh52) > 0 ? formatCurrency(stock.yearHigh52) : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">52W Low</span>
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {Number(stock.yearLow52) > 0 ? formatCurrency(stock.yearLow52) : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Action footer */}
      <div className="mt-4 pt-1 flex items-center justify-between gap-2">
        <Link
          to={`/stocks/${encodeURIComponent(stock.symbol)}?exchange=${encodeURIComponent(stock.exchange)}`}
          className="text-[11px] font-semibold text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 underline"
        >
          Details
        </Link>
        <button
          onClick={() => onSelect(stock)}
          type="button"
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 transition"
        >
          <span>View Chart</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
