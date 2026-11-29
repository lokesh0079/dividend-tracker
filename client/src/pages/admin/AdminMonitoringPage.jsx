import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Database,
  Cpu,
  Lock,
  Unlock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Bell,
  RefreshCw,
  Clock,
  Check,
  ExternalLink,
} from 'lucide-react';
import monitoringService from '../../services/monitoringService';

export default function AdminMonitoringPage() {
  const [monitoring, setMonitoring] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const loadData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [monRes, notifRes] = await Promise.all([
        monitoringService.getMonitoring(),
        monitoringService.getAdminNotifications({ limit: 30 }),
      ]);

      if (monRes?.success) {
        setMonitoring(monRes.data);
      }
      if (notifRes?.success) {
        setNotifications(notifRes.data.notifications || []);
        setUnreadCount(notifRes.data.unreadCount || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load monitoring data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await monitoringService.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await monitoringService.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const appHealth = monitoring?.applicationHealth || {};
  const dbReady = monitoring?.databaseReadiness || {};
  const jobHealth = monitoring?.backgroundJobHealth || {};
  const lockInfo = jobHealth?.distributedLock || {};

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-500" />
            <span>Operational Monitoring &amp; Alerts</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Real-time separation of application health, database readiness, distributed sync locks, and administrator alerts.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Telemetry'}</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs">
          {error}
        </div>
      )}

      {/* 3-Layer Health Separation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Application Health */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Application Health</span>
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 shrink-0">
              {appHealth.status || 'healthy'}
            </span>
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
            Uptime: {appHealth.uptimeSeconds ?? 0}s
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            Runtime: {appHealth.nodeVersion || 'Node.js'}
          </div>
        </div>

        {/* 2. Database Readiness */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Database className="w-4 h-4 text-blue-500 shrink-0" />
              <span>Database Readiness</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                dbReady.ready
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
              }`}
            >
              {dbReady.ready ? 'Ready' : 'Offline'}
            </span>
          </div>
          <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white capitalize">
            {dbReady.state || 'disconnected'}
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            DB: {dbReady.databaseName || 'dividend_tracker'}
          </div>
        </div>

        {/* 3. Background Job Health */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-purple-500 shrink-0" />
              <span>Background Job Health</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                jobHealth.status === 'healthy'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                  : jobHealth.status === 'degraded'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
              }`}
            >
              {jobHealth.status || 'unknown'}
            </span>
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            {lockInfo.locked ? (
              <>
                <Lock className="w-4 h-4 text-amber-500" />
                <span>Distributed Lock Held</span>
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4 text-emerald-500" />
                <span>Scheduler Idle (Unlocked)</span>
              </>
            )}
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            Auto-Sync: {jobHealth.scheduler?.schedulerEnabled ? 'Enabled' : 'Manual Only'} · Recent Retries: {jobHealth.totalRetriesRecent ?? 0}
          </div>
        </div>
      </div>

      {/* Run Telemetry: Last Success, Last Failure, Running Jobs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>Last Successful Run</span>
          </div>
          {jobHealth.lastSuccessfulRun ? (
            <div className="space-y-1 text-xs">
              <div className="font-mono font-bold text-slate-900 dark:text-white">
                {new Date(jobHealth.lastSuccessfulRun.syncStartedAt).toLocaleString('en-IN')}
              </div>
              <div className="text-slate-500 font-mono">
                Duration: {jobHealth.lastSuccessfulRun.logDetails?.durationMs ?? 0} ms · Fetched: {jobHealth.lastSuccessfulRun.recordsFetched}
              </div>
              <div className="text-slate-400 text-[11px] truncate">
                Source: {jobHealth.lastSuccessfulRun.source}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No successful sync runs recorded yet.</p>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400 mb-2">
            <XCircle className="w-4 h-4" />
            <span>Last Failed / Partial Run</span>
          </div>
          {jobHealth.lastFailedRun ? (
            <div className="space-y-1 text-xs">
              <div className="font-mono font-bold text-slate-900 dark:text-white">
                {new Date(jobHealth.lastFailedRun.syncStartedAt).toLocaleString('en-IN')} ({jobHealth.lastFailedRun.status})
              </div>
              <div className="text-rose-500 text-[11px] line-clamp-2">
                {jobHealth.lastFailedRun.errorMessage || 'Job failed'}
              </div>
              <div className="text-slate-400 font-mono text-[10px]">
                Retries: {jobHealth.lastFailedRun.logDetails?.totalRetries ?? 0}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No failed sync runs recorded.</p>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-600 dark:text-blue-400 mb-2">
            <RefreshCw className="w-4 h-4" />
            <span>Current Running Jobs ({jobHealth.currentRunningJobs?.length || 0})</span>
          </div>
          {jobHealth.currentRunningJobs?.length > 0 ? (
            <div className="space-y-2">
              {jobHealth.currentRunningJobs.map((job) => (
                <div key={job._id} className="text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800 font-mono">
                  <div className="font-bold text-slate-900 dark:text-white">{job.source}</div>
                  <div className="text-[10px] text-slate-400">
                    Started: {new Date(job.syncStartedAt).toLocaleTimeString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">No background jobs currently executing.</p>
          )}
        </div>
      </div>

      {/* Administrator Notification Centre */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Administrator Notification Centre
            </h2>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                {unreadCount} Unread
              </span>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No administrator notifications recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((n) => (
              <div
                key={n._id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  !n.isRead ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />}
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{n.title}</span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {n.type}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {new Date(n.createdAt).toLocaleString('en-IN')}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {n.link && (
                    <Link
                      to={n.link}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                    >
                      <span>Inspect</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                  {!n.isRead && (
                    <button
                      onClick={() => handleMarkRead(n._id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Source Adapters Health Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Source Adapter Availability &amp; Compliance
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase font-mono text-[10px]">
              <tr>
                <th className="px-4 py-3">Adapter ID</th>
                <th className="px-4 py-3">Source Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Compliance / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(jobHealth.sourceAdapters || []).map((adapter) => (
                <tr key={adapter.sourceId}>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                    {adapter.sourceId}
                  </td>
                  <td className="px-4 py-3">{adapter.sourceName}</td>
                  <td className="px-4 py-3">
                    {adapter.isAvailable ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                        Available
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                        Disabled (Compliance Gate)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500 text-[11px]">
                    {adapter.complianceNote || adapter.description || 'Operational'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Operational Errors */}
      {jobHealth.recentErrors?.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Operational Errors
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {jobHealth.recentErrors.map((errLog) => (
              <div key={errLog._id} className="p-4 text-xs space-y-1">
                <div className="flex items-center justify-between font-mono">
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    {errLog.source} ({errLog.status})
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {new Date(errLog.syncStartedAt).toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{errLog.errorMessage}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
