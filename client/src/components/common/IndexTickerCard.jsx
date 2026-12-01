import React from 'react';
import { TrendingUp, TrendingDown, ShieldAlert } from 'lucide-react';
import { formatCurrency, formatPercentage } from '../../utils/formatters';
import DataClassificationBadge from './DataClassificationBadge';

export default function IndexTickerCard({ indexData }) {
  if (!indexData) {
    return (
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm animate-pulse h-36" />
    );
  }

  const {
    name,
    exchange,
    value,
    change,
    changePercent,
    dayHigh,
    dayLow,
    previousClose,
    isDemo,
    dataClassification = 'UNAVAILABLE',
    dataSource,
    priceSourceType,
    isStreaming,
    retrievedAt,
    staleWarning,
    errorMessage,
  } = indexData;

  const hasValidPrice = Number(value) > 0 && dataClassification !== 'UNAVAILABLE';
  const isPositive = (change ?? 0) >= 0;

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition">
      <div className="flex flex-wrap items-center justify-between mb-3 gap-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="text-base font-bold text-slate-900 dark:text-white">{name}</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
            {exchange}
          </span>
          {priceSourceType && hasValidPrice && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
              {isStreaming ? 'WEBSOCKET_STREAM' : priceSourceType}
            </span>
          )}
        </div>
        <DataClassificationBadge
          classification={hasValidPrice ? (dataClassification || (isDemo ? 'DEMO' : 'END_OF_DAY')) : 'UNAVAILABLE'}
          source={dataSource}
        />
      </div>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-4">
        <span className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-white">
          {hasValidPrice
            ? Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : 'Unavailable'}
        </span>
        {hasValidPrice && (
          <span
            className={`inline-flex items-center text-xs sm:text-sm font-bold ${
              isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {isPositive ? <TrendingUp className="w-4 h-4 mr-0.5" /> : <TrendingDown className="w-4 h-4 mr-0.5" />}
            {isPositive ? `+${Number(change ?? 0).toFixed(2)}` : Number(change ?? 0).toFixed(2)} ({formatPercentage(changePercent ?? 0)})
          </span>
        )}
      </div>

      {/* Intraday Range Indicator */}
      <div className="space-y-1.5 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-[11px]">
          <span>Day Range</span>
          <span className="font-mono text-slate-700 dark:text-slate-300">
            {hasValidPrice && dayLow > 0 ? `${Number(dayLow).toLocaleString('en-IN')} — ${Number(dayHigh).toLocaleString('en-IN')}` : '—'}
          </span>
        </div>
        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-emerald-500 h-full rounded-full"
            style={{
              width: hasValidPrice && dayHigh > dayLow
                ? `${Math.min(100, Math.max(5, (((value || 0) - (dayLow || 0)) / ((dayHigh || 1) - (dayLow || 0) || 1)) * 100))}%`
                : '0%',
            }}
          />
        </div>
        <div className="flex justify-between text-[10px] text-slate-400 pt-0.5 gap-2">
          <span>Prev Close: {hasValidPrice && previousClose > 0 ? Number(previousClose).toLocaleString('en-IN') : '—'}</span>
          <span className="truncate" title={staleWarning || errorMessage || dataSource}>
            {dataSource || 'Indian Benchmark'} {retrievedAt ? `• ${new Date(retrievedAt).toLocaleTimeString('en-IN')}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
