import React from 'react';
import { Landmark, Calendar } from 'lucide-react';
import { formatDate } from '../../utils/formatters';

/**
 * Displays Mutual Fund scheme metadata and official AMFI NAV without any stock-specific fields.
 */
export default function MutualFundCard({ fund }) {
  if (!fund) return null;

  const hasNav = fund.nav !== null && fund.nav !== undefined && Number(fund.nav) > 0;
  const navText = hasNav ? `₹${Number(fund.nav).toFixed(4)}` : 'Unavailable';
  const navDateText = fund.navDate ? formatDate(fund.navDate) : 'Unavailable';

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-indigo-400/60 transition flex flex-col justify-between gap-3">
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
              <Landmark className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{fund.amcName || 'Mutual Fund AMC'}</span>
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 line-clamp-2">
              {fund.schemeName}
            </h3>
          </div>
          <span className="shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            Mutual Fund
          </span>
        </div>

        {fund.schemeCategory && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
            {fund.schemeCategory}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {fund.planType && (
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {fund.planType} Plan
            </span>
          )}
          {fund.optionType && (
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {fund.optionType}
            </span>
          )}
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-2">
        <div className="space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
          <div>
            Scheme: <span className="text-slate-800 dark:text-slate-200 font-semibold">{fund.schemeCode}</span>
          </div>
          <div>
            ISIN: <span className="text-slate-800 dark:text-slate-200">{fund.isin || '—'}</span>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
            NAV ({fund.source === 'AMFI_INDIA' ? 'AMFI' : 'Official'})
          </div>
          <div className="text-base font-extrabold font-mono text-slate-900 dark:text-white">
            {navText}
          </div>
          <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1">
            <Calendar className="w-3 h-3" />
            <span>{navDateText}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
