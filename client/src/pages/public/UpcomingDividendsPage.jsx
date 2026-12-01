import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, Radio, Calendar, Lock, AlertCircle } from 'lucide-react';
import DividendFilters from '../../components/dividends/DividendFilters';
import UnifiedDividendTable from '../../components/dividends/UnifiedDividendTable';
import Pagination from '../../components/common/Pagination';
import ApiStatusBanner from '../../components/common/ApiStatusBanner';
import dividendService from '../../services/dividendService';
import personalDividendService from '../../services/personalDividendService';
import { useAuth } from '../../context/AuthContext';

export default function UpcomingDividendsPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [exchangeFilter, setExchangeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('Upcoming');
  const [monthFilter, setMonthFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [sortBy, setSortBy] = useState('exDividendDate');
  const [sortOrder, setSortOrder] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [rows, setRows] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [backendError, setBackendError] = useState(null);

  // Authenticated unified metadata & scanner coverage
  const [tabCounts, setTabCounts] = useState(null);
  const [summary, setSummary] = useState(null);
  const [scannerStatus, setScannerStatus] = useState(null);

  const fetchUnifiedOrPublic = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    setBackendError(null);

    try {
      if (isAuthenticated) {
        const [uniRes, scanRes] = await Promise.all([
          personalDividendService.getUnifiedDividends({
            tab: statusFilter,
            search: searchTerm,
            exchange: exchangeFilter,
            month: monthFilter,
            year: yearFilter,
            sortBy,
            sortOrder,
            page: currentPage,
            limit: pageSize,
          }),
          personalDividendService.getScannerStatus().catch(() => null),
        ]);

        setRows(Array.isArray(uniRes?.data) ? uniRes.data : []);
        setTotalItems(uniRes?.pagination?.total ?? 0);
        setTabCounts(uniRes?.tabCounts || null);
        setSummary(uniRes?.summary || null);
        if (scanRes?.data) setScannerStatus(scanRes.data);
        setIsLiveBackend(true);
      } else {
        // Signed out: strictly public official directory only (zero personal event leakage)
        const pubRes = await dividendService.getDividends({
          page: currentPage,
          limit: pageSize,
          search: searchTerm,
          exchange: exchangeFilter,
          status: statusFilter === 'ALL' ? '' : statusFilter,
          month: monthFilter,
          year: yearFilter,
          sortBy,
          sortOrder,
        });

        const offlineNow =
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          Boolean(pubRes?.__offlineMeta?.fromCache);

        const publicRows = Array.isArray(pubRes?.data)
          ? pubRes.data.map((d) => ({
              ...d,
              currentPrice: offlineNow ? 0 : d.currentPrice,
              originType: 'PUBLIC_OFFICIAL',
              exDate: d.exDividendDate,
              source: 'OFFICIAL',
              verificationStatus: 'VERIFIED',
              eventStatus: 'ACTIVE',
            }))
          : [];

        setRows(publicRows);
        setTotalItems(pubRes?.pagination?.total ?? publicRows.length);
        setTabCounts(null);
        setSummary(null);
        setScannerStatus(null);
        setIsOfflineCached(offlineNow);
        setLastUpdatedAt(offlineNow ? (pubRes?.__offlineMeta?.cachedAt || null) : null);
        setIsLiveBackend(!offlineNow);
      }
    } catch (err) {
      setIsLiveBackend(false);
      setIsOfflineCached(false);
      setLastUpdatedAt(null);
      setBackendError(err?.message || 'Unable to load dividend announcements from backend.');
      setRows([]);
      setTotalItems(0);
    } finally {
      setLoading(false);
    }
  }, [
    authLoading,
    isAuthenticated,
    statusFilter,
    searchTerm,
    exchangeFilter,
    monthFilter,
    yearFilter,
    sortBy,
    sortOrder,
    currentPage,
    pageSize,
  ]);

  useEffect(() => {
    fetchUnifiedOrPublic();
  }, [fetchUnifiedOrPublic]);

  const handleResetFilters = () => {
    setSearchTerm('');
    setExchangeFilter('');
    setStatusFilter('Upcoming');
    setMonthFilter('');
    setYearFilter('');
    setSortBy('exDividendDate');
    setSortOrder('asc');
    setCurrentPage(1);
  };

  const handleToggleSortOrder = () => {
    setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
  };

  const handleSort = (field) => {
    const normalized = field === 'exDate' ? 'exDividendDate' : field;
    if (sortBy === normalized || sortBy === field) {
      handleToggleSortOrder();
    } else {
      setSortBy(normalized);
      setSortOrder('asc');
    }
    setCurrentPage(1);
  };

  const personalStats = summary?.personal;
  const progress = scannerStatus?.progress;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-emerald-500" />
              Unified Upcoming Dividends Dashboard
            </h1>
            {isLiveBackend && (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                LIVE DATABASE
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAuthenticated
              ? 'Combining verified public exchange filings with your private Upstox-detected corporate actions in one searchable dashboard.'
              : 'Showing officially published NSE/BSE dividend filings. Sign in to include your private Upstox-detected corporate actions.'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          {isAuthenticated && personalStats && (
            <Link
              to="/personal-calendar"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition"
            >
              <Calendar className="w-3.5 h-3.5" />
              Personal Calendar ({personalStats.total} detected)
            </Link>
          )}
          <span className="text-xs font-mono text-slate-400 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800">
            {totalItems} matching records
          </span>
        </div>
      </div>

      {/* Backend Status Banner */}
      <ApiStatusBanner
        isLive={isLiveBackend}
        isOfflineCached={isOfflineCached}
        lastUpdatedAt={lastUpdatedAt}
        error={backendError}
        onRetry={fetchUnifiedOrPublic}
      />

      {/* Privacy / Sign-In Notice when signed out */}
      {!authLoading && !isAuthenticated && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Sign in required to view your private Upstox-reported corporate actions
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Private automatically detected events and personal verification workflows belong to your account and are hidden while signed out.
              </p>
            </div>
          </div>
          <Link
            to="/portfolio"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 transition"
          >
            Sign In via Portfolio
          </Link>
        </div>
      )}

      {/* Authenticated Coverage & Personal Statistics Panel */}
      {isAuthenticated && (progress || personalStats) && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm">
          {progress && (
            <div className="space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-emerald-500" />
                  Automatic Universe Scanner Coverage: {progress.scannedIsins.toLocaleString('en-IN')} / {progress.totalEligibleIsins.toLocaleString('en-IN')} ISINs scanned ({progress.progressPercent}%)
                </span>
                <span className="text-slate-500">
                  Remaining ISINs: {progress.remainingIsins.toLocaleString('en-IN')} • Failed: {progress.failedCount || 0} • Priority {progress.priorityIntervalMinutes}m / Universe {progress.universeBatchSize} every {progress.universeIntervalMinutes}m
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(1, progress.progressPercent || 0))}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-4 text-[11px] text-slate-500">
                <span>
                  Last Successful Scan:{' '}
                  {progress.lastSuccessfulScanAt
                    ? new Date(progress.lastSuccessfulScanAt).toLocaleString('en-IN')
                    : 'Pending first run'}
                </span>
                <span>
                  Next Scheduled Scan:{' '}
                  {progress.nextScheduledScanAt
                    ? new Date(progress.nextScheduledScanAt).toLocaleString('en-IN')
                    : 'Automatic schedule active'}
                </span>
                <span>
                  Est. Remaining Cycle: ~{progress.estimatedRemainingWallClockMinutes ?? progress.estimatedFullScanMinutes} min
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Scans run 24/7 (including after market hours) while local MongoDB and the backend server remain active; stopping or sleeping the computer pauses scheduled runs until services resume.
              </p>
            </div>
          )}

          {personalStats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Active Personal Events</div>
                <div className="text-base font-bold text-slate-900 dark:text-white">{personalStats.active}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Future / Ex-Date Today</div>
                <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {personalStats.future}
                  {personalStats.exDateToday > 0 && (
                    <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                      ({personalStats.exDateToday} today)
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Historical Events</div>
                <div className="text-base font-bold text-slate-900 dark:text-white">{personalStats.historical}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Pending Verification</div>
                <div className="text-base font-bold text-amber-600 dark:text-amber-400">{personalStats.pendingVerification}</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Official Published</div>
                <div className="text-base font-bold text-slate-900 dark:text-white">{summary?.publicPublished ?? 0}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search, Tabs, Filters, and Sort Controls */}
      <DividendFilters
        searchTerm={searchTerm}
        onSearchChange={(val) => {
          setSearchTerm(val);
          setCurrentPage(1);
        }}
        exchangeFilter={exchangeFilter}
        onExchangeChange={(val) => {
          setExchangeFilter(val);
          setCurrentPage(1);
        }}
        statusFilter={statusFilter}
        onStatusChange={(val) => {
          setStatusFilter(val);
          setCurrentPage(1);
          if (val === 'Historical' || val === 'Paid') {
            setSortOrder('desc');
          } else if (val === 'Upcoming') {
            setSortOrder('asc');
          }
        }}
        monthFilter={monthFilter}
        onMonthChange={(val) => {
          setMonthFilter(val);
          setCurrentPage(1);
        }}
        yearFilter={yearFilter}
        onYearChange={(val) => {
          setYearFilter(val);
          setCurrentPage(1);
        }}
        sortBy={sortBy}
        onSortChange={(val) => {
          setSortBy(val);
          setCurrentPage(1);
        }}
        sortOrder={sortOrder}
        onToggleSortOrder={handleToggleSortOrder}
        onResetFilters={handleResetFilters}
        showPendingTab={isAuthenticated}
        showHistoricalTab={true}
        tabCounts={tabCounts}
      />

      {/* Primary Unified Dividends List */}
      {!loading && !authLoading && rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4 shadow-sm">
          <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {statusFilter === 'Upcoming'
                ? 'No upcoming dividend announcements have been discovered yet.'
                : 'No matching dividend announcements found for the selected filters.'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl mx-auto">
              Zero upcoming results does not mean every NSE/BSE company has been checked — the automatic universe scanner continues checking remaining active ISINs in scheduled batches and automatically promotes new corporate actions as they are detected.
            </p>
          </div>

          {isAuthenticated && (progress || personalStats) && (
            <div className="max-w-3xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-3 text-left text-xs pt-2">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-400">ISINs Scanned</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {progress ? `${progress.scannedIsins.toLocaleString('en-IN')} / ${progress.totalEligibleIsins.toLocaleString('en-IN')}` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-400">Remaining ISINs</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {progress ? progress.remainingIsins.toLocaleString('en-IN') : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-400">Last Successful Scan</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {progress?.lastSuccessfulScanAt
                    ? new Date(progress.lastSuccessfulScanAt).toLocaleString('en-IN')
                    : 'Pending'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-400">Next Scheduled Scan</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {progress?.nextScheduledScanAt
                    ? new Date(progress.nextScheduledScanAt).toLocaleString('en-IN')
                    : 'Scheduled'}
                </div>
              </div>
            </div>
          )}

          {isAuthenticated && personalStats && (personalStats.historical > 0 || personalStats.pendingVerification > 0) && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {personalStats.historical > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('Historical');
                    setSortOrder('desc');
                    setCurrentPage(1);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition"
                >
                  Browse Historical Events ({personalStats.historical})
                </button>
              )}
              {personalStats.pendingVerification > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('PendingVerification');
                    setSortOrder('desc');
                    setCurrentPage(1);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 text-amber-900 dark:text-amber-300 transition"
                >
                  Review Pending Verification ({personalStats.pendingVerification})
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-0">
          <UnifiedDividendTable
            rows={rows}
            loading={loading || authLoading}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSort={handleSort}
          />
          {totalItems > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-b-2xl border-x border-b border-slate-200 dark:border-slate-800 -mt-2">
              <Pagination
                currentPage={currentPage}
                totalItems={totalItems}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={(newSize) => {
                  setPageSize(newSize);
                  setCurrentPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
