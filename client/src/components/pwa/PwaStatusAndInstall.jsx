import React from 'react';
import { WifiOff, Download, RefreshCw, X, Share } from 'lucide-react';
import { usePwaLifecycle } from '../../hooks/usePwaLifecycle';

export default function PwaStatusAndInstall() {
  const {
    isOnline,
    isInstalled,
    canInstall,
    isIosSafari,
    installDismissed,
    needRefresh,
    promptInstall,
    dismissInstall,
    applyUpdate,
    dismissUpdate,
  } = usePwaLifecycle();

  const showInstallBanner = !isInstalled && !installDismissed && (canInstall || isIosSafari);

  if (isOnline && !needRefresh && !showInstallBanner) {
    return null;
  }

  return (
    <div className="space-y-2 mb-4" aria-live="polite">
      {/* Offline Connection Indicator */}
      {!isOnline && (
        <div
          role="status"
          className="flex items-start sm:items-center gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200"
        >
          <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <strong className="font-semibold">You are offline.</strong>{' '}
            Live NSE &amp; BSE prices, portfolio holdings, watchlists, and personal dividend actions require an internet connection and are not cached offline.
          </div>
        </div>
      )}

      {/* Controlled App Update Prompt */}
      {needRefresh && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>A new version of Dividend Tracker is available.</span>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={applyUpdate}
              className="min-h-[36px] px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition"
            >
              Update Now
            </button>
            <button
              type="button"
              onClick={dismissUpdate}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {/* Dismissible Install Guidance */}
      {showInstallBanner && (
        <div
          role="region"
          aria-label="Install Dividend Tracker"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
        >
          <div className="flex items-start sm:items-center gap-2.5">
            {isIosSafari ? (
              <Share className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <span>
              {isIosSafari ? (
                <>
                  <strong>Install Dividend Tracker on iPhone:</strong> tap <strong>Share</strong> →{' '}
                  <strong>Add to Home Screen</strong>.
                </>
              ) : (
                <>
                  <strong>Install Dividend Tracker</strong> for quick standalone home-screen access.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            {canInstall && (
              <button
                type="button"
                onClick={promptInstall}
                className="min-h-[36px] px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition"
              >
                Install App
              </button>
            )}
            <button
              type="button"
              onClick={dismissInstall}
              aria-label="Dismiss install prompt"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
