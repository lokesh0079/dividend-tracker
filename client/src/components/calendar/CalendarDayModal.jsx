import React from 'react';
import { Link } from 'react-router-dom';
import { X, Calendar as CalendarIcon, ShieldCheck, Radio, Clock, CheckCircle2, ExternalLink } from 'lucide-react';
import { formatCurrency, formatOptionalDate } from '../../utils/formatters';
import { classifyDividendDatePhase } from '../../utils/istDate';

function PhasePill({ datePhase }) {
  if (datePhase === 'CANCELLED') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
        CANCELLED
      </span>
    );
  }
  if (datePhase === 'EX_DATE_TODAY') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
        EX-DATE TODAY
      </span>
    );
  }
  if (datePhase === 'UPCOMING') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
        UPCOMING
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
      HISTORICAL
    </span>
  );
}

export default function CalendarDayModal({ date, events = [], onClose }) {
  if (!date || events.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <CalendarIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Dividend Ex-Date Details
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                {new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label="Close day details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Events List */}
        <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
          {events.map((evt, idx) => {
            const symbol = evt.stockSymbol || evt.symbol || '—';
            const isOfficial = evt.source === 'OFFICIAL' || evt.originType === 'PUBLIC_OFFICIAL';
            const isVerified = evt.verificationStatus === 'VERIFIED';
            const phase = evt.datePhase || classifyDividendDatePhase(evt.exDate || evt.exDividendDate, evt.eventStatus);
            const dps = evt.dividendPerShare ?? evt.dividendAmount;
            const yieldVal = evt.dividendYield != null && Number(evt.dividendYield) > 0
              ? `${Number(evt.dividendYield).toFixed(2)}%`
              : 'N/A';

            return (
              <div
                key={evt._id || evt.id || `${symbol}-${idx}`}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {evt.companyName || evt.isin}
                      </span>
                      <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                        {evt.exchange || 'NSE'}
                      </span>
                      <PhasePill datePhase={phase} />
                    </div>
                    <div className="text-xs font-mono text-slate-400 mt-0.5">
                      {symbol}{evt.isin ? ` • ${evt.isin}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 font-mono block">
                      {dps != null ? formatCurrency(dps) : 'Not announced'}
                    </span>
                    <span className="text-[10px] text-slate-400">{evt.dividendType || 'DIVIDEND'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50 text-[11px]">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Announcement</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {formatOptionalDate(evt.announcementDate, 'Not announced')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Record Date</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {formatOptionalDate(evt.recordDate, 'Not announced')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Payment Date</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {formatOptionalDate(evt.paymentDate, 'Not announced')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Yield</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{yieldVal}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isOfficial ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        <ShieldCheck className="w-3 h-3" />
                        OFFICIAL
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                        <Radio className="w-3 h-3" />
                        UPSTOX REPORTED
                      </span>
                    )}
                    {isVerified ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" />
                        VERIFIED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                        <Clock className="w-3 h-3" />
                        PENDING VERIFICATION
                      </span>
                    )}
                    {evt.eventStatus === 'UPDATED' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                        UPDATED
                      </span>
                    )}
                  </div>

                  {evt.personalEventId && (
                    <Link
                      to={`/personal-calendar?eventId=${evt.personalEventId}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <span>Inspect / Verify</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2 flex justify-end">
          <button
            onClick={onClose}
            type="button"
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
