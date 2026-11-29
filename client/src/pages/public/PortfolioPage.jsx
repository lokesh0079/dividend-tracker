import React, { useState, useEffect, useMemo } from 'react';
import {
  Briefcase,
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
  Edit2,
  RefreshCw,
  Calendar,
  AlertCircle,
  CheckCircle2,
  DollarSign,
  PieChart,
  Layers,
  Lock,
  UserPlus,
  LogIn,
  LogOut,
  Info,
  ShieldCheck,
  Bell,
  Check,
  Settings,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import portfolioService from '../../services/portfolioService';
import DataClassificationBadge from '../../components/common/DataClassificationBadge';
import WatchlistPanel from '../../components/portfolio/WatchlistPanel';
import { formatCurrency, formatPercentage, formatStockPrice } from '../../utils/formatters';

// Fallback demo holdings for guest preview mode
const DEMO_GUEST_PORTFOLIO = {
  holdings: [
    {
      _id: 'demo-1',
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      exchange: 'NSE',
      quantity: 50,
      purchasePrice: 3850,
      purchaseDate: '2026-08-15T00:00:00.000Z',
      currentPrice: 4120,
      totalCost: 192500,
      marketValue: 206000,
      unrealizedPnL: 13500,
      unrealizedPnLPercent: 7.01,
      allocationPercent: 43.14,
      dataClassification: 'DEMO',
      dataSource: 'Guest Preview Sample',
      notes: 'Long-term core IT holding',
    },
    {
      _id: 'demo-2',
      stockSymbol: 'INFY',
      companyName: 'Infosys Ltd.',
      exchange: 'NSE',
      quantity: 100,
      purchasePrice: 1720,
      purchaseDate: '2026-09-01T00:00:00.000Z',
      currentPrice: 1890,
      totalCost: 172000,
      marketValue: 189000,
      unrealizedPnL: 17000,
      unrealizedPnLPercent: 9.88,
      allocationPercent: 39.58,
      dataClassification: 'DEMO',
      dataSource: 'Guest Preview Sample',
      notes: 'Dividend reinvestment allocation',
    },
    {
      _id: 'demo-3',
      stockSymbol: 'HDFCBANK',
      companyName: 'HDFC Bank Ltd.',
      exchange: 'BSE',
      quantity: 50,
      purchasePrice: 1680,
      purchaseDate: '2026-11-20T00:00:00.000Z', // Purchased after ex-date to illustrate ineligibility
      currentPrice: 1650,
      totalCost: 84000,
      marketValue: 82500,
      unrealizedPnL: -1500,
      unrealizedPnLPercent: -1.79,
      allocationPercent: 17.28,
      dataClassification: 'DEMO',
      dataSource: 'Guest Preview Sample',
      notes: 'Purchased post ex-date',
    },
  ],
  summary: {
    totalInvested: 448500,
    currentMarketValue: 477500,
    totalUnrealizedPnL: 29000,
    totalUnrealizedPnLPercent: 6.47,
    totalHoldingsCount: 3,
    yieldOnCost: 3.25,
  },
  entitlements: [
    {
      stockSymbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd.',
      dividendType: 'Interim',
      dividendPerShare: 28.0,
      exDividendDate: '2026-11-28T00:00:00.000Z',
      recordDate: '2026-11-29T00:00:00.000Z',
      paymentDate: '2026-12-15T00:00:00.000Z',
      quantityHeld: 50,
      purchaseDate: '2026-08-15T00:00:00.000Z',
      isEligible: true,
      estimatedPayout: 1400.0,
      eligibilityReason: 'Shares purchased prior to Ex-Dividend Date (Eligible)',
    },
    {
      stockSymbol: 'INFY',
      companyName: 'Infosys Ltd.',
      dividendType: 'Interim',
      dividendPerShare: 21.0,
      exDividendDate: '2026-11-25T00:00:00.000Z',
      recordDate: '2026-11-26T00:00:00.000Z',
      paymentDate: '2026-12-10T00:00:00.000Z',
      quantityHeld: 100,
      purchaseDate: '2026-09-01T00:00:00.000Z',
      isEligible: true,
      estimatedPayout: 2100.0,
      eligibilityReason: 'Shares purchased prior to Ex-Dividend Date (Eligible)',
    },
    {
      stockSymbol: 'HDFCBANK',
      companyName: 'HDFC Bank Ltd.',
      dividendType: 'Special',
      dividendPerShare: 19.5,
      exDividendDate: '2026-11-15T00:00:00.000Z',
      recordDate: '2026-11-16T00:00:00.000Z',
      paymentDate: '2026-12-05T00:00:00.000Z',
      quantityHeld: 50,
      purchaseDate: '2026-11-20T00:00:00.000Z',
      isEligible: false,
      estimatedPayout: 0,
      eligibilityReason: 'Ineligible: Shares acquired after Ex-Dividend Date (2026-11-15)',
    },
  ],
};

export default function PortfolioPage() {
  const { user, isAuthenticated, loginUser, registerUser, logout } = useAuth();

  // State
  const [portfolioData, setPortfolioData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Auth Modal/Form state
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', inviteCode: '' });
  const [authError, setAuthError] = useState(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Holding Modal state
  const [isHoldingModalOpen, setIsHoldingModalOpen] = useState(false);
  const [holdingModalMode, setHoldingModalMode] = useState('add'); // 'add' | 'edit'
  const [currentHoldingId, setCurrentHoldingId] = useState(null);
  const [holdingForm, setHoldingForm] = useState({
    stockSymbol: '',
    companyName: '',
    exchange: 'NSE',
    quantity: '',
    purchasePrice: '',
    purchaseDate: new Date().toISOString().split('T')[0],
    notes: '',
  });
  const [holdingFormError, setHoldingFormError] = useState(null);
  const [holdingSubmitting, setHoldingSubmitting] = useState(false);

  // Transaction Modal state (BUY / SELL ledger)
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [txForm, setTxForm] = useState({
    stockSymbol: '',
    exchange: 'NSE',
    type: 'BUY',
    quantity: '',
    price: '',
    transactionDate: new Date().toISOString().split('T')[0],
    notes: '',
  });
  const [txFormError, setTxFormError] = useState(null);
  const [txSubmitting, setTxSubmitting] = useState(false);

  // Portfolio Notification Centre state
  const [notifications, setNotifications] = useState([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [notifPreferences, setNotifPreferences] = useState({
    upcomingDividends: true,
    dividendDateChanges: true,
    eligibilityChanges: true,
    dataAvailabilityAlerts: true,
  });
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);

  // Load portfolio
  const loadPortfolio = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    if (!isAuthenticated) {
      // In guest preview mode, show demo portfolio
      setPortfolioData(DEMO_GUEST_PORTFOLIO);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const [res, notifRes] = await Promise.all([
        portfolioService.getPortfolio(),
        portfolioService.getNotifications().catch(() => null),
      ]);
      if (res?.success && res.data) {
        setPortfolioData(res.data);
      } else {
        setPortfolioData({ holdings: [], summary: {}, entitlements: [] });
      }
      if (notifRes?.success && notifRes.data) {
        setNotifications(notifRes.data.notifications || []);
        setUnreadNotifCount(notifRes.data.unreadCount || 0);
        if (notifRes.data.preferences) {
          setNotifPreferences(notifRes.data.preferences);
        }
      }
    } catch (err) {
      console.warn('[Portfolio] Could not load portfolio:', err.message);
      setError(err.message || 'Failed to fetch portfolio data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadPortfolio();
  }, [isAuthenticated]);

  // Handle Auth submission
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    try {
      if (authMode === 'register') {
        await registerUser({
          name: authForm.name,
          email: authForm.email,
          password: authForm.password,
          ...(authForm.inviteCode.trim() ? { inviteCode: authForm.inviteCode.trim() } : {}),
        });
      } else {
        await loginUser({
          email: authForm.email,
          password: authForm.password,
        });
      }
      setAuthForm({ name: '', email: '', password: '', inviteCode: '' });
    } catch (err) {
      setAuthError(err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Open modal for Adding
  const openAddHoldingModal = () => {
    setHoldingModalMode('add');
    setCurrentHoldingId(null);
    setHoldingForm({
      stockSymbol: '',
      companyName: '',
      exchange: 'NSE',
      quantity: '',
      purchasePrice: '',
      purchaseDate: new Date().toISOString().split('T')[0],
      notes: '',
    });
    setHoldingFormError(null);
    setIsHoldingModalOpen(true);
  };

  // Open modal for Editing
  const openEditHoldingModal = (holding) => {
    setHoldingModalMode('edit');
    setCurrentHoldingId(holding._id);
    setHoldingForm({
      stockSymbol: holding.stockSymbol,
      companyName: holding.companyName || '',
      exchange: holding.exchange || 'NSE',
      quantity: holding.quantity,
      purchasePrice: holding.purchasePrice,
      purchaseDate: holding.purchaseDate
        ? new Date(holding.purchaseDate).toISOString().split('T')[0]
        : new Date().toISOString().split('T')[0],
      notes: holding.notes || '',
    });
    setHoldingFormError(null);
    setIsHoldingModalOpen(true);
  };

  // Submit Holding (Add or Edit)
  const handleHoldingSubmit = async (e) => {
    e.preventDefault();
    setHoldingFormError(null);
    setHoldingSubmitting(true);

    try {
      if (!isAuthenticated) {
        throw new Error('Please log in to your account to save portfolio holdings.');
      }

      const payload = {
        stockSymbol: holdingForm.stockSymbol.toUpperCase().trim(),
        companyName: holdingForm.companyName.trim() || undefined,
        exchange: holdingForm.exchange,
        quantity: parseFloat(holdingForm.quantity),
        purchasePrice: parseFloat(holdingForm.purchasePrice),
        purchaseDate: new Date(holdingForm.purchaseDate),
        notes: holdingForm.notes,
      };

      if (holdingModalMode === 'add') {
        await portfolioService.addHolding(payload);
      } else {
        await portfolioService.updateHolding(currentHoldingId, payload);
      }

      setIsHoldingModalOpen(false);
      await loadPortfolio(true);
    } catch (err) {
      setHoldingFormError(err.message || 'Error saving holding.');
    } finally {
      setHoldingSubmitting(false);
    }
  };

  // Delete Holding
  const handleDeleteHolding = async (holdingId) => {
    if (!isAuthenticated) {
      alert('Demo mode: please sign in to manage holdings.');
      return;
    }
    if (!window.confirm('Are you sure you want to remove this stock from your portfolio?')) {
      return;
    }

    try {
      await portfolioService.deleteHolding(holdingId);
      await loadPortfolio(true);
    } catch (err) {
      alert(err.message || 'Failed to delete holding.');
    }
  };

  // Transaction Modal handlers
  const openTransactionModal = (defaultType = 'BUY', defaultSymbol = '') => {
    setTxForm({
      stockSymbol: defaultSymbol,
      exchange: 'NSE',
      type: defaultType,
      quantity: '',
      price: '',
      transactionDate: new Date().toISOString().split('T')[0],
      notes: '',
    });
    setTxFormError(null);
    setIsTxModalOpen(true);
  };

  const handleTransactionSubmit = async (e) => {
    e.preventDefault();
    setTxFormError(null);
    setTxSubmitting(true);

    try {
      if (!isAuthenticated) {
        throw new Error('Please sign in to record BUY or SELL transactions.');
      }

      const payload = {
        stockSymbol: txForm.stockSymbol.toUpperCase().trim(),
        exchange: txForm.exchange,
        type: txForm.type,
        quantity: parseInt(txForm.quantity, 10),
        price: parseFloat(txForm.price),
        transactionDate: new Date(txForm.transactionDate),
        notes: txForm.notes,
      };

      await portfolioService.addTransaction(payload);
      setIsTxModalOpen(false);
      await loadPortfolio(true);
    } catch (err) {
      setTxFormError(err.message || 'Failed to record transaction.');
    } finally {
      setTxSubmitting(false);
    }
  };

  const handleDeleteTransaction = async (txId) => {
    if (!isAuthenticated) return;
    if (!window.confirm('Delete this transaction from your ledger?')) return;
    try {
      await portfolioService.deleteTransaction(txId);
      await loadPortfolio(true);
    } catch (err) {
      alert(err.message || 'Cannot delete transaction.');
    }
  };

  const handleMarkNotifRead = async (id) => {
    try {
      await portfolioService.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadNotifCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllNotifsRead = async () => {
    try {
      await portfolioService.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadNotifCount(0);
    } catch {
      // ignore
    }
  };

  const handleTogglePref = async (key) => {
    const updated = { ...notifPreferences, [key]: !notifPreferences[key] };
    setNotifPreferences(updated);
    try {
      await portfolioService.updateNotificationPreferences(updated);
    } catch {
      setNotifPreferences(notifPreferences); // revert on failure
    }
  };

  // Calculations
  const summary = portfolioData?.summary || {};
  const holdings = portfolioData?.holdings || [];
  const positions = portfolioData?.positions || [];
  const transactions = portfolioData?.transactions || [];
  const allocations = portfolioData?.allocations || [];
  const entitlements = portfolioData?.dividendEntitlements || portfolioData?.entitlements || [];
  const totalEligibleDividends = summary.estimatedUpcomingDividends !== undefined
    ? summary.estimatedUpcomingDividends
    : entitlements
        .filter((e) => e.isEligible)
        .reduce((sum, e) => sum + (e.estimatedPayout || 0), 0);

  const isPositivePnL = (summary.totalUnrealizedPnL ?? 0) >= 0;

  return (
    <div className="space-y-6">
      {/* Top Header & Overview Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <Briefcase className="w-6 h-6" />
            </span>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              Portfolio & Dividend Tracker
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Track your equity investments, live market valuations, unrealized gains, and calculate verified dividend entitlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => loadPortfolio(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh Quotes'}</span>
          </button>

          {isAuthenticated ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                Signed in as <strong className="text-slate-900 dark:text-white">{user?.name || user?.email}</strong>
              </span>
              <button
                onClick={logout}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
              <Info className="w-3.5 h-3.5" />
              <span>Guest Preview Mode</span>
            </span>
          )}

          {isAuthenticated && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => openTransactionModal('BUY')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-emerald-600 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>Buy / Sell</span>
              </button>
              <button
                onClick={openAddHoldingModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Stock</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Guest Authentication Banner if not signed in */}
      {!isAuthenticated && (
        <div className="p-6 rounded-2xl bg-gradient-to-br from-emerald-900/10 via-teal-900/10 to-slate-900/20 border border-emerald-500/30 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-3">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Free Personal Portfolio Tracking</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Create an account to track your real holdings & dividend calendar
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Save your positions securely with HttpOnly session cookies, CSRF protection, and cross-device syncing. The table below is currently showing sample Indian equity holdings for preview.
              </p>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md">
              <div className="flex border-b border-slate-200 dark:border-slate-800 mb-4">
                <button
                  onClick={() => { setAuthMode('login'); setAuthError(null); }}
                  className={`flex-1 pb-2 text-xs font-bold text-center border-b-2 transition ${
                    authMode === 'login'
                      ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  onClick={() => { setAuthMode('register'); setAuthError(null); }}
                  className={`flex-1 pb-2 text-xs font-bold text-center border-b-2 transition ${
                    authMode === 'register'
                      ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-600'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {authError && (
                <div className="mb-3 p-2.5 rounded-lg text-xs bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  {authError}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {authMode === 'register' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={authForm.name}
                      onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                      placeholder="e.g. Ramesh Kumar"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={authForm.email}
                    onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                    placeholder="user@example.com"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={authForm.password}
                    onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                {authMode === 'register' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Beta Invite Code <span className="text-slate-400 font-normal">(if required)</span>
                    </label>
                    <input
                      type="text"
                      value={authForm.inviteCode}
                      onChange={(e) => setAuthForm({ ...authForm, inviteCode: e.target.value })}
                      placeholder="Enter beta invite code"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2 px-3 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center justify-center gap-1.5 shadow-sm"
                >
                  {authLoading ? (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  ) : authMode === 'register' ? (
                    <>
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Register Portfolio Account</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign In</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Portfolio Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Total Invested */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
            Total Invested
          </span>
          <div className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-white">
            {formatCurrency(summary.totalInvested || 0)}
          </div>
          <span className="text-[10px] text-slate-400 block mt-1 font-mono">
            {holdings.length} Positions Held
          </span>
        </div>

        {/* Current Market Value */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
            Market Valuation
          </span>
          <div className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-white">
            {formatCurrency(summary.currentMarketValue || 0)}
          </div>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block mt-1 font-mono">
            Backend Price Reference
          </span>
        </div>

        {/* Total Unrealized P&L */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
            Unrealized Gain / Loss
          </span>
          <div
            className={`text-lg sm:text-xl font-bold font-mono flex items-center gap-1 ${
              isPositivePnL
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {isPositivePnL ? (
              <TrendingUp className="w-4 h-4" />
            ) : (
              <TrendingDown className="w-4 h-4" />
            )}
            <span>{formatCurrency(summary.totalUnrealizedPnL || 0)}</span>
          </div>
          <span
            className={`text-[10px] font-mono block mt-1 ${
              isPositivePnL
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatPercentage(summary.totalUnrealizedPnLPercent || 0)} · Excludes charges &amp; taxes
          </span>
        </div>

        {/* Estimated Dividend Income */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
            Eligible Dividends
          </span>
          <div className="text-lg sm:text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
            {formatCurrency(totalEligibleDividends)}
          </div>
          <span className="text-[10px] text-slate-400 block mt-1 font-mono">
            Upcoming & Recent Actions
          </span>
        </div>

        {/* Yield on Cost */}
        <div className="col-span-2 lg:col-span-1 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
            Yield on Cost
          </span>
          <div className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-white">
            {(summary.yieldOnCost ?? 0).toFixed(2)}%
          </div>
          <span className="text-[10px] text-slate-400 block mt-1 font-mono">
            Annualized Dividend Yield
          </span>
        </div>
      </div>

      {/* Asset Allocation Breakdown */}
      {holdings.length > 0 && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PieChart className="w-4 h-4 text-emerald-500" />
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                Portfolio Allocation Breakdown
              </h2>
            </div>
            <span className="text-[11px] text-slate-400 font-mono">
              Total Valuation: {formatCurrency(summary.currentMarketValue || 0)}
            </span>
          </div>

          {/* Allocation Progress Bar */}
          <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 flex overflow-hidden">
            {holdings.map((h, i) => {
              const colors = [
                'bg-emerald-500',
                'bg-teal-500',
                'bg-cyan-500',
                'bg-blue-500',
                'bg-indigo-500',
                'bg-violet-500',
                'bg-amber-500',
              ];
              const color = colors[i % colors.length];
              const pct = h.allocationPercent || h.allocationPercentage || (summary.currentMarketValue > 0 ? (h.marketValue / summary.currentMarketValue) * 100 : 0) || 0;
              return (
                <div
                  key={h._id || h.stockSymbol}
                  style={{ width: `${pct}%` }}
                  className={`h-full ${color}`}
                  title={`${h.stockSymbol}: ${pct.toFixed(1)}%`}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            {holdings.map((h, i) => {
              const colors = [
                'bg-emerald-500',
                'bg-teal-500',
                'bg-cyan-500',
                'bg-blue-500',
                'bg-indigo-500',
                'bg-violet-500',
                'bg-amber-500',
              ];
              const color = colors[i % colors.length];
              const pct = h.allocationPercent || h.allocationPercentage || (summary.currentMarketValue > 0 ? (h.marketValue / summary.currentMarketValue) * 100 : 0) || 0;
              return (
                <div key={h._id || h.stockSymbol} className="flex items-center gap-1.5 text-xs">
                  <span className={`w-2.5 h-2.5 rounded-full ${color}`} />
                  <span className="font-semibold text-slate-700 dark:text-slate-300 font-mono">
                    {h.stockSymbol}
                  </span>
                  <span className="text-slate-400 font-mono">
                    ({pct.toFixed(1)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Holdings Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-500" />
              <span>Current Stock Holdings</span>
            </h2>
            <p className="text-[11px] text-slate-400">
              Prices, valuations, and unrealized returns are evaluated against current market reference quotes.
            </p>
          </div>
          {isAuthenticated && (
            <button
              onClick={openAddHoldingModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Stock</span>
            </button>
          )}
        </div>

        {holdings.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            No holdings found in portfolio. Click "Add Stock" to add your first position.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase font-mono text-[10px]">
                <tr>
                  <th className="px-4 py-3">Stock / Symbol</th>
                  <th className="px-4 py-3">Exchange</th>
                  <th className="px-4 py-3 text-right">Shares</th>
                  <th className="px-4 py-3 text-right">Avg Cost</th>
                  <th className="px-4 py-3">Buy Date</th>
                  <th className="px-4 py-3 text-right">Market Price</th>
                  <th className="px-4 py-3 text-right">Valuation</th>
                  <th className="px-4 py-3 text-right">Unrealized P&L</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {holdings.map((h) => {
                  const isPos = (h.unrealizedPnL ?? 0) >= 0;
                  return (
                    <tr
                      key={h._id || h.stockSymbol}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900 dark:text-white font-mono">
                          {h.stockSymbol}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-xs">
                          {h.companyName || h.stockSymbol}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {h.exchange}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {h.quantity}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {formatCurrency(h.purchasePrice)}
                      </td>
                      <td className="px-4 py-3 text-slate-500 font-mono text-[11px]">
                        {h.purchaseDate
                          ? new Date(h.purchaseDate).toLocaleDateString('en-IN')
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="font-bold font-mono text-slate-900 dark:text-white">
                          {Number(h.currentPrice) > 0 && h.dataClassification !== 'UNAVAILABLE'
                            ? formatStockPrice(h.currentPrice)
                            : 'Unavailable'}
                        </div>
                        <div className="mt-0.5">
                          <DataClassificationBadge
                            classification={Number(h.currentPrice) > 0 ? (h.dataClassification || 'END_OF_DAY') : 'UNAVAILABLE'}
                            source={h.dataSource}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                        {formatCurrency(h.marketValue)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span
                          className={`font-bold ${
                            isPos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isPos ? '+' : ''}
                          {formatCurrency(h.unrealizedPnL)}
                        </span>
                        <div
                          className={`text-[10px] ${
                            isPos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatPercentage(h.unrealizedPnLPercent)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {isAuthenticated ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => openEditHoldingModal(h)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                              title="Edit position"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteHolding(h._id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                              title="Delete position"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">Preview</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dividend Entitlements & Upcoming Payouts Section */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Dividend Entitlements for Portfolio Holdings
              </h2>
            </div>
            <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
              Total Estimated Payout: {formatCurrency(totalEligibleDividends)}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Calculated strictly based on shares held on or before the Cum-Dividend Date (prior to Ex-Dividend Date, T+1 settlement).
          </p>
        </div>

        {entitlements.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            No active dividend announcements detected for your current holdings.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase font-mono text-[10px]">
                <tr>
                  <th className="px-4 py-3">Stock / Symbol</th>
                  <th className="px-4 py-3">Dividend Type</th>
                  <th className="px-4 py-3 text-right">Amount / Share</th>
                  <th className="px-4 py-3">Cum-Date</th>
                  <th className="px-4 py-3">Ex-Date</th>
                  <th className="px-4 py-3">Record Date</th>
                  <th className="px-4 py-3 text-right">Eligible / Held</th>
                  <th className="px-4 py-3">Eligibility Status</th>
                  <th className="px-4 py-3 text-right">Estimated Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entitlements.map((e, idx) => (
                  <tr
                    key={`${e.stockSymbol}-${idx}`}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition"
                  >
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900 dark:text-white font-mono">
                        {e.stockSymbol}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate max-w-xs">
                        {e.companyName || e.stockSymbol}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                      {e.dividendType || 'Regular'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                      ₹{(e.dividendPerShare || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {e.cumDividendDate ? new Date(e.cumDividendDate).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {e.exDividendDate ? new Date(e.exDividendDate).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {e.recordDate ? new Date(e.recordDate).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {e.eligibleShares !== undefined ? `${e.eligibleShares} / ${e.quantityHeld}` : e.quantityHeld}
                    </td>
                    <td className="px-4 py-3">
                      {e.isPendingVerification || e.eligibilityState === 'PENDING_VERIFICATION' ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                          title={e.eligibilityReason}
                        >
                          <AlertCircle className="w-3 h-3 text-slate-500" />
                          <span>Pending Verification</span>
                        </span>
                      ) : e.isEligible ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                          title={e.eligibilityReason}
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                          <span>Eligible</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                          title={e.eligibilityReason}
                        >
                          <AlertCircle className="w-3 h-3 text-amber-500" />
                          <span>Ineligible (Ex-Date Cutoff)</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold">
                      <span
                        className={
                          e.isEligible
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }
                      >
                        {formatCurrency(e.estimatedPayout || 0)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-3 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-400 flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>
            <strong>Disclaimer:</strong> Dividend eligibility and expected payouts are estimates based on your stated purchase dates relative to corporate ex-dividend dates. Actual entitlement requires beneficial ownership on the company record date, demat settlement, and board/shareholder approval.
          </span>
        </div>
      </div>

      {/* Holding Modal (Add / Edit) */}
      {isHoldingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-emerald-500" />
                <span>{holdingModalMode === 'add' ? 'Add Position to Portfolio' : 'Edit Holding'}</span>
              </h3>
              <button
                onClick={() => setIsHoldingModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-lg leading-none"
              >
                &times;
              </button>
            </div>

            {holdingFormError && (
              <div className="m-4 p-3 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-xs border border-rose-200 dark:border-rose-800">
                {holdingFormError}
              </div>
            )}

            <form onSubmit={handleHoldingSubmit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Stock Symbol *
                  </label>
                  <input
                    type="text"
                    required
                    value={holdingForm.stockSymbol}
                    onChange={(e) =>
                      setHoldingForm({ ...holdingForm, stockSymbol: e.target.value })
                    }
                    placeholder="e.g. TCS"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono font-bold uppercase focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Exchange *
                  </label>
                  <select
                    value={holdingForm.exchange}
                    onChange={(e) =>
                      setHoldingForm({ ...holdingForm, exchange: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-semibold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  >
                    <option value="NSE">NSE</option>
                    <option value="BSE">BSE</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Company Name (Optional)
                </label>
                <input
                  type="text"
                  value={holdingForm.companyName}
                  onChange={(e) =>
                    setHoldingForm({ ...holdingForm, companyName: e.target.value })
                  }
                  placeholder="e.g. Tata Consultancy Services Ltd."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Quantity (Shares) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={holdingForm.quantity}
                    onChange={(e) =>
                      setHoldingForm({ ...holdingForm, quantity: e.target.value })
                    }
                    placeholder="50"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Purchase Price (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={holdingForm.purchasePrice}
                    onChange={(e) =>
                      setHoldingForm({ ...holdingForm, purchasePrice: e.target.value })
                    }
                    placeholder="3850.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Purchase Date *
                </label>
                <input
                  type="date"
                  required
                  value={holdingForm.purchaseDate}
                  onChange={(e) =>
                    setHoldingForm({ ...holdingForm, purchaseDate: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Crucial for verifying ex-dividend eligibility.
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={holdingForm.notes}
                  onChange={(e) =>
                    setHoldingForm({ ...holdingForm, notes: e.target.value })
                  }
                  placeholder="e.g. Dividend reinvestment allocation"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsHoldingModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={holdingSubmitting}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition flex items-center gap-1.5 shadow-sm"
                >
                  {holdingSubmitting ? (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  ) : (
                    <span>{holdingModalMode === 'add' ? 'Save Position' : 'Update Holding'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Portfolio Notification Centre */}
      {isAuthenticated && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Portfolio Notification Centre
              </h2>
              {unreadNotifCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                  {unreadNotifCount} Unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadNotifCount > 0 && (
                <button
                  onClick={handleMarkAllNotifsRead}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <Check className="w-3 h-3" />
                  <span>Mark All Read</span>
                </button>
              )}
              <button
                onClick={() => setShowNotifPrefs((p) => !p)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <Settings className="w-3 h-3" />
                <span>Preferences</span>
              </button>
            </div>
          </div>

          {showNotifPrefs && (
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                { key: 'upcomingDividends', label: 'Upcoming Dividends' },
                { key: 'dividendDateChanges', label: 'Dividend Date Changes' },
                { key: 'eligibilityChanges', label: 'Eligibility Changes' },
                { key: 'dataAvailabilityAlerts', label: 'Data Availability Alerts' },
              ].map((pref) => (
                <label
                  key={pref.key}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {pref.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(notifPreferences[pref.key])}
                    onChange={() => handleTogglePref(pref.key)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                </label>
              ))}
            </div>
          )}

          {notifications.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs">
              No portfolio notifications at this time.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {notifications.map((n) => (
                <div
                  key={n._id}
                  className={`p-4 flex items-start justify-between gap-3 ${
                    !n.isRead ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {!n.isRead && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      )}
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {n.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{n.message}</p>
                    <span className="text-[10px] text-slate-400 font-mono block">
                      {new Date(n.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                  {!n.isRead && (
                    <button
                      onClick={() => handleMarkNotifRead(n._id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 shrink-0 transition"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Transaction Ledger Section (Multiple Buys & Partial Sales) */}
      {isAuthenticated && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-500" />
                <span>Transaction Ledger (Buy / Sell Accounting)</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Gross Realized P&amp;L across sales (excludes brokerage, charges &amp; taxes):{' '}
                <strong
                  className={`font-mono ${
                    (summary.totalRealizedPnL || 0) >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatCurrency(summary.totalRealizedPnL || 0)}
                </strong>
              </p>
            </div>
            <button
              onClick={() => openTransactionModal('BUY')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Buy / Sell</span>
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs">
              No BUY or SELL transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase font-mono text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Symbol</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Remaining Qty</th>
                    <th className="px-4 py-3 text-right">Avg Cost Basis</th>
                    <th className="px-4 py-3 text-right">Realized P&L</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.map((tx) => (
                    <tr key={tx._id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {tx.transactionDate ? new Date(tx.transactionDate).toLocaleDateString('en-IN') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                            tx.type === 'BUY'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                          }`}
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                        {tx.stockSymbol}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{tx.quantity}</td>
                      <td className="px-4 py-3 text-right font-mono">{formatCurrency(tx.price)}</td>
                      <td className="px-4 py-3 text-right font-mono">{tx.runningQuantity}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {formatCurrency(tx.runningAvgCostBasis)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        {tx.type === 'SELL' ? (
                          <span
                            className={
                              tx.realizedPnL >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {tx.realizedPnL >= 0 ? '+' : ''}
                            {formatCurrency(tx.realizedPnL)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => handleDeleteTransaction(tx._id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-500 transition"
                          title="Delete transaction"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <WatchlistPanel isAuthenticated={isAuthenticated} />

      {/* Record Transaction Modal (BUY / SELL) */}
      {isTxModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-500" />
                <span>Record Buy / Sell Transaction</span>
              </h3>
              <button
                onClick={() => setIsTxModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
              >
                &times;
              </button>
            </div>

            {txFormError && (
              <div className="m-4 p-3 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-xs border border-rose-200 dark:border-rose-800">
                {txFormError}
              </div>
            )}

            <form onSubmit={handleTransactionSubmit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTxForm({ ...txForm, type: 'BUY' })}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    txForm.type === 'BUY'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => setTxForm({ ...txForm, type: 'SELL' })}
                  className={`py-1.5 rounded-lg font-bold transition ${
                    txForm.type === 'SELL'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  SELL
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Stock Symbol *
                  </label>
                  <input
                    type="text"
                    required
                    value={txForm.stockSymbol}
                    onChange={(e) => setTxForm({ ...txForm, stockSymbol: e.target.value })}
                    placeholder="TCS"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono font-bold uppercase focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Exchange *
                  </label>
                  <select
                    value={txForm.exchange}
                    onChange={(e) => setTxForm({ ...txForm, exchange: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-semibold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  >
                    <option value="NSE">NSE</option>
                    <option value="BSE">BSE</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={txForm.quantity}
                    onChange={(e) => setTxForm({ ...txForm, quantity: e.target.value })}
                    placeholder="25"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Price (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={txForm.price}
                    onChange={(e) => setTxForm({ ...txForm, price: e.target.value })}
                    placeholder="3900.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Transaction Date *
                </label>
                <input
                  type="date"
                  required
                  value={txForm.transactionDate}
                  onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 font-mono focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={txForm.notes}
                  onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })}
                  placeholder="Optional trade note"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsTxModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={txSubmitting}
                  className={`px-5 py-2 rounded-xl text-white font-bold transition flex items-center gap-1.5 shadow-sm ${
                    txForm.type === 'BUY'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {txSubmitting ? (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  ) : (
                    <span>Record {txForm.type}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
