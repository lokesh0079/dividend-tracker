import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard, 
  Database, 
  ListPlus, 
  RefreshCw, 
  FileText, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  ShieldCheck, 
  Layers, 
  Building2,
  Calendar,
  IndianRupee,
  ArrowRight,
  Send,
  EyeOff
} from 'lucide-react';
import { Link } from 'react-router-dom';
import authService from '../../services/authService';
import { useAuth } from '../../context/AuthContext';

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState(null);
  const [dbStatus, setDbStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authService.getAdminOverview();
      if (res?.success && res.data) {
        setMetrics(res.data);
        setDbStatus(res.databaseStatus);
      }
    } catch (err) {
      console.warn('[AdminDashboard] Error fetching overview metrics:', err.message);
      setError(err.message || 'Failed to load administrator metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <LayoutDashboard className="w-6 h-6 text-emerald-500" />
            <span>Admin Console Overview</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Welcome back, <strong className="text-slate-700 dark:text-slate-200">{user?.name || 'Administrator'}</strong>. Monitor corporate action filings, manage drafts, and review live publication status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchOverview}
            type="button"
            disabled={loading}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750 transition shadow-sm cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>

          <Link
            to="/admin/add-dividend"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition"
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Add Dividend</span>
          </Link>
        </div>
      </div>

      {/* Database & Session Status Pill */}
      {dbStatus && (
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-mono">
            <span
              className={`w-2 h-2 rounded-full ${
                dbStatus.state === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span>MongoDB: {dbStatus.state}</span>
          </span>
          <span className="text-[11px]">Role: <strong className="text-emerald-600 dark:text-emerald-400 font-mono uppercase">{user?.role}</strong></span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Pending Conflict Alert Banner */}
      {metrics?.conflictCount > 0 && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-400 font-medium">
            <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />
            <span>
              <strong>{metrics.conflictCount} data conflict(s)</strong> detected between automated exchange feeds and existing records. Manual records are protected.
            </span>
          </div>
          <Link
            to="/admin/sync"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold self-start sm:self-auto shadow-sm transition"
          >
            <span>Review & Resolve</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Total Filings */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Total Filings</span>
            <FileText className="w-4 h-4 text-slate-400" />
          </div>
          <span className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono block">
            {loading ? '—' : metrics?.totalAnnouncements ?? 0}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            Total recorded in registry
          </span>
        </div>

        {/* Published Live */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Published Live</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <span className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono block">
            {loading ? '—' : metrics?.publishedCount ?? 0}
          </span>
          <span className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80 mt-1 block">
            Visible on public website
          </span>
        </div>

        {/* Pending Drafts */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Pending Drafts</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <span className="text-3xl font-extrabold text-amber-600 dark:text-amber-400 font-mono block">
            {loading ? '—' : metrics?.draftCount ?? 0}
          </span>
          <span className="text-[11px] text-amber-600/80 dark:text-amber-400/80 mt-1 block">
            Hidden from public views
          </span>
        </div>

        {/* Pending Review */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Requires Review</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <span className="text-3xl font-extrabold text-rose-600 dark:text-rose-400 font-mono block">
            {loading ? '—' : metrics?.pendingReviewCount ?? 0}
          </span>
          <span className="text-[11px] text-rose-600/80 dark:text-rose-400/80 mt-1 block">
            Pending verification check
          </span>
        </div>

        {/* Tracked Equities */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">Tracked Equities</span>
            <Building2 className="w-4 h-4 text-blue-500" />
          </div>
          <span className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono block">
            {loading ? '—' : metrics?.stocksTracked ?? 0}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            NSE & BSE stock records
          </span>
        </div>
      </div>

      {/* Recently Added Announcements */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-500" />
              <span>Recently Added Dividend Announcements</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Latest corporate action filings recorded in the database.
            </p>
          </div>
          <Link
            to="/admin/dividends"
            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            <span>View All Filings</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">
            <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            Loading recent filings...
          </div>
        ) : !metrics?.recentlyAdded || metrics.recentlyAdded.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No recent announcements recorded. Use &quot;Add Dividend&quot; to create one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Company & Symbol</th>
                  <th className="py-2.5 px-2">Exchange</th>
                  <th className="py-2.5 px-2">Type</th>
                  <th className="py-2.5 px-2">Amount</th>
                  <th className="py-2.5 px-2">Ex-Date</th>
                  <th className="py-2.5 px-2">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {metrics.recentlyAdded.map((item) => (
                  <tr key={item._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                        {item.companyName}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {item.stockSymbol}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[10px] font-bold">
                      {item.exchange}
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="px-2 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {item.dividendType}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{Number(item.dividendPerShare).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {item.exDividendDate ? item.exDividendDate.split('T')[0] : '—'}
                    </td>
                    <td className="py-2.5 px-2">
                      {item.publicationStatus === 'Published' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-2.5 h-2.5 text-emerald-500" />
                          <span>Live</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                          <Clock className="w-2.5 h-2.5 text-amber-500" />
                          <span>Draft</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Link
                        to="/admin/dividends"
                        className="text-[11px] font-semibold text-emerald-600 hover:underline"
                      >
                        Manage &rarr;
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sync Status Banner */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-emerald-500" />
            <span>Exchange Regulatory Data Feed Status</span>
          </h2>
          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
            {metrics?.lastSync?.status || 'Active'}
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Source: <strong className="text-slate-700 dark:text-slate-300">{metrics?.lastSync?.source || 'Exchange Filings'}</strong>. Conflict protection is strictly enforced: incoming feeds cannot overwrite manual admin filings, and discrepancies are automatically flagged for review.
        </p>
      </div>

      {/* Quick Action Navigation */}
      <div className="flex flex-wrap gap-3">
        <Link
          to="/admin/dividends"
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-sm transition"
        >
          <Database className="w-4 h-4" />
          <span>Manage Dividends (Phase 5)</span>
        </Link>
        <Link
          to="/admin/add-dividend"
          className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2 transition"
        >
          <ListPlus className="w-4 h-4" />
          <span>Add Announcement (Phase 5)</span>
        </Link>
        <Link
          to="/admin/sync"
          className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2 transition"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Sync Diagnostics</span>
        </Link>
      </div>
    </div>
  );
}
