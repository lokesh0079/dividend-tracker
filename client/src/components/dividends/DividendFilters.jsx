import React from 'react';
import { Search, Filter, RotateCcw } from 'lucide-react';

export default function DividendFilters({
  searchTerm,
  onSearchChange,
  exchangeFilter,
  onExchangeChange,
  statusFilter,
  onStatusChange,
  monthFilter,
  onMonthChange,
  yearFilter,
  onYearChange,
  sortBy,
  onSortChange,
  sortOrder,
  onToggleSortOrder,
  onResetFilters,
  showPendingTab = false,
  showHistoricalTab = true,
  tabCounts = null,
}) {
  const months = [
    { value: '', label: 'All Months' },
    { value: '01', label: 'January' },
    { value: '02', label: 'February' },
    { value: '03', label: 'March' },
    { value: '04', label: 'April' },
    { value: '05', label: 'May' },
    { value: '06', label: 'June' },
    { value: '07', label: 'July' },
    { value: '08', label: 'August' },
    { value: '09', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' },
  ];

  const years = [
    { value: '', label: 'All Years' },
    { value: '2025', label: '2025' },
    { value: '2026', label: '2026' },
    { value: '2027', label: '2027' },
  ];

  const tabs = [
    { id: 'Upcoming', label: 'Upcoming' },
    { id: 'Announced', label: 'Announced' },
    { id: 'Paid', label: 'Paid' },
    ...(showHistoricalTab ? [{ id: 'Historical', label: 'Historical' }] : []),
    ...(showPendingTab ? [{ id: 'PendingVerification', label: 'Pending Verification' }] : []),
    { id: 'ALL', label: 'All Events' },
  ];

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by company, ticker symbol, or ISIN (e.g. TCS, INFY, INE467B01029)..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/80 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {/* Status Tab Filter */}
        <div className="flex flex-wrap p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-xs font-semibold self-start lg:self-auto gap-0.5">
          {tabs.map((tab) => {
            const countVal = tabCounts && typeof tabCounts[tab.id] === 'number' ? tabCounts[tab.id] : null;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onStatusChange(tab.id)}
                className={`px-3 py-1.5 rounded-lg transition-all inline-flex items-center gap-1.5 ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {countVal !== null && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-300">
                    {countVal}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Secondary filter dropdowns */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/60 text-xs">
        <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold mr-1">
          <Filter className="w-3.5 h-3.5 text-emerald-500" />
          <span>Filters:</span>
        </div>

        {/* Exchange Filter */}
        <select
          value={exchangeFilter}
          onChange={(e) => onExchangeChange(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        >
          <option value="">All Exchanges (NSE/BSE)</option>
          <option value="NSE">NSE Only</option>
          <option value="BSE">BSE Only</option>
        </select>

        {/* Month Filter */}
        <select
          value={monthFilter}
          onChange={(e) => onMonthChange(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        >
          {months.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>

        {/* Year Filter */}
        <select
          value={yearFilter}
          onChange={(e) => onYearChange(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        >
          {years.map((y) => (
            <option key={y.value} value={y.value}>
              {y.label}
            </option>
          ))}
        </select>

        {/* Sort selector */}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-slate-400">Sort:</span>
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="exDividendDate">Ex-Dividend Date</option>
            <option value="announcementDate">Announcement Date</option>
            <option value="dividendYield">Dividend Yield (%)</option>
            <option value="dividendPerShare">Dividend / Share (₹)</option>
            <option value="currentPrice">Stock Price (₹)</option>
            <option value="companyName">Company Name</option>
          </select>

          <button
            onClick={onToggleSortOrder}
            type="button"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
            title="Toggle sort direction (Ascending / Descending)"
          >
            {sortOrder === 'asc' ? '↑ Asc' : '↓ Desc'}
          </button>

          {(searchTerm || exchangeFilter || monthFilter || yearFilter || statusFilter !== 'ALL') && (
            <button
              onClick={onResetFilters}
              type="button"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              title="Clear all active filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
