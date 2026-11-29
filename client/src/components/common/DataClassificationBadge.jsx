import React from 'react';
import { Clock, Database, Radio, RefreshCw, AlertCircle } from 'lucide-react';

export default function DataClassificationBadge({
  classification = 'END_OF_DAY',
  delayMinutes = 0,
  source = '',
  className = '',
}) {
  let badgeColor = 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  let label = 'EOD Close';
  let icon = <Database className="w-3 h-3" />;

  switch (classification) {
    case 'REAL_TIME':
      badgeColor = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      label = 'Real-time';
      icon = <Radio className="w-3 h-3 text-emerald-500 animate-pulse" />;
      break;
    case 'DELAYED':
      badgeColor = 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      label = `Delayed (${delayMinutes || 15}m)`;
      icon = <Clock className="w-3 h-3" />;
      break;
    case 'CACHED':
      badgeColor = 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      label = 'Cached Quote';
      icon = <RefreshCw className="w-3 h-3" />;
      break;
    case 'DEMO':
      badgeColor = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700';
      label = 'Simulated Reference';
      icon = <Database className="w-3 h-3" />;
      break;
    case 'UNAVAILABLE':
      badgeColor = 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      label = 'Price Unavailable';
      icon = <AlertCircle className="w-3 h-3" />;
      break;
    default:
      badgeColor = 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      label = 'EOD Reference';
      icon = <Database className="w-3 h-3" />;
      break;
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${badgeColor} ${className}`}
      title={source ? `Classification: ${classification} | Source: ${source}` : `Data status: ${classification}`}
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}
