import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Trash2,
  Edit,
  Eye,
  EyeOff,
  RefreshCw,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ExternalLink,
  X,
  Send,
  Building2,
  IndianRupee,
  Calendar,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import dividendService from '../../services/dividendService';

export default function AdminDividendsPage() {
  const navigate = useNavigate();

  // Records & Pagination State
  const [dividends, setDividends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // Filter & Search Controls
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(''); // '' (all), 'Draft', 'Published'
  const [exchangeFilter, setExchangeFilter] = useState(''); // '' (all), 'NSE', 'BSE'
  const [sortBy, setSortBy] = useState('announcementDate');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  // Action states (Delete modal & quick edit modal)
  const [deletingRecord, setDeletingRecord] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);

  // Fetch admin dividends
  const fetchDividends = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        page,
        limit,
        search: search.trim() || undefined,
        publicationStatus: statusFilter || undefined,
        exchange: exchangeFilter || undefined,
        sortBy,
        sortOrder,
      };

      const res = await dividendService.getAdminDividends(params);
      if (res?.success) {
        setDividends(res.data || []);
        if (res.pagination) {
          setPagination(res.pagination);
        }
      }
    } catch (err) {
      console.error('[AdminDividends] Fetch error:', err);
      setError(err.message || 'Failed to retrieve dividend records from server.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, statusFilter, exchangeFilter, sortBy, sortOrder]);

  useEffect(() => {
    fetchDividends();
  }, [fetchDividends]);

  // Publish handler
  const handlePublish = async (id, companyName) => {
    setActionLoadingId(id);
    setError(null);
    setSuccess(null);
    try {
      const res = await dividendService.publishDividend(id);
      if (res?.success) {
        setSuccess(`Filing for ${companyName} published successfully and is now live on the public tracker.`);
        fetchDividends();
      }
    } catch (err) {
      setError(err.message || 'Failed to publish dividend announcement.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Unpublish handler
  const handleUnpublish = async (id, companyName) => {
    setActionLoadingId(id);
    setError(null);
    setSuccess(null);
    try {
      const res = await dividendService.unpublishDividend(id);
      if (res?.success) {
        setSuccess(`Filing for ${companyName} unpublished and reverted to Draft. Removed from all public endpoints.`);
        fetchDividends();
      }
    } catch (err) {
      setError(err.message || 'Failed to unpublish dividend announcement.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Delete / Archive handler
  const confirmDelete = async () => {
    if (!deletingRecord) return;
    setDeleteLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await dividendService.deleteDividend(deletingRecord._id, {
        reason: deleteReason.trim() || undefined,
      });
      if (res?.success) {
        setSuccess(`Filing for ${deletingRecord.companyName} (${deletingRecord.stockSymbol}) archived successfully. Audit trail preserved.`);
        setDeletingRecord(null);
        setDeleteReason('');
        fetchDividends();
      }
    } catch (err) {
      setError(err.message || 'Failed to archive dividend record.');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-6 h-6 text-emerald-500" />
            <span>Dividend Announcements Management</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Manage corporate filings, review draft records, and control visibility on the public dividend tracker.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchDividends}
            disabled={loading}
            className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750 transition cursor-pointer"
            title="Refresh list"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <Link
            to="/admin/add-dividend"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add Announcement</span>
          </Link>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{success}</span>
          </div>
          <button onClick={() => setSuccess(null)} className="text-emerald-500 hover:text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search box */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by company name or stock symbol..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {search && (
              <button
                onClick={() => {
                  setSearch('');
                  setPage(1);
                }}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Publication Status Tabs */}
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start md:self-auto text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === ''
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All Status
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('Published');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg transition inline-flex items-center gap-1.5 ${
                statusFilter === 'Published'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>Published</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('Draft');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg transition inline-flex items-center gap-1.5 ${
                statusFilter === 'Draft'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>Drafts</span>
            </button>
          </div>

          {/* Exchange Filter */}
          <div className="flex items-center gap-2">
            <select
              value={exchangeFilter}
              onChange={(e) => {
                setExchangeFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All Exchanges</option>
              <option value="NSE">NSE Only</option>
              <option value="BSE">BSE Only</option>
            </select>

            {/* Sort Select */}
            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [sb, so] = e.target.value.split(':');
                setSortBy(sb);
                setSortOrder(so);
                setPage(1);
              }}
              className="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="announcementDate:desc">Announcement Date (Latest)</option>
              <option value="announcementDate:asc">Announcement Date (Oldest)</option>
              <option value="exDividendDate:desc">Ex-Dividend Date (Latest)</option>
              <option value="exDividendDate:asc">Ex-Dividend Date (Upcoming)</option>
              <option value="dividendPerShare:desc">Dividend Amount (Highest)</option>
              <option value="dividendPerShare:asc">Dividend Amount (Lowest)</option>
              <option value="companyName:asc">Company Name (A-Z)</option>
              <option value="createdAt:desc">Created Recently</option>
            </select>
          </div>
        </div>
      </div>

      {/* Dividends Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Company & Symbol</th>
                <th className="py-3 px-3">Exchange</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Dividend / Share</th>
                <th className="py-3 px-3">Ex-Date</th>
                <th className="py-3 px-3">Record Date</th>
                <th className="py-3 px-3">Payment Date</th>
                <th className="py-3 px-3">Visibility</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                    <span>Loading dividend announcements...</span>
                  </td>
                </tr>
              ) : dividends.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <Database className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                    <p className="font-semibold text-slate-600 dark:text-slate-300">No dividend announcements found</p>
                    <p className="text-[11px] mt-1 text-slate-400">
                      {search || statusFilter || exchangeFilter
                        ? 'Try clearing your search filters to view records.'
                        : 'Click "Add Announcement" above to create your first corporate dividend filing.'}
                    </p>
                  </td>
                </tr>
              ) : (
                dividends.map((item) => {
                  const isPublished = item.publicationStatus === 'Published';
                  const isActionLoading = actionLoadingId === item._id;

                  return (
                    <tr
                      key={item._id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                    >
                      {/* Company & Symbol */}
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {item.companyName}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            {item.stockSymbol}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {item.financialYear}
                          </span>
                        </div>
                      </td>

                      {/* Exchange */}
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                            item.exchange === 'NSE'
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900'
                              : 'bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-900'
                          }`}
                        >
                          {item.exchange}
                        </span>
                      </td>

                      {/* Type */}
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {item.dividendType}
                        </span>
                      </td>

                      {/* Dividend / Share */}
                      <td className="py-3 px-3">
                        <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                          ₹{Number(item.dividendPerShare).toFixed(2)}
                        </span>
                        {item.dividendYield > 0 && (
                          <span className="text-[10px] text-slate-400 block font-mono">
                            {item.dividendYield}% Yield
                          </span>
                        )}
                      </td>

                      {/* Ex-Date */}
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {item.exDividendDate ? item.exDividendDate.split('T')[0] : '—'}
                      </td>

                      {/* Record Date */}
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                        {item.recordDate ? item.recordDate.split('T')[0] : '—'}
                      </td>

                      {/* Payment Date */}
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                        {item.paymentDate ? item.paymentDate.split('T')[0] : '—'}
                      </td>

                      {/* Visibility Status Badge */}
                      <td className="py-3 px-3">
                        {isPublished ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Live (Published)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>Draft (Hidden)</span>
                          </span>
                        )}
                        {item.hasConflict && (
                          <Link
                            to="/admin/sync"
                            className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-600 border border-rose-200 dark:border-rose-900 block w-fit hover:underline"
                            title="Feed Conflict Detected — Click to review"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            <span>Conflict Pending</span>
                          </Link>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Publish/Unpublish toggle */}
                          {isPublished ? (
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handleUnpublish(item._id, item.companyName)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition cursor-pointer"
                              title="Unpublish (revert to Draft)"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handlePublish(item._id, item.companyName)}
                              className="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition cursor-pointer"
                              title="Publish announcement immediately"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Edit button */}
                          <Link
                            to={`/admin/dividends/edit/${item._id}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition"
                            title="Edit filing details"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Link>

                          {/* Delete button */}
                          <button
                            type="button"
                            onClick={() => setDeletingRecord(item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                            title="Delete filing record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {pagination.total > 0 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div>
              Showing <span className="font-semibold text-slate-800 dark:text-slate-200">{(page - 1) * limit + 1}</span> to{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {Math.min(page * limit, pagination.total)}
              </span>{' '}
              of <span className="font-semibold text-slate-800 dark:text-slate-200">{pagination.total}</span> filings
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              <span className="px-3 py-1 font-mono font-semibold text-slate-700 dark:text-slate-300">
                Page {page} of {pagination.totalPages}
              </span>

              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Delete / Archive Confirmation Modal */}
      {deletingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="w-full max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Archive Corporate Announcement
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Regulatory financial filing will be archived with full audit preservation.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDeletingRecord(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
              <div>
                Company: <strong className="text-slate-800 dark:text-slate-200">{deletingRecord.companyName}</strong>
              </div>
              <div>
                Symbol: <strong className="font-mono text-slate-800 dark:text-slate-200">{deletingRecord.stockSymbol}</strong> ({deletingRecord.exchange})
              </div>
              <div>
                Dividend: <strong className="font-mono text-emerald-600 dark:text-emerald-400">₹{Number(deletingRecord.dividendPerShare).toFixed(2)}</strong> ({deletingRecord.dividendType})
              </div>
              <div>
                Ex-Dividend Date: <strong className="font-mono text-slate-800 dark:text-slate-200">{deletingRecord.exDividendDate?.split('T')[0]}</strong>
              </div>
              <div>
                Current Visibility: <strong className={deletingRecord.publicationStatus === 'Published' ? 'text-emerald-600' : 'text-amber-600'}>{deletingRecord.publicationStatus}</strong>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Reason for Archival / Removal (Optional)
              </label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Cancelled by company board circular"
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              Note: The announcement will be immediately removed from the live website, calendar, and public statistics.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deleteLoading}
                onClick={() => setDeletingRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={deleteLoading}
                onClick={confirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deleteLoading ? 'Archiving...' : 'Archive Announcement'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
