import React from 'react';
import { 
  formatCurrency, 
  formatStockPrice,
  formatDate, 
  formatOptionalDate,
  formatPercentage 
} from '../../utils/formatters';
import { 
  Building2, 
  ArrowUpDown, 
  ExternalLink, 
  Clock, 
  CheckCircle, 
  Calendar 
} from 'lucide-react';
import EmptyState from '../common/EmptyState';
import { TableRowSkeleton } from '../common/LoadingSkeleton';

export default function DividendTable({
  dividends = [],
  loading = false,
  sortBy,
  sortOrder,
  onSort,
  onResetFilters,
}) {
  if (loading) {
    return (
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <table className="w-full text-left text-xs text-slate-600 dark:text-slate-400">
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={10} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (dividends.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <EmptyState
          title="No dividend announcements found"
          description="Try adjusting your search criteria, exchange selection, or month filters."
          actionLabel="Reset Filters"
          onAction={onResetFilters}
        />
      </div>
    );
  }

  const renderSortHeader = (label, field) => (
    <th
      onClick={() => onSort(field)}
      className="px-4 py-3.5 cursor-pointer select-none hover:bg-slate-100 dark:hover:bg-slate-800/80 transition"
    >
      <div className="flex items-center gap-1.5">
        <span>{label}</span>
        <ArrowUpDown className={`w-3 h-3 ${sortBy === field ? 'text-emerald-500' : 'text-slate-400'}`} />
      </div>
    </th>
  );

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <table className="w-full text-left text-xs text-slate-600 dark:text-slate-400">
        <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase font-semibold text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
          <tr>
            {renderSortHeader('Company & Symbol', 'companyName')}
            <th className="px-4 py-3.5">Exchange</th>
            {renderSortHeader('Price (₹)', 'currentPrice')}
            {renderSortHeader('DPS (₹)', 'dividendPerShare')}
            {renderSortHeader('Yield (%)', 'dividendYield')}
            {renderSortHeader('Ex-Date', 'exDividendDate')}
            <th className="px-4 py-3.5">Record Date</th>
            <th className="px-4 py-3.5">Payment Date</th>
            <th className="px-4 py-3.5">FY / Type</th>
            <th className="px-4 py-3.5">Status & Source</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {dividends.map((item, idx) => {
            const symbol = item.stockSymbol || item.symbol || 'NA';
            const rowKey = item._id || item.id || `${symbol}-${item.exchange || 'NSE'}-${idx}`;
            const isUpcoming = item.status === 'Upcoming';
            const isPaid = item.status === 'Paid';

            return (
              <tr
                key={rowKey}
                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors group"
              >
                {/* Company Name & Symbol */}
                <td className="px-4 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold text-xs shrink-0">
                      {symbol.substring(0, 2)}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white block group-hover:text-emerald-500 transition-colors">
                        {item.companyName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 font-normal">
                        {symbol}
                      </span>
                    </div>
                  </div>
                </td>

                {/* Exchange */}
                <td className="px-4 py-3.5">
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                      item.exchange === 'NSE'
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/40'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40'
                    }`}
                  >
                    {item.exchange}
                  </span>
                </td>

                {/* Stock Price */}
                <td className="px-4 py-3.5 font-mono text-slate-900 dark:text-slate-200">
                  {formatStockPrice(item.currentPrice)}
                </td>

                {/* Dividend Per Share */}
                <td className="px-4 py-3.5 font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(item.dividendPerShare)}
                </td>

                {/* Dividend Yield */}
                <td className="px-4 py-3.5 font-bold font-mono text-slate-900 dark:text-white">
                  {item.currentPrice > 0 && item.dividendYield > 0 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                      {Number(item.dividendYield).toFixed(2)}%
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Unavailable</span>
                  )}
                </td>

                {/* Ex-Dividend Date */}
                <td className="px-4 py-3.5">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {formatOptionalDate(item.exDividendDate, 'Not provided')}
                  </div>
                </td>

                {/* Record Date */}
                <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-400">
                  {formatOptionalDate(item.recordDate, 'Not announced')}
                </td>

                {/* Payment Date */}
                <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-400">
                  {formatOptionalDate(item.paymentDate, 'Not announced')}
                </td>

                {/* FY / Dividend Type */}
                <td className="px-4 py-3.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300 block">
                    {item.financialYear}
                  </span>
                  <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {item.dividendType}
                  </span>
                </td>

                {/* Status & Source */}
                <td className="px-4 py-3.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold mb-1 ${
                      isUpcoming
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : isPaid
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
                    {item.status}
                  </span>
                  <span className="block text-[10px] text-slate-400 truncate max-w-[130px]" title={item.dataSource}>
                    {item.dataSource}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
