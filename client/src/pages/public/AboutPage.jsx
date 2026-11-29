import React from 'react';
import { ShieldCheck, Info, Database, BarChart2 } from 'lucide-react';

export default function AboutPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white">About Dividend Tracker</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
          Transparent, verifiable dividend and corporate filing tracking for the National Stock Exchange of India (NSE) and Bombay Stock Exchange (BSE).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <Database className="w-6 h-6 text-emerald-500" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Official Exchange Filings</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            All dividend corporate announcements, record dates, and book closure dates are sourced directly from exchange circulars, regulatory board meetings, and official disclosures.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <BarChart2 className="w-6 h-6 text-teal-500" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Yield Calculations</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Dividend yields are calculated using the total annual dividend distributed per share divided by the current market price or latest closing price.
          </p>
        </div>
      </div>
    </div>
  );
}
