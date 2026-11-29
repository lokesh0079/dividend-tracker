import React from 'react';
import { TrendingUp, ShieldCheck, ExternalLink, Heart } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Footer() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          {/* Brand info */}
          <div className="md:col-span-1 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white">
                <TrendingUp className="w-4 h-4" />
              </div>
              <span className="text-base font-bold text-slate-900 dark:text-white">
                Dividend<span className="text-emerald-500">Tracker</span>
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Live Indian stock market dividend announcements, ex-dates, yield calculations, and portfolio income analytics for NSE and BSE stocks.
            </p>
          </div>

          {/* Quick links */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-slate-200 mb-3">
              Navigation
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <Link to="/" className="hover:text-emerald-500 transition">Market Overview</Link>
              </li>
              <li>
                <Link to="/upcoming-dividends" className="hover:text-emerald-500 transition">Upcoming Dividends</Link>
              </li>
              <li>
                <Link to="/calendar" className="hover:text-emerald-500 transition">Dividend Calendar</Link>
              </li>
              <li>
                <Link to="/calculator" className="hover:text-emerald-500 transition">Dividend Calculator</Link>
              </li>
              <li>
                <Link to="/stocks" className="hover:text-emerald-500 transition">Stock Directory</Link>
              </li>
            </ul>
          </div>

          {/* Data Transparency & Sources */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-slate-200 mb-3">
              Data & Verification
            </h4>
            <ul className="space-y-2 text-xs">
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>NSE / BSE Corporate Filings</span>
              </li>
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Official Exchange Board Notices</span>
              </li>
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Transparent Timestamps</span>
              </li>
              <li>
                <Link to="/about" className="text-emerald-500 hover:underline">
                  Methodology & Disclaimers
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal / Disclaimer Notice */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] leading-relaxed">
            <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-1">
              Statutory Financial Disclaimer
            </span>
            Dividend Tracker is for informational and educational purposes only. Market data may be delayed. Yield calculations and income estimates do not guarantee future dividend distributions. Please consult a SEBI registered investment advisor before making financial decisions.
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 dark:text-slate-500 gap-3">
          <p>© {new Date().getFullYear()} Dividend Tracker. Built for the Indian Stock Market.</p>
          <div className="flex items-center gap-4">
            <Link to="/about" className="hover:text-slate-700 dark:hover:text-slate-300">Privacy & Terms</Link>
            <span>•</span>
            <Link to="/admin/login" className="hover:text-emerald-500">Administrator Portal</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
