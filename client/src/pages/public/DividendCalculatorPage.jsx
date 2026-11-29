import React, { useState } from 'react';
import { Calculator, Plus, Trash2, Info, ArrowRight } from 'lucide-react';
import { formatCurrency, formatPercentage } from '../../utils/formatters';

export default function DividendCalculatorPage() {
  const [stockPrice, setStockPrice] = useState(1850);
  const [dividendPerShare, setDividendPerShare] = useState(42);
  const [shares, setShares] = useState(100);

  const totalInvestment = shares * stockPrice;
  const annualDividendIncome = shares * dividendPerShare;
  const dividendYield = stockPrice > 0 ? (dividendPerShare / stockPrice) * 100 : 0;
  const monthlyAverage = annualDividendIncome / 12;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Calculator className="w-6 h-6 text-emerald-500" />
          Dividend Profit & Portfolio Calculator
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Compute single-stock or multi-stock dividend returns, payout estimates, and portfolio yields.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Inputs */}
        <div className="lg:col-span-1 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Single Stock Parameters</h2>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Stock Current / Purchase Price (₹)
            </label>
            <input
              type="number"
              value={stockPrice}
              onChange={e => setStockPrice(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Annual Dividend Per Share (DPS in ₹)
            </label>
            <input
              type="number"
              value={dividendPerShare}
              onChange={e => setDividendPerShare(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Number of Shares Owned
            </label>
            <input
              type="number"
              value={shares}
              onChange={e => setShares(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Right Output Dashboard */}
        <div className="lg:col-span-2 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-xs text-slate-400 font-medium">Total Capital Invested</span>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                {formatCurrency(totalInvestment)}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-xs text-slate-400 font-medium">Effective Dividend Yield</span>
              <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {dividendYield.toFixed(2)}%
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 shadow-sm">
              <span className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">Estimated Annual Dividend Income</span>
              <div className="text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {formatCurrency(annualDividendIncome)}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-xs text-slate-400 font-medium">Estimated Monthly Average</span>
              <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                {formatCurrency(monthlyAverage)}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold block">Calculation Disclaimer:</span>
              Monthly average income is a mathematical estimate derived by dividing annual dividends by 12. Indian companies typically distribute dividends on an interim or final basis (quarterly, half-yearly, or annually), not on monthly schedules.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
