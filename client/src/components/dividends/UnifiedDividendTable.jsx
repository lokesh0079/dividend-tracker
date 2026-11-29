import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpDown, ShieldCheck, Radio, Clock, CheckCircle2, ExternalLink } from 'lucide-react';
import { formatCurrency, formatStockPrice, formatOptionalDate } from '../../utils/formatters';
import { TableRowSkeleton } from '../common/LoadingSkeleton';

/**
 * Unified searchable/sortable dividend table displaying combined official public filings
 * and private Upstox-reported corporate actions with strict source & verification labels.
 */
export default function UnifiedDividendTable({
  rows = [],
  loading = false,
  sortBy = 'exDate',
  sortOrder = 'asc',
  onSort,
}) {
  if (loading) {
    return (
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <table className="w-full text-left text-xs text-slate-600 dark:text-slate-400">
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={14} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const renderSortHeader = (label, field) => {
    const active = sortBy === field || (field === 'exDate' && sortBy === 'exDividendDate');
    return (
      <th
        onClick={() => onSort && onSort(field)}
        className="px-3 py-3 cursor-pointer select-none hover:bg-slate-100 dark:hover:bg-slate-800/80 transition whitespace-nowrap"
      >
        <div className="flex items-center gap-1">
          <span>{label}</span>
          <ArrowUpDown className={`w-3 h-3 ${active ? 'text-emerald-500' : 'text-slate-400'}`} />
        </div>
      </th>
    );
  };

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <table className="w-full text-left text-xs text-slate-600 dark:text-slate-400">
        <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase font-semibold text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
          <tr>
            {renderSortHeader('Company', 'companyName')}
            <th className="px-3 py-3 whitespace-nowrap">Symbol</th>
            <th className="px-3 py-3 whitespace-nowrap">Exchange</th>
            <th className="px-3 py-3 whitespace-nowrap">ISIN</th>
            {renderSortHeader('DPS (₹)', 'dividendPerShare')}
            <th className="px-3 py-3 whitespace-nowrap">Type</th>
            {renderSortHeader('Price (₹)', 'currentPrice')}
            {renderSortHeader('Yield (%)', 'dividendYield')}
            {renderSortHeader('Announced', 'announcementDate')}
            {renderSortHeader('Ex-Date', 'exDate')}
            <th className="px-3 py-3 whitespace-nowrap">Record Date</th>
            <th className="px-3 py-3 whitespace-nowrap">Payment Date</th>
            <th className="px-3 py-3 whitespace-nowrap">Source</th>
            <th className="px-3 py-3 whitespace-nowrap">Verification & Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {rows.map((item, idx) => {
            const symbol = item.stockSymbol || item.symbol || '—';
            const rowKey = `${item.originType || 'ROW'}-${item._id || idx}`;
            const isOfficial = item.source === 'OFFICIAL' || item.originType === 'PUBLIC_OFFICIAL';
            const isVerified = item.verificationStatus === 'VERIFIED';
            const isUpdated = item.eventStatus === 'UPDATED';
            const isCancelled = item.eventStatus === 'CANCELLED';
            const priceAvailable = item.currentPrice != null && Number(item.currentPrice) > 0;
            const yieldValue =
              item.dividendYield != null && Number(item.dividendYield) > 0
                ? Number(item.dividendYield).toFixed(2)
                : priceAvailable && item.dividendPerShare > 0
                  ? ((Number(item.dividendPerShare) / Number(item.currentPrice)) * 100).toFixed(2)
                  : null;

            return (
              <tr
                key={rowKey}
                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
              >
                {/* Company Name */}
                <td className="px-3 py-3 font-semibold text-slate-900 dark:text-white min-w-[170px]">
                  {item.companyName || item.isin || symbol}
                </td>

                {/* Trading Symbol */}
                <td className="px-3 py-3 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {symbol}
                  {Array.isArray(item.symbols) && item.symbols.length > 1 && (
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {item.symbols.map((s) => (
                        <span
                          key={`${s.exchange}-${s.symbol}`}
                          className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-normal text-slate-500"
                        >
                          {s.exchange}:{s.symbol}
                        </span>
                      ))}
                    </div>
                  )}
                </td>

                {/* Exchange */}
                <td className="px-3 py-3 whitespace-nowrap">
                  <div className="flex flex-wrap gap-1">
                    {(item.exchanges?.length ? item.exchanges : [item.exchange || 'NSE']).map((ex) => (
                      <span
                        key={ex}
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                          ex === 'NSE'
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/40'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40'
                        }`}
                      >
                        {ex}
                      </span>
                    ))}
                  </div>
                </td>

                {/* ISIN */}
                <td className="px-3 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {item.isin || 'Not provided'}
                </td>

                {/* Dividend Per Share */}
                <td className="px-3 py-3 font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                  {item.dividendPerShare != null ? formatCurrency(item.dividendPerShare) : 'Not announced'}
                </td>

                {/* Dividend Type */}
                <td className="px-3 py-3 whitespace-nowrap">
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {item.dividendType || 'UNKNOWN'}
                  </span>
                </td>

                {/* Current Stock Price */}
                <td className="px-3 py-3 font-mono whitespace-nowrap">
                  {priceAvailable ? (
                    <div>
                      <span className="text-slate-900 dark:text-slate-100 font-semibold">
                        {formatStockPrice(item.currentPrice)}
                      </span>
                      {item.priceClassification && (
                        <span className="block text-[9px] text-slate-400">{item.priceClassification}</span>
                      )}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Unavailable</span>
                  )}
                </td>

                {/* Dividend Yield */}
                <td className="px-3 py-3 font-mono whitespace-nowrap">
                  {yieldValue ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      {yieldValue}%
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">N/A</span>
                  )}
                </td>

                {/* Announcement Date */}
                <td className="px-3 py-3 font-mono whitespace-nowrap">
                  {formatOptionalDate(item.announcementDate, 'Not announced')}
                </td>

                {/* Ex-Dividend Date */}
                <td className="px-3 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {formatOptionalDate(item.exDate || item.exDividendDate, 'Not announced')}
                </td>

                {/* Record Date */}
                <td className="px-3 py-3 font-mono whitespace-nowrap">
                  {formatOptionalDate(item.recordDate, 'Not announced')}
                </td>

                {/* Payment Date */}
                <td className="px-3 py-3 font-mono whitespace-nowrap">
                  {formatOptionalDate(item.paymentDate, 'Not announced')}
                </td>

                {/* Source Badge */}
                <td className="px-3 py-3 whitespace-nowrap">
                  {isOfficial ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                      <ShieldCheck className="w-3 h-3" />
                      OFFICIAL
                    </span>
                  ) : (
                    <span
                      title={item.sourceReference || undefined}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300"
                    >
                      <Radio className="w-3 h-3" />
                      {item.source ? item.source.replace(/_/g, ' ') : 'UPSTOX REPORTED'}
                    </span>
                  )}
                </td>

                {/* Verification Status + Lifecycle + Action */}
                <td className="px-3 py-3 whitespace-nowrap">
                  <div className="flex flex-wrap items-center gap-1">
                    {isVerified ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        VERIFIED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                        <Clock className="w-3 h-3" />
                        PENDING VERIFICATION
                      </span>
                    )}

                    {item.datePhase === 'EX_DATE_TODAY' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                        EX-DATE TODAY
                      </span>
                    )}

                    {isUpdated && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                        UPDATED
                      </span>
                    )}

                    {isCancelled && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
                        CANCELLED
                      </span>
                    )}

                    {item.personalEventId && (
                      <Link
                        to={`/personal-calendar?eventId=${item.personalEventId}`}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Inspect raw Upstox payload and verify against official exchange filing"
                      >
                        <span>Inspect</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
