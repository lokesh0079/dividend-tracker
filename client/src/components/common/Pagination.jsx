import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

function buildPageWindow(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

export default function Pagination({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}) {
  const safeTotal = Number(totalItems) || 0;
  const safeSize = Math.max(1, Number(pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const startItem = safeTotal === 0 ? 0 : (currentPage - 1) * safeSize + 1;
  const endItem = Math.min(safeTotal, currentPage * safeSize);
  const visiblePages = buildPageWindow(currentPage, totalPages);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 py-4 px-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
      <div className="flex items-center gap-2">
        <span>
          Showing <strong className="text-slate-800 dark:text-slate-200">{startItem}-{endItem}</strong> of{' '}
          <strong className="text-slate-800 dark:text-slate-200">{safeTotal.toLocaleString('en-IN')}</strong> entries
        </span>
        {typeof onPageSizeChange === 'function' && (
          <select
            value={safeSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="ml-2 px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs focus:ring-1 focus:ring-emerald-500 focus:outline-none"
          >
            {[5, 10, 18, 20, 25, 50].includes(safeSize) ? null : (
              <option value={safeSize}>{safeSize} per page</option>
            )}
            <option value={5}>5 per page</option>
            <option value={10}>10 per page</option>
            <option value={18}>18 per page</option>
            <option value={25}>25 per page</option>
            <option value={50}>50 per page</option>
          </select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          type="button"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {visiblePages.map((entry) => {
          if (typeof entry === 'string') {
            return (
              <span key={entry} className="px-1.5 text-slate-400 select-none">
                ...
              </span>
            );
          }
          const isActive = entry === currentPage;
          return (
            <button
              key={entry}
              onClick={() => onPageChange(entry)}
              type="button"
              className={`min-w-[28px] h-7 px-1.5 rounded-lg text-xs font-semibold transition ${
                isActive
                  ? 'bg-emerald-600 text-white'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {entry}
            </button>
          );
        })}

        <button
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          type="button"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
