import React, { useEffect, useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  FileCode2,
  History,
  ShieldCheck,
  Radio,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import personalDividendService from '../../services/personalDividendService';
import { subscribeToPriceStream } from '../../services/priceStreamService';
import Pagination from '../../components/common/Pagination';
import { classifyDividendDatePhase } from '../../utils/istDate';
import { formatOptionalDate } from '../../utils/formatters';

function VerificationBadge({ status }) {
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" />
        VERIFIED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
      <Clock className="w-3 h-3" />
      PENDING_VERIFICATION
    </span>
  );
}

function EventStatusBadge({ status }) {
  if (status === 'CANCELLED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
        CANCELLED
      </span>
    );
  }
  if (status === 'UPDATED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
        UPDATED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
      ACTIVE
    </span>
  );
}

function DatePhaseBadge({ datePhase }) {
  if (datePhase === 'CANCELLED') return null;
  if (datePhase === 'EX_DATE_TODAY') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
        EX-DATE TODAY
      </span>
    );
  }
  if (datePhase === 'UPCOMING') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
        UPCOMING
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400">
      HISTORICAL
    </span>
  );
}

function formatDate(d) {
  return formatOptionalDate(d, 'Not announced');
}

export default function PersonalDividendCalendarPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const initialEventId = searchParams.get('eventId');
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({ total: 0, pendingVerification: 0, verified: 0, updated: 0, cancelled: 0 });
  const [scannerStatus, setScannerStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Filters & Pagination
  const [verificationFilter, setVerificationFilter] = useState('');
  const [eventStatusFilter, setEventStatusFilter] = useState('');
  const [datePhaseFilter, setDatePhaseFilter] = useState('');
  const [holdingsOnly, setHoldingsOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalItems, setTotalItems] = useState(0);

  // Detail & Verification Modal
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [verificationRef, setVerificationRef] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  // Live SSE prices keyed by instrumentKey
  const [livePrices, setLivePrices] = useState({});

  const fetchCalendar = async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError('');
    try {
      const [calRes, scanRes] = await Promise.all([
        personalDividendService.getPersonalCalendar({
          verificationStatus: verificationFilter || undefined,
          eventStatus: eventStatusFilter || undefined,
          datePhase: datePhaseFilter || undefined,
          holdingsOnly: holdingsOnly ? 'true' : 'false',
          page: currentPage,
          limit: pageSize,
        }),
        personalDividendService.getScannerStatus().catch(() => null),
      ]);
      setEvents(calRes.data || []);
      setTotalItems(calRes.pagination?.total ?? calRes.summary?.total ?? (calRes.data || []).length);
      if (calRes.summary) setSummary(calRes.summary);
      if (scanRes?.data) setScannerStatus(scanRes.data);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load personal dividend calendar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalendar();
  }, [isAuthenticated, verificationFilter, eventStatusFilter, datePhaseFilter, holdingsOnly, currentPage, pageSize]);

  useEffect(() => {
    if (isAuthenticated && initialEventId) {
      openDetails(initialEventId);
    }
  }, [isAuthenticated, initialEventId]);

  const instrumentKeys = useMemo(() => {
    const keys = [];
    for (const ev of events) {
      for (const s of ev.symbols || []) {
        if (s.instrumentKey) keys.push(s.instrumentKey);
      }
    }
    return [...new Set(keys)].slice(0, 100);
  }, [events]);

  useEffect(() => {
    if (!isAuthenticated || instrumentKeys.length === 0) return undefined;
    return subscribeToPriceStream(instrumentKeys, {
      onPrice: (tick) => {
        if (tick?.instrumentKey) {
          setLivePrices((prev) => ({ ...prev, [tick.instrumentKey]: tick }));
        }
      },
    });
  }, [isAuthenticated, instrumentKeys]);

  const openDetails = async (id) => {
    setDetailLoading(true);
    setVerifyError('');
    setVerificationRef('');
    try {
      const res = await personalDividendService.getPersonalEventById(id);
      setSelectedEvent(res.data);
      setVerificationRef(res.data?.verificationReference || '');
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load event details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!selectedEvent) return;
    setVerifying(true);
    setVerifyError('');
    try {
      const res = await personalDividendService.verifyPersonalEvent(
        selectedEvent._id,
        verificationRef
      );
      setSelectedEvent((prev) => ({ ...prev, ...res.data }));
      await fetchCalendar();
    } catch (err) {
      setVerifyError(
        err?.response?.data?.message || err?.message || 'Verification failed. Provide an official announcement reference.'
      );
    } finally {
      setVerifying(false);
    }
  };

  if (authLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-16 text-center text-slate-500">
        Checking session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
          <Calendar className="w-12 h-12 mx-auto text-emerald-500 mb-4" />
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
            Private Personal Dividend Calendar
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
            Sign in to view your private Upstox-reported corporate action calendar, inspect raw provider payloads, and verify dividends against official exchange filings.
          </p>
          <Link
            to="/portfolio"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition"
          >
            Sign In via Portfolio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-6 h-6 text-emerald-500" />
            Personal Dividend Calendar (Upstox Reported)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Private to your account and strictly isolated from the public verified dividend directory. Events start as PENDING_VERIFICATION until confirmed against official company or NSE/BSE filings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {scannerStatus?.tokenHealth && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300">
              <Radio className="w-3.5 h-3.5 text-emerald-500" />
              Upstox: {scannerStatus.tokenHealth.status}
            </span>
          )}
          <button
            onClick={fetchCalendar}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Automatic Universe & Priority Scanner Coverage Bar */}
      {scannerStatus?.progress && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Universe Dividend Discovery Progress: {scannerStatus.progress.scannedIsins.toLocaleString('en-IN')} / {scannerStatus.progress.totalEligibleIsins.toLocaleString('en-IN')} unique active ISINs ({scannerStatus.progress.progressPercent}%)
            </span>
            <span className="text-slate-500">
              Remaining: {scannerStatus.progress.remainingIsins.toLocaleString('en-IN')} • Failed: {scannerStatus.progress.failedCount || 0} • Priority every {scannerStatus.progress.priorityIntervalMinutes}m / Universe {scannerStatus.progress.universeBatchSize} ISINs every {scannerStatus.progress.universeIntervalMinutes}m
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all"
              style={{ width: `${Math.min(100, Math.max(1, scannerStatus.progress.progressPercent || 0))}%` }}
            />
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Total Reported', value: summary.total },
          { label: 'Upcoming', value: summary.upcomingAfterTodayCount ?? 0 },
          { label: 'Ex-Date Today', value: summary.exDateTodayCount ?? 0 },
          { label: 'Historical', value: summary.historicalCount ?? 0 },
          { label: 'Pending Verification', value: summary.pendingVerification },
          { label: 'Verified', value: summary.verified },
          { label: 'Updated / Cancelled', value: `${summary.updated} / ${summary.cancelled}` },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{card.label}</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{card.value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <select
          value={datePhaseFilter}
          onChange={(e) => {
            setDatePhaseFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm"
          aria-label="Filter by date phase"
        >
          <option value="">All Date Phases</option>
          <option value="EX_DATE_TODAY">Ex-Date Today</option>
          <option value="UPCOMING">Upcoming (&gt; Today)</option>
          <option value="HISTORICAL">Historical</option>
        </select>

        <select
          value={verificationFilter}
          onChange={(e) => {
            setVerificationFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm"
          aria-label="Filter by verification status"
        >
          <option value="">All Verification States</option>
          <option value="PENDING_VERIFICATION">Pending Verification</option>
          <option value="VERIFIED">Verified</option>
        </select>

        <select
          value={eventStatusFilter}
          onChange={(e) => {
            setEventStatusFilter(e.target.value);
            setCurrentPage(1);
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm"
          aria-label="Filter by event status"
        >
          <option value="">All Event Lifecycles</option>
          <option value="ACTIVE">Active</option>
          <option value="UPDATED">Updated</option>
          <option value="CANCELLED">Cancelled</option>
        </select>

        <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={holdingsOnly}
            onChange={(e) => {
              setHoldingsOnly(e.target.checked);
              setCurrentPage(1);
            }}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          Portfolio Holdings Only
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900 p-4 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Events Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Company / ISIN</th>
                <th className="px-4 py-3 text-left">Key Dates (IST)</th>
                <th className="px-4 py-3 text-left">Amount</th>
                <th className="px-4 py-3 text-left">Provenance & Status</th>
                <th className="px-4 py-3 text-left">Live Price</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    {loading
                      ? 'Loading personal calendar events...'
                      : 'No Upstox-reported corporate actions found for the selected filters.'}
                  </td>
                </tr>
              ) : (
                events.map((ev) => {
                  const primaryKey = ev.symbols?.[0]?.instrumentKey;
                  const live = primaryKey ? livePrices[primaryKey] : null;
                  return (
                    <tr key={ev._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ev.companyName || ev.isin}
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-2">
                          <span>{ev.isin}</span>
                          {ev.symbols?.map((s) => (
                            <span key={`${s.exchange}-${s.symbol}`} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px]">
                              {s.exchange}:{s.symbol}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                        <div><strong>Ex:</strong> {formatDate(ev.exDate)}</div>
                        <div className="text-slate-500">Rec: {formatDate(ev.recordDate)} • Ann: {formatDate(ev.announcementDate)}</div>
                        <div className="text-slate-400">Pay: {formatDate(ev.paymentDate)}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                        {ev.dividendAmount !== null && ev.dividendAmount !== undefined
                          ? `₹${ev.dividendAmount}`
                          : 'N/A'}
                        <span className="block text-[11px] text-slate-400">{ev.dividendType}</span>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                            {ev.source}
                          </span>
                          <DatePhaseBadge datePhase={ev.datePhase || classifyDividendDatePhase(ev.exDate, ev.eventStatus)} />
                          <VerificationBadge status={ev.verificationStatus} />
                          <EventStatusBadge status={ev.eventStatus} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {live ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            ₹{live.currentPrice} ({live.dataClassification})
                          </span>
                        ) : (
                          <span className="text-slate-400">REST / Standby</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openDetails(ev._id)}
                          className="px-3 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Inspect / Verify
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {totalItems > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800">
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

      {/* Event Detail & Manual Verification Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {selectedEvent.companyName || selectedEvent.isin}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                    {selectedEvent.source}
                  </span>
                  <DatePhaseBadge datePhase={selectedEvent.datePhase || classifyDividendDatePhase(selectedEvent.exDate, selectedEvent.eventStatus)} />
                  <VerificationBadge status={selectedEvent.verificationStatus} />
                  <EventStatusBadge status={selectedEvent.eventStatus} />
                </div>
              </div>
              <button
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="py-8 text-center text-sm text-slate-500">Loading details...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-400">Ex-Date (expiry_date)</div>
                    <div className="font-semibold mt-0.5">{formatDate(selectedEvent.exDate)}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-400">Record Date</div>
                    <div className="font-semibold mt-0.5">{formatDate(selectedEvent.recordDate)}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-400">Announcement Date</div>
                    <div className="font-semibold mt-0.5">{formatDate(selectedEvent.announcementDate)}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-slate-400">Payment Date</div>
                    <div className="font-semibold mt-0.5">{formatDate(selectedEvent.paymentDate)}</div>
                  </div>
                </div>

                {selectedEvent.parseWarnings?.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                    <strong>Parse Warnings:</strong> {selectedEvent.parseWarnings.join(', ')}
                  </div>
                )}

                {/* Manual Verification Form */}
                <form onSubmit={handleVerify} className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    Manual Official Verification
                  </div>
                  <p className="text-xs text-slate-500">
                    Confirm this Upstox-reported event against an official company or NSE/BSE exchange announcement URL/reference.
                  </p>
                  <input
                    type="text"
                    value={verificationRef}
                    onChange={(e) => setVerificationRef(e.target.value)}
                    placeholder="https://www.nseindia.com/... or BSE Filing Ref #..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                    required
                  />
                  {verifyError && <div className="text-xs text-rose-600">{verifyError}</div>}
                  <button
                    type="submit"
                    disabled={verifying}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {verifying ? 'Verifying...' : 'Mark as VERIFIED'}
                  </button>
                </form>

                {/* Revision History */}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <History className="w-4 h-4" />
                    Revision History (v{selectedEvent.revisionNumber})
                  </div>
                  {selectedEvent.revisionHistory?.length > 0 ? (
                    <div className="space-y-2 max-h-40 overflow-y-auto text-xs">
                      {selectedEvent.revisionHistory.map((rev) => (
                        <div key={rev.revisionNumber} className="p-2 rounded bg-slate-50 dark:bg-slate-800/50">
                          <div>v{rev.revisionNumber} changed [{rev.changedFields?.join(', ')}] at {formatDate(rev.changedAt)}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">No revisions recorded yet.</div>
                  )}
                </div>

                {/* Raw Provider Payload */}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <FileCode2 className="w-4 h-4" />
                    Raw Upstox Provider Payload
                  </div>
                  <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 text-[11px] overflow-x-auto max-h-48">
                    {JSON.stringify(selectedEvent.rawProviderPayload, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
