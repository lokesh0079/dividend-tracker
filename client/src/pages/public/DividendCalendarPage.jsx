import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import CalendarDayModal from '../../components/calendar/CalendarDayModal';
import ApiStatusBanner from '../../components/common/ApiStatusBanner';
import dividendService from '../../services/dividendService';
import personalDividendService from '../../services/personalDividendService';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency, formatOptionalDate } from '../../utils/formatters';
import { getIstTodayParts, toCalendarIsoDate, classifyDividendDatePhase } from '../../utils/istDate';

function phaseBadgeClasses(phase) {
  switch (phase) {
    case 'EX_DATE_TODAY':
      return 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700';
    case 'UPCOMING':
      return 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60';
    case 'CANCELLED':
      return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 line-through';
    case 'HISTORICAL':
    default:
      return 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

export default function DividendCalendarPage() {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const istToday = useMemo(() => getIstTodayParts(), []);
  const [currentYear, setCurrentYear] = useState(() => istToday.year);
  const [currentMonth, setCurrentMonth] = useState(() => istToday.month - 1); // 0-indexed
  const [selectedDayEvents, setSelectedDayEvents] = useState(null);
  const [selectedDateString, setSelectedDateString] = useState(null);

  const [monthEvents, setMonthEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLiveBackend, setIsLiveBackend] = useState(false);
  const [backendError, setBackendError] = useState(null);

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  const fetchCalendarData = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    setBackendError(null);

    const apiMonth = currentMonth + 1;
    try {
      const [pubRes, perRes] = await Promise.all([
        dividendService.getCalendarDividends(apiMonth, currentYear),
        isAuthenticated
          ? personalDividendService.getPersonalCalendar({ month: apiMonth, year: currentYear, limit: 200 })
          : Promise.resolve(null),
      ]);

      const merged = [];
      const officialKeys = new Set();

      for (const d of pubRes?.data || []) {
        const exIso = toCalendarIsoDate(d.exDividendDate) || '';
        const divType = String(d.dividendType || 'UNKNOWN').toUpperCase();
        const dps = d.dividendPerShare ?? '';
        const sym = String(d.stockSymbol || d.symbol || '').toUpperCase();
        if (sym && exIso) officialKeys.add(`${sym}|${divType}|${exIso}|${dps}`);

        merged.push({
          ...d,
          _id: d._id || d.id,
          originType: 'PUBLIC_OFFICIAL',
          symbol: sym,
          exDate: d.exDividendDate,
          dividendPerShare: d.dividendPerShare,
          source: 'OFFICIAL',
          verificationStatus: 'VERIFIED',
          eventStatus: 'ACTIVE',
          datePhase: classifyDividendDatePhase(d.exDividendDate, 'ACTIVE'),
        });
      }

      for (const ev of perRes?.data || []) {
        const primary = (ev.symbols || []).find((s) => s.exchange === 'NSE') || ev.symbols?.[0] || null;
        const sym = primary?.symbol || ev.isin;
        const exIso = toCalendarIsoDate(ev.exDate) || '';
        const divType = String(ev.dividendType || 'UNKNOWN').toUpperCase();
        const dps = ev.dividendAmount ?? '';
        if (sym && exIso && officialKeys.has(`${sym}|${divType}|${exIso}|${dps}`)) {
          continue;
        }

        merged.push({
          ...ev,
          _id: `per-${ev._id}`,
          personalEventId: ev._id,
          originType: 'PERSONAL_UPSTOX',
          symbol: sym,
          exchange: primary?.exchange || 'NSE',
          exDividendDate: ev.exDate,
          dividendPerShare: ev.dividendAmount,
          source: ev.source || 'UPSTOX_REPORTED',
          verificationStatus: ev.verificationStatus || 'PENDING_VERIFICATION',
          eventStatus: ev.eventStatus || 'ACTIVE',
          datePhase: ev.datePhase || classifyDividendDatePhase(ev.exDate, ev.eventStatus),
        });
      }

      merged.sort((a, b) => new Date(a.exDate || 0) - new Date(b.exDate || 0));
      setMonthEvents(merged);
      setIsLiveBackend(true);
    } catch (err) {
      setIsLiveBackend(false);
      setBackendError(err?.message || 'Unable to load dividend calendar from backend.');
      setMonthEvents([]);
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, currentMonth, currentYear]);

  useEffect(() => {
    fetchCalendarData();
  }, [fetchCalendarData]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((prev) => prev - 1);
    } else {
      setCurrentMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((prev) => prev + 1);
    } else {
      setCurrentMonth((prev) => prev + 1);
    }
  };

  const handleGoToday = () => {
    const todayIst = getIstTodayParts();
    setCurrentYear(todayIst.year);
    setCurrentMonth(todayIst.month - 1);
  };

  // Group events by YYYY-MM-DD
  const eventsByDate = useMemo(() => {
    const map = {};
    monthEvents.forEach((item) => {
      const dateKey = toCalendarIsoDate(item.exDate || item.exDividendDate);
      if (!dateKey) return;
      if (!map[dateKey]) map[dateKey] = [];
      map[dateKey].push(item);
    });
    return map;
  }, [monthEvents]);

  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(currentYear, currentMonth, 1).getDay();

  const handleDayClick = (day) => {
    const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const events = eventsByDate[dateStr] || [];
    if (events.length > 0) {
      setSelectedDayEvents(events);
      setSelectedDateString(dateStr);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarIcon className="w-6 h-6 text-emerald-500" />
              Corporate Dividend Calendar
            </h1>
            {isLiveBackend && (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300">
                LIVE DATABASE
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAuthenticated
              ? 'Showing official verified ex-dividend filings combined with your automatically detected Upstox corporate actions (IST calendar).'
              : 'Showing officially published NSE/BSE ex-dividend dates. Sign in to include your private Upstox-detected corporate actions.'}
          </p>
        </div>

        {/* Month Selector Controls */}
        <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm self-start sm:self-auto">
          <button
            onClick={handlePrevMonth}
            type="button"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
            aria-label="Previous Month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-bold text-sm text-slate-900 dark:text-white min-w-[130px] text-center">
            {monthNames[currentMonth]} {currentYear}
          </span>
          <button
            onClick={handleNextMonth}
            type="button"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
            aria-label="Next Month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={handleGoToday}
            type="button"
            className="ml-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
          >
            Today
          </button>
        </div>
      </div>

      <ApiStatusBanner
        isLive={isLiveBackend}
        error={backendError}
        onRetry={fetchCalendarData}
      />

      {!authLoading && !isAuthenticated && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Sign in to merge your private Upstox-reported corporate actions into this monthly calendar view.</span>
          </div>
          <Link
            to="/portfolio"
            className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
          >
            Sign In via Portfolio
          </Link>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
        <span className="px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 font-semibold">EX-DATE TODAY</span>
        <span className="px-2 py-0.5 rounded border bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 font-semibold">UPCOMING</span>
        <span className="px-2 py-0.5 rounded border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 font-semibold">HISTORICAL</span>
        <span className="px-2 py-0.5 rounded border bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 font-semibold">CANCELLED</span>
      </div>

      {/* Main Calendar Grid */}
      <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-500">
            Loading {monthNames[currentMonth]} {currentYear} dividend calendar...
          </div>
        ) : (
          <div className="grid grid-cols-7 gap-px bg-slate-200 dark:bg-slate-800 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div
                key={day}
                className="py-2.5 bg-slate-100 dark:bg-slate-800/90 text-center text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
              >
                {day}
              </div>
            ))}

            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div
                key={`empty-${i}`}
                className="min-h-[85px] sm:min-h-[105px] p-2 bg-slate-50/50 dark:bg-slate-900/40 select-none"
              />
            ))}

            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const dayEvents = eventsByDate[dateStr] || [];
              const hasEvents = dayEvents.length > 0;
              const isTodayIst = dateStr === istToday.isoDate;

              return (
                <div
                  key={`day-${day}`}
                  onClick={() => handleDayClick(day)}
                  className={`min-h-[85px] sm:min-h-[105px] p-2 transition-colors flex flex-col justify-between ${
                    isTodayIst ? 'bg-amber-50/30 dark:bg-amber-950/15' : 'bg-white dark:bg-slate-900'
                  } ${
                    hasEvents
                      ? 'cursor-pointer hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20'
                      : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-bold font-mono ${
                        isTodayIst
                          ? 'px-1.5 py-0.5 rounded bg-amber-500 text-white shadow-sm'
                          : hasEvents
                            ? 'w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm'
                            : 'text-slate-700 dark:text-slate-300 pl-1'
                      }`}
                    >
                      {day}
                    </span>
                    {hasEvents && (
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 mt-1">
                    {dayEvents.slice(0, 2).map((evt, idx) => (
                      <div
                        key={evt._id || evt.id || idx}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border truncate ${phaseBadgeClasses(evt.datePhase)}`}
                        title={`${evt.companyName} (${evt.symbol}) - ₹${evt.dividendPerShare ?? '—'} [${evt.source}]`}
                      >
                        <strong>{evt.symbol}</strong>: ₹{evt.dividendPerShare ?? '—'}
                      </div>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="text-[9px] text-slate-400 block pl-1">
                        +{dayEvents.length - 2} more
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Monthly Events Summary Section */}
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-emerald-500" />
            Ex-Dividend Events in {monthNames[currentMonth]} {currentYear}
          </h2>
          <span className="text-xs text-slate-400 font-mono">
            {monthEvents.length} Announcements
          </span>
        </div>

        {monthEvents.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            No official published{isAuthenticated ? ' or Upstox-detected personal' : ''} dividend ex-dates found in {monthNames[currentMonth]} {currentYear}. Use the month navigation above to inspect other months.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {monthEvents.map((evt, idx) => {
              const isOfficial = evt.source === 'OFFICIAL' || evt.originType === 'PUBLIC_OFFICIAL';
              const phase = evt.datePhase || classifyDividendDatePhase(evt.exDate || evt.exDividendDate, evt.eventStatus);
              return (
                <div
                  key={evt._id || evt.id || idx}
                  onClick={() => {
                    const iso = toCalendarIsoDate(evt.exDate || evt.exDividendDate);
                    setSelectedDayEvents([evt]);
                    setSelectedDateString(iso);
                  }}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 hover:border-emerald-500/50 cursor-pointer transition space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-sm text-slate-900 dark:text-white block">
                        {evt.companyName || evt.isin}
                      </span>
                      <span className="text-xs font-mono text-slate-400 block">
                        {evt.symbol} • {evt.exchange}{evt.isin ? ` • ${evt.isin}` : ''}
                      </span>
                    </div>
                    <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400 text-sm shrink-0">
                      {evt.dividendPerShare != null ? formatCurrency(evt.dividendPerShare) : '—'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${phaseBadgeClasses(phase)}`}>
                      {phase.replace(/_/g, ' ')}
                    </span>
                    {isOfficial ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        <ShieldCheck className="w-2.5 h-2.5" />
                        OFFICIAL
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                        <Radio className="w-2.5 h-2.5" />
                        UPSTOX REPORTED
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      {evt.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'PENDING VERIFICATION'}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Ex-Date: <strong className="text-slate-800 dark:text-slate-200">{formatOptionalDate(evt.exDate || evt.exDividendDate, 'Not provided')}</strong></span>
                    <span>Pay: <strong className="text-slate-700 dark:text-slate-300">{formatOptionalDate(evt.paymentDate, 'Not announced')}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal */}
      {selectedDayEvents && (
        <CalendarDayModal
          date={selectedDateString}
          events={selectedDayEvents}
          onClose={() => {
            setSelectedDayEvents(null);
            setSelectedDateString(null);
          }}
        />
      )}
    </div>
  );
}
