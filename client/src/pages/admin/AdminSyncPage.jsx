import React, { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRight,
  Database,
  ExternalLink,
  Sliders,
  ShieldAlert,
  FileCheck,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import syncService from '../../services/syncService';

export default function AdminSyncPage() {
  const [activeTab, setActiveTab] = useState('conflicts'); // 'conflicts' | 'logs' | 'sources'
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [statusData, setStatusData] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [conflictFilter, setConflictFilter] = useState('Pending');
  const [searchSymbol, setSearchSymbol] = useState('');
  const [message, setMessage] = useState(null); // { type: 'success' | 'error', text: '' }

  // Custom merge modal state
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [selectedConflict, setSelectedConflict] = useState(null);
  const [customMergeData, setCustomMergeData] = useState({
    dividendPerShare: '',
    dividendType: 'Interim',
    exDividendDate: '',
    recordDate: '',
    paymentDate: '',
    notes: '',
  });

  // Action processing state
  const [resolvingId, setResolvingId] = useState(null);

  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const [statusRes, conflictsRes, logsRes] = await Promise.all([
        syncService.getSyncStatus(),
        syncService.getConflicts({ status: conflictFilter, search: searchSymbol }),
        syncService.getSyncLogs({ limit: 10 }),
      ]);

      setStatusData(statusRes.data);
      setConflicts(conflictsRes.data);
      setLogs(logsRes.data);
    } catch (err) {
      console.error('Failed to load sync dashboard data:', err);
      setMessage({ type: 'error', text: err.response?.data?.message || err.message });
    } finally {
      setLoading(false);
    }
  }, [conflictFilter, searchSymbol]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Trigger manual sync
  const handleTriggerSync = async () => {
    try {
      setSyncing(true);
      setMessage(null);
      const res = await syncService.triggerSync();
      setMessage({
        type: 'success',
        text: `Sync finished: ${res.data.summary.newInserted} new announcements ingested, ${res.data.summary.duplicatesSkipped} duplicates skipped, ${res.data.summary.conflictsDetected} conflicts queued.`,
      });
      await fetchDashboardData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || 'Synchronization failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  // Resolve conflict
  const handleResolveConflict = async (conflictId, action, customData = {}, notes = '') => {
    try {
      setResolvingId(conflictId);
      setMessage(null);
      const res = await syncService.resolveConflict(conflictId, { action, customData, notes });
      setMessage({ type: 'success', text: res.message });
      if (mergeModalOpen) setMergeModalOpen(false);
      await fetchDashboardData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || 'Failed to resolve conflict.',
      });
    } finally {
      setResolvingId(null);
    }
  };

  const openMergeModal = (conflict) => {
    setSelectedConflict(conflict);
    setCustomMergeData({
      dividendPerShare: conflict.incomingSnapshot.dividendPerShare || conflict.existingSnapshot.dividendPerShare,
      dividendType: conflict.incomingSnapshot.dividendType || conflict.existingSnapshot.dividendType,
      exDividendDate: conflict.incomingSnapshot.exDividendDate ? conflict.incomingSnapshot.exDividendDate.slice(0, 10) : '',
      recordDate: conflict.incomingSnapshot.recordDate ? conflict.incomingSnapshot.recordDate.slice(0, 10) : '',
      paymentDate: conflict.incomingSnapshot.paymentDate ? conflict.incomingSnapshot.paymentDate.slice(0, 10) : '',
      notes: '',
    });
    setMergeModalOpen(true);
  };

  const getConflictTypeBadge = (type) => {
    switch (type) {
      case 'AMOUNT_MISMATCH':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-rose-500/10 text-rose-500 border border-rose-500/20">Amount Mismatch</span>;
      case 'DATE_MISMATCH':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-amber-500/10 text-amber-500 border border-amber-500/20">Date Mismatch</span>;
      case 'MANUAL_RECORD_COLLISION':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-purple-500/10 text-purple-500 border border-purple-500/20">Manual Record Collision</span>;
      case 'TYPE_MISMATCH':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-blue-500/10 text-blue-500 border border-blue-500/20">Type Mismatch</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-orange-500/10 text-orange-500 border border-orange-500/20">Multiple Differences</span>;
    }
  };

  const getLogStatusBadge = (status) => {
    switch (status) {
      case 'Success':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" /> Success
          </span>
        );
      case 'Partial':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-500/10 text-amber-500 border border-amber-500/20">
            <AlertTriangle className="w-3 h-3" /> Partial
          </span>
        );
      case 'Failed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-rose-500/10 text-rose-500 border border-rose-500/20">
            <XCircle className="w-3 h-3" /> Failed
          </span>
        );
      case 'In_Progress':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-blue-500/10 text-blue-500 border border-blue-500/20 animate-pulse">
            <RefreshCw className="w-3 h-3 animate-spin" /> In Progress
          </span>
        );
      default:
        return <span className="text-xs text-slate-400">{status}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <RefreshCw className={`w-6 h-6 text-emerald-500 ${syncing ? 'animate-spin' : ''}`} />
            Automated Dividend Ingestion & Conflicts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Permitted exchange corporate feeds (NSE/BSE), normalization, duplicate filtering, and administrator conflict review.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTriggerSync}
            disabled={syncing || loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Synchronizing Feeds...' : 'Sync Now'}
          </button>
        </div>
      </div>

      {/* Alert banner */}
      {message && (
        <div
          className={`p-3 rounded-lg text-xs font-medium flex items-center justify-between border ${
            message.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
              : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
          }`}
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-xs opacity-70 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {/* Overview Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Last Sync */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Last Synchronization</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {statusData?.lastSync?.syncCompletedAt
                ? new Date(statusData.lastSync.syncCompletedAt).toLocaleTimeString()
                : 'Never'}
            </span>
            {statusData?.lastSync && getLogStatusBadge(statusData.lastSync.status)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">
            {statusData?.lastSync?.syncCompletedAt
              ? new Date(statusData.lastSync.syncCompletedAt).toLocaleDateString()
              : 'No synchronization executed yet'}
          </p>
        </div>

        {/* Card 2: Pending Conflicts */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Pending Conflicts</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-amber-500">
              {statusData?.pendingConflictsCount ?? 0}
            </span>
            <span className="text-xs text-slate-400">Awaiting Admin Review</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Manual records preserved</p>
        </div>

        {/* Card 3: Source Adapters */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Exchange Adapters</span>
            <Database className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {statusData?.sourceHealth?.length ?? 3}
            </span>
            <span className="text-xs text-emerald-500 font-medium">Configured & Active</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">NSE, BSE & Regulatory Filings</p>
        </div>

        {/* Card 4: Total Logged Syncs */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Audit Executions</span>
            <FileCheck className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {statusData?.totalLogs ?? 0}
            </span>
            <span className="text-xs text-slate-400">Runs Tracked</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Idempotent executions in DataSyncLog</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('conflicts')}
          className={`pb-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-colors ${
            activeTab === 'conflicts'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          Pending Conflicts Review
          {statusData?.pendingConflictsCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500 text-white font-bold">
              {statusData.pendingConflictsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`pb-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-colors ${
            activeTab === 'logs'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          <Clock className="w-4 h-4" />
          Sync Execution History
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sources')}
          className={`pb-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-colors ${
            activeTab === 'sources'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          <Database className="w-4 h-4" />
          Exchange Adapters & Licensing
        </button>
      </div>

      {/* TAB 1: CONFLICTS */}
      {activeTab === 'conflicts' && (
        <div className="space-y-4">
          {/* Conflict Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Filter:</span>
              {['Pending', 'Resolved', 'All'].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setConflictFilter(status)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    conflictFilter === status
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-64">
              <input
                type="text"
                placeholder="Search symbol or company..."
                value={searchSymbol}
                onChange={(e) => setSearchSymbol(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Conflict List */}
          {conflicts.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
              <p className="text-xs font-semibold text-slate-900 dark:text-white">No Conflicts Detected</p>
              <p className="text-[11px] text-slate-400 mt-1">
                All incoming corporate announcements match existing records or were cleanly ingested as drafts.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {conflicts.map((conflict) => (
                <div
                  key={conflict._id}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
                >
                  {/* Top Bar of Conflict Card */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-3">
                    <div className="flex items-center gap-3">
                      <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-bold text-xs text-slate-900 dark:text-white">
                        {conflict.exchange}:{conflict.stockSymbol}
                      </span>
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                          {conflict.companyName}
                        </h3>
                        <p className="text-[10px] text-slate-400">
                          Detected on {new Date(conflict.createdAt).toLocaleString()} from {conflict.sourceName}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {getConflictTypeBadge(conflict.conflictType)}
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold ${
                          conflict.status === 'Pending'
                            ? 'bg-amber-500/10 text-amber-500'
                            : 'bg-emerald-500/10 text-emerald-500'
                        }`}
                      >
                        {conflict.status}
                      </span>
                    </div>
                  </div>

                  {/* Side-by-Side Comparison Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    {/* Existing Record */}
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200/50 dark:border-slate-700/50">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Current Record ({conflict.existingSnapshot?.origin || 'Database'})
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Status: {conflict.existingSnapshot?.publicationStatus || 'Draft'}
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Dividend / Share:</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            ₹{conflict.existingSnapshot?.dividendPerShare?.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Type:</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {conflict.existingSnapshot?.dividendType}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Ex-Dividend Date:</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {conflict.existingSnapshot?.exDividendDate
                              ? new Date(conflict.existingSnapshot.exDividendDate).toLocaleDateString()
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Record Date:</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {conflict.existingSnapshot?.recordDate
                              ? new Date(conflict.existingSnapshot.recordDate).toLocaleDateString()
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Financial Year:</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {conflict.existingSnapshot?.financialYear}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Incoming Feed */}
                    <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-amber-500/20">
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          Incoming Feed ({conflict.sourceName})
                        </span>
                        <span className="text-[10px] text-amber-500">Unverified Feed</span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Dividend / Share:</span>
                          <span
                            className={`font-semibold ${
                              conflict.conflictingFields.some((c) => c.field === 'dividendPerShare')
                                ? 'text-amber-500 font-bold underline'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            ₹{conflict.incomingSnapshot?.dividendPerShare?.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Type:</span>
                          <span
                            className={
                              conflict.conflictingFields.some((c) => c.field === 'dividendType')
                                ? 'text-amber-500 font-bold underline'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {conflict.incomingSnapshot?.dividendType}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Ex-Dividend Date:</span>
                          <span
                            className={
                              conflict.conflictingFields.some((c) => c.field === 'exDividendDate')
                                ? 'text-amber-500 font-bold underline'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {conflict.incomingSnapshot?.exDividendDate
                              ? new Date(conflict.incomingSnapshot.exDividendDate).toLocaleDateString()
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Record Date:</span>
                          <span
                            className={
                              conflict.conflictingFields.some((c) => c.field === 'recordDate')
                                ? 'text-amber-500 font-bold underline'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {conflict.incomingSnapshot?.recordDate
                              ? new Date(conflict.incomingSnapshot.recordDate).toLocaleDateString()
                              : 'N/A'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Financial Year:</span>
                          <span className="text-slate-800 dark:text-slate-200">
                            {conflict.incomingSnapshot?.financialYear}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Conflicting Fields Diff Explanations */}
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/20 text-[11px] text-slate-500 border border-slate-100 dark:border-slate-800">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Detected Differences: </span>
                    {conflict.conflictingFields?.map((c, idx) => (
                      <span key={idx} className="mr-3">
                        • {c.description}
                      </span>
                    ))}
                  </div>

                  {/* Resolution Actions */}
                  {conflict.status === 'Pending' ? (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                      <button
                        type="button"
                        disabled={resolvingId === conflict._id}
                        onClick={() =>
                          handleResolveConflict(conflict._id, 'Keep_Existing', {}, 'Admin retained existing record.')
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors"
                      >
                        Keep Existing Record
                      </button>

                      <button
                        type="button"
                        disabled={resolvingId === conflict._id}
                        onClick={() =>
                          handleResolveConflict(conflict._id, 'Apply_Incoming', {}, 'Admin applied incoming feed values.')
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors"
                      >
                        Apply Incoming Feed
                      </button>

                      <button
                        type="button"
                        disabled={resolvingId === conflict._id}
                        onClick={() => openMergeModal(conflict)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition-colors"
                      >
                        Custom Merge...
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-emerald-500 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <span>
                        Resolved via <strong>{conflict.resolutionAction}</strong> by {conflict.resolvedBy} on{' '}
                        {new Date(conflict.resolvedAt).toLocaleString()}
                      </span>
                      {conflict.resolutionNotes && <span className="italic">"{conflict.resolutionNotes}"</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EXECUTION LOGS */}
      {activeTab === 'logs' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              DataSyncLog History
            </h2>
            <span className="text-[11px] text-slate-400">Showing recent 10 executions</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-400 text-[11px] border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Started</th>
                  <th className="py-2.5 px-4 font-semibold">Source</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Fetched</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Inserted</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Duplicates</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Conflicts</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-6 text-center text-slate-400">
                      No synchronization logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/20">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {new Date(log.syncStartedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white truncate max-w-xs">
                        {log.source}
                      </td>
                      <td className="py-3 px-4">{getLogStatusBadge(log.status)}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300">
                        {log.recordsFetched}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                        {log.recordsInserted}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500">
                        {log.recordsUpdated || log.logDetails?.duplicatesSkipped || 0}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-amber-500 font-semibold">
                        {log.conflictsFound}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-400 text-[11px]">
                        {log.logDetails?.durationMs ? `${log.logDetails.durationMs}ms` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: EXCHANGE ADAPTERS & LICENSING */}
      {activeTab === 'sources' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* NSE Adapter */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-slate-900 dark:text-white">NSE Corporate Feed</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  Production Gated
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                National Stock Exchange of India corporate actions feed. Automated web portal querying is disabled for production synchronization.
              </p>
              <div className="text-[10px] text-slate-500 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                <div>• Compliance: <strong>NSE Data & Analytics License Required</strong></div>
                <div>• Endpoint: <code>https://www.nseindia.com/api/...</code></div>
                <div>• Status: Active for Testing (Mock) | Gated in Prod</div>
                <div>• Interface: Preserved for <code>NSE_DATA_LICENSE_KEY</code></div>
              </div>
            </div>

            {/* BSE Adapter */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-slate-900 dark:text-white">BSE Corporate Feed</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  Production Gated
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Bombay Stock Exchange corporate action feed for equities. Public web backend endpoint is gated for production compliance.
              </p>
              <div className="text-[10px] text-slate-500 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                <div>• Compliance: <strong>BSE Data Licensing Contract Required</strong></div>
                <div>• Endpoint: <code>https://api.bseindia.com/...</code></div>
                <div>• Status: Active for Testing (Mock) | Gated in Prod</div>
                <div>• Interface: Preserved for <code>BSE_DATA_LICENSE_KEY</code></div>
              </div>
            </div>

            {/* Verified Corporate Filings */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-slate-900 dark:text-white">Audited Filings</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                  Compliant & Active
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Company regulatory press releases and audited disclosures. Fully permitted for development, testing, and verified production ingestion.
              </p>
              <div className="text-[10px] text-slate-500 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                <div>• Compliance: <strong>Public Regulatory Disclosures (Permitted)</strong></div>
                <div>• Environments: Dev, Test, Production</div>
                <div>• Precedence: Secondary to manual administrator input</div>
              </div>
            </div>
          </div>

          {/* Compliance & Terms Notice */}
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-slate-700 dark:text-slate-300 space-y-2">
            <h4 className="font-semibold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-500" /> Data Source Compliance Gate Enforced
            </h4>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              In accordance with SEBI guidelines and exchange intellectual property policies, direct automated scraping or querying of undocumented public web portal endpoints (<code>nseindia.com</code> and <code>api.bseindia.com</code>) is <strong>disabled for production synchronization</strong> until official commercial licensing agreements are established. All adapter interfaces remain fully preserved to allow seamless activation upon setting <code>NSE_DATA_LICENSE_KEY</code> or <code>BSE_DATA_LICENSE_KEY</code>. Testing and development remain fully operational using verified corporate disclosures and mock feeds.
            </p>
          </div>
        </div>
      )}

      {/* CUSTOM MERGE MODAL */}
      {mergeModalOpen && selectedConflict && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Custom Merge: {selectedConflict.stockSymbol}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Select and merge specific fields between existing and incoming corporate data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleResolveConflict(
                  selectedConflict._id,
                  'Custom_Merge',
                  customMergeData,
                  customMergeData.notes || 'Admin custom merge'
                );
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dividend / Share (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={customMergeData.dividendPerShare}
                    onChange={(e) =>
                      setCustomMergeData({ ...customMergeData, dividendPerShare: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dividend Type
                  </label>
                  <select
                    value={customMergeData.dividendType}
                    onChange={(e) =>
                      setCustomMergeData({ ...customMergeData, dividendType: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="Interim">Interim</option>
                    <option value="Final">Final</option>
                    <option value="Special">Special</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ex-Dividend Date
                  </label>
                  <input
                    type="date"
                    required
                    value={customMergeData.exDividendDate}
                    onChange={(e) =>
                      setCustomMergeData({ ...customMergeData, exDividendDate: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Record Date
                  </label>
                  <input
                    type="date"
                    value={customMergeData.recordDate}
                    onChange={(e) =>
                      setCustomMergeData({ ...customMergeData, recordDate: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Resolution Notes / Regulatory Filing Reference
                </label>
                <textarea
                  rows="2"
                  placeholder="e.g. Verified with SEBI corporate action disclosure dated 2026-03-24"
                  value={customMergeData.notes}
                  onChange={(e) =>
                    setCustomMergeData({ ...customMergeData, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setMergeModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                >
                  Save Custom Merged Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
