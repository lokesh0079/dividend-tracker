import React, { useState, useEffect } from 'react';
import { Clock, CheckCircle2, Moon } from 'lucide-react';
import { getIndianMarketStatus } from '../../utils/marketHours';

export default function MarketStatusBadge({ compact = false }) {
  const [status, setStatus] = useState(() => getIndianMarketStatus());

  useEffect(() => {
    const timer = setInterval(() => {
      setStatus(getIndianMarketStatus());
    }, 1000); // Live 1-second countdown / status tick

    return () => clearInterval(timer);
  }, []);

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold uppercase ${
          status.isOpen
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
            : 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
        }`}
        title={`${status.exchange} • ${status.sessionMessage}`}
      >
        <span
          className={`w-2 h-2 rounded-full ${
            status.isOpen ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
          }`}
        />
        <span>{status.statusText}</span>
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 p-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs shadow-sm">
      <div className="flex items-center gap-2">
        <span
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold text-[11px] uppercase ${
            status.isOpen
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              status.isOpen ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          {status.statusText}
        </span>
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          NSE & BSE Regular Session
        </span>
      </div>

      <div className="text-slate-400 hidden sm:inline">•</div>

      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 text-[11px]">
        <Clock className="w-3.5 h-3.5 text-emerald-500" />
        <span>{status.sessionMessage}</span>
      </div>

      <div className="ml-auto text-[10px] font-mono text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">
        {status.istTimeString}
      </div>
    </div>
  );
}
