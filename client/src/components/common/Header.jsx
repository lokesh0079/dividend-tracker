import React, { useState, useEffect } from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  TrendingUp, 
  Calendar, 
  Calculator, 
  BarChart3, 
  Info, 
  Menu, 
  X, 
  ShieldAlert, 
  Activity,
  Briefcase,
  User,
  LogOut,
  Search
} from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../../context/AuthContext';
import { getIndianMarketStatus } from '../../utils/marketHours';
import stockService from '../../services/stockService';
import { subscribeToPriceStream } from '../../services/priceStreamService';

export default function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, isAuthenticated, isAdmin, isUser, logout } = useAuth();
  const [marketStatus, setMarketStatus] = useState(() => getIndianMarketStatus());
  const [liveIndices, setLiveIndices] = useState(null);
  const [quickSearch, setQuickSearch] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  // Close mobile drawer on route change or Escape key
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    let active = true;
    const loadIndices = async () => {
      try {
        const res = await stockService.getMarketIndices();
        if (active && res?.success && res.data) {
          setLiveIndices(res.data);
        }
      } catch {
        // Keep last value or show unavailable
      }
    };
    loadIndices();
    const timer = setInterval(() => {
      setMarketStatus(getIndianMarketStatus());
      loadIndices();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    return subscribeToPriceStream(['NSE_INDEX|Nifty 50', 'BSE_INDEX|SENSEX'], {
      onPrice: (tick) => {
        if (!tick?.instrumentKey) return;
        setLiveIndices((prev) => {
          const base = prev || {};
          if (tick.instrumentKey === 'NSE_INDEX|Nifty 50') {
            return {
              ...base,
              nifty50: {
                ...(base.nifty50 || { name: 'NIFTY 50', exchange: 'NSE' }),
                value: tick.currentPrice,
                change: tick.change,
                changePercent: tick.changePercent,
                isStreaming: Boolean(tick.isStreaming),
                priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                dataClassification: tick.dataClassification,
                retrievedAt: tick.retrievedAt,
              },
            };
          }
          if (tick.instrumentKey === 'BSE_INDEX|SENSEX') {
            return {
              ...base,
              sensex: {
                ...(base.sensex || { name: 'SENSEX', exchange: 'BSE' }),
                value: tick.currentPrice,
                change: tick.change,
                changePercent: tick.changePercent,
                isStreaming: Boolean(tick.isStreaming),
                priceSourceType: tick.priceSourceType || (tick.isStreaming ? 'WEBSOCKET_STREAM' : 'REST_SNAPSHOT'),
                dataClassification: tick.dataClassification,
                retrievedAt: tick.retrievedAt,
              },
            };
          }
          return base;
        });
      },
    });
  }, [isAuthenticated]);

  const handleQuickSearchSubmit = (e) => {
    e.preventDefault();
    const q = quickSearch.trim();
    setMobileMenuOpen(false);
    navigate(q ? `/stocks?search=${encodeURIComponent(q)}` : '/stocks');
  };

  // Helper to determine active link classes
  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
      isActive
        ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
    }`;

  const mobileNavLinkClass = ({ isActive }) =>
    `flex items-center gap-3 min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
      isActive
        ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 font-semibold'
        : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
    }`;

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md">
      {/* Top micro-bar for market status */}
      <div className="bg-slate-100 dark:bg-slate-950 px-3 sm:px-4 py-1 border-b border-slate-200/50 dark:border-slate-800/50 text-[11px] sm:text-xs">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5 sm:gap-4 overflow-x-auto py-0.5 scrollbar-none whitespace-nowrap">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 shrink-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  marketStatus.isOpen ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              ></span>
              <span>NSE / BSE: {marketStatus.statusText}</span>
            </span>
            <span className="text-slate-400 dark:text-slate-600 shrink-0">|</span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="font-medium text-slate-700 dark:text-slate-300">NIFTY 50:</span>
              {liveIndices?.nifty50?.value > 0 ? (
                <span className={`font-semibold ${(liveIndices.nifty50.change ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {Number(liveIndices.nifty50.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  {` (${(liveIndices.nifty50.changePercent ?? 0) >= 0 ? '+' : ''}${Number(liveIndices.nifty50.changePercent ?? 0).toFixed(2)}%)`}
                </span>
              ) : (
                <span className="text-slate-400">Unavailable</span>
              )}
            </span>
            <span className="text-slate-400 dark:text-slate-600 shrink-0">|</span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="font-medium text-slate-700 dark:text-slate-300">SENSEX:</span>
              {liveIndices?.sensex?.value > 0 ? (
                <span className={`font-semibold ${(liveIndices.sensex.change ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {Number(liveIndices.sensex.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  {` (${(liveIndices.sensex.changePercent ?? 0) >= 0 ? '+' : ''}${Number(liveIndices.sensex.changePercent ?? 0).toFixed(2)}%)`}
                </span>
              ) : (
                <span className="text-slate-400">Unavailable</span>
              )}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                marketStatus.isOpen
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {marketStatus.sessionMessage}
            </span>
          </div>
        </div>
      </div>

      {/* Main Navbar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Logo / Brand */}
          <Link to="/" className="flex items-center gap-2 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 flex items-center justify-center text-white shadow-md shadow-emerald-500/20">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <span className="text-base xl:text-lg font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-1 whitespace-nowrap">
                Dividend<span className="text-emerald-500">Tracker</span>
              </span>
              <span className="hidden xl:block text-[10px] tracking-wider text-slate-400 font-semibold uppercase whitespace-nowrap">
                NSE · BSE Financial Analytics
              </span>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-0.5">
            <NavLink to="/" end className={navLinkClass}>
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>Overview</span>
            </NavLink>
            <NavLink to="/upcoming-dividends" className={navLinkClass}>
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span>Upcoming</span>
            </NavLink>
            <NavLink to="/calendar" className={navLinkClass}>
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>Calendar</span>
            </NavLink>
            <NavLink to="/stocks" className={navLinkClass}>
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Stocks</span>
            </NavLink>
            <NavLink to="/portfolio" className={navLinkClass}>
              <Briefcase className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-bold text-emerald-600 dark:text-emerald-400">Portfolio</span>
            </NavLink>
            {isAuthenticated && (
              <NavLink to="/personal-calendar" className={navLinkClass}>
                <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>Personal</span>
              </NavLink>
            )}
            <NavLink to="/calculator" className={navLinkClass}>
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span>Calculator</span>
            </NavLink>
            <NavLink to="/about" className={navLinkClass}>
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>About</span>
            </NavLink>
          </nav>

          {/* Right actions: Quick Stock Search + ThemeToggle + User/Admin Portal */}
          <div className="flex items-center gap-1.5 shrink-0">
            <form onSubmit={handleQuickSearchSubmit} className="hidden xl:flex items-center relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search stock..."
                aria-label="Global stock search"
                className="w-28 xl:w-36 pl-8 pr-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </form>
            <ThemeToggle />

            {isAuthenticated && isAdmin ? (
              <Link
                to="/admin"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Admin Panel
              </Link>
            ) : isAuthenticated && isUser ? (
              <div className="hidden sm:flex items-center gap-1.5">
                <Link
                  to="/portfolio"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                >
                  <User className="w-3.5 h-3.5 shrink-0" />
                  <span className="max-w-[76px] xl:max-w-[110px] truncate">{user?.name || user?.email}</span>
                </Link>
                <button
                  onClick={logout}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <Link
                to="/admin/login"
                className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                Admin Login
              </Link>
            )}

            {/* Mobile menu button */}
            <button
              onClick={() => setMobileMenuOpen(prev => !prev)}
              type="button"
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile navigation"
          className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-4 pt-3 pb-5 space-y-1.5 max-h-[calc(100vh-5rem)] overflow-y-auto shadow-lg"
        >
          <form onSubmit={handleQuickSearchSubmit} className="flex items-center gap-2 pb-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search stocks or mutual funds..."
                aria-label="Mobile stock search"
                className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shrink-0 transition"
            >
              Go
            </button>
          </form>

          <NavLink
            to="/"
            end
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <Activity className="w-4 h-4 shrink-0" />
            <span>Overview</span>
          </NavLink>
          <NavLink
            to="/upcoming-dividends"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span>Upcoming Dividends</span>
          </NavLink>
          <NavLink
            to="/calendar"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span>Dividend Calendar</span>
          </NavLink>
          <NavLink
            to="/stocks"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>Stock Market</span>
          </NavLink>
          <NavLink
            to="/portfolio"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <Briefcase className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>My Portfolio</span>
          </NavLink>
          {isAuthenticated && (
            <NavLink
              to="/personal-calendar"
              onClick={() => setMobileMenuOpen(false)}
              className={mobileNavLinkClass}
            >
              <Calendar className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Personal Calendar</span>
            </NavLink>
          )}
          <NavLink
            to="/calculator"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <Calculator className="w-4 h-4 shrink-0" />
            <span>Dividend Calculator</span>
          </NavLink>
          <NavLink
            to="/about"
            onClick={() => setMobileMenuOpen(false)}
            className={mobileNavLinkClass}
          >
            <Info className="w-4 h-4 shrink-0" />
            <span>About</span>
          </NavLink>

          <div className="pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            {isAuthenticated && isAdmin ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 flex items-center justify-center gap-2 min-h-[44px] py-2.5 px-3 rounded-xl text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Admin Panel</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logout();
                  }}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                >
                  Sign Out
                </button>
              </div>
            ) : isAuthenticated && isUser ? (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <Link
                  to="/portfolio"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 min-w-0 min-h-[40px] px-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <User className="w-4 h-4 shrink-0" />
                  <span className="truncate">{user?.name || user?.email}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logout();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <Link
                to="/admin/login"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 w-full min-h-[44px] py-2.5 px-3 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Sign In / Admin Login</span>
              </Link>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
