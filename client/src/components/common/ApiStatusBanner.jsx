import React from 'react';
import { AlertTriangle, RefreshCw, CheckCircle2, WifiOff } from 'lucide-react';

function formatCachedTimestamp(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ApiStatusBanner({
  isLive = false,
  isOfflineCached = false,
  lastUpdatedAt = null,
  error = null,
  onRetry,
}) {
  if (isOfflineCached) {
    const formattedTime = formatCachedTimestamp(lastUpdatedAt);
    return (
      <div
        role="status"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200"
      >
        <div className="flex items-start sm:items-center gap-2">
          <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <span>
              <strong>Offline Cached Snapshot:</strong> Showing previously cached public data, which may be outdated.
            </span>
            <span className="block text-[11px] text-amber-700 dark:text-amber-400 font-medium">
              Live NSE &amp; BSE market prices and account data are unavailable while offline.
              {formattedTime ? ` Last updated: ${formattedTime}.` : ''}
            </span>
          </div>
        </div>

        {onRetry && (
          <button
            onClick={onRetry}
            type="button"
            className="self-start sm:self-auto inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition shadow-sm shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Connection</span>
          </button>
        )}
      </div>
    );
  }

  if (isLive) {
    return (
      <div className="flex items-center justify-between p-2.5 px-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>Connected to Live Backend API</strong> — Data served directly from MongoDB database.
          </span>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 font-semibold">
          LIVE DATABASE
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
      <div className="flex items-start sm:items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
        <div>
          <span>
            <strong>Temporary Connection Issue:</strong> {error || 'Backend or database is temporarily reconnecting. Please wait a moment and retry.'}
          </span>
          <span className="block text-[11px] text-amber-700 dark:text-amber-400 font-medium">
            Showing demonstration preview data while the live database connection is restored.
          </span>
        </div>
      </div>

      {onRetry && (
        <button
          onClick={onRetry}
          type="button"
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition shadow-sm"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry Connection</span>
        </button>
      )}
    </div>
  );
}
