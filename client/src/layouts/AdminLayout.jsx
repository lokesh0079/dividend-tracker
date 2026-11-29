import React, { useState } from 'react';
import { Outlet, NavLink, Link, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  ListPlus, 
  Database, 
  RefreshCw, 
  Activity,
  LogOut, 
  ExternalLink, 
  Menu, 
  X, 
  ShieldCheck 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ThemeToggle from '../components/common/ThemeToggle';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/admin/login', { replace: true });
  };

  const navItemClass = ({ isActive }) =>
    `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
      isActive
        ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20'
        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
    }`;

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col justify-between hidden md:flex shrink-0">
        <div>
          {/* Admin Header */}
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <Link to="/admin" className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold text-sm shadow-sm">
                DT
              </div>
              <div>
                <span className="font-bold text-sm block leading-tight">Admin Console</span>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold uppercase tracking-wider block">
                  Dividend Manager
                </span>
              </div>
            </Link>
          </div>

          {/* Navigation Links */}
          <nav className="p-4 space-y-1.5">
            <NavLink to="/admin" end className={navItemClass}>
              <LayoutDashboard className="w-4 h-4" />
              <span>Overview</span>
            </NavLink>
            <NavLink to="/admin/dividends" className={navItemClass}>
              <Database className="w-4 h-4" />
              <span>Manage Dividends</span>
            </NavLink>
            <NavLink to="/admin/add-dividend" className={navItemClass}>
              <ListPlus className="w-4 h-4" />
              <span>Add Dividend</span>
            </NavLink>
            <NavLink to="/admin/sync" className={navItemClass}>
              <RefreshCw className="w-4 h-4" />
              <span>Data Synchronization</span>
            </NavLink>
            <NavLink to="/admin/monitoring" className={navItemClass}>
              <Activity className="w-4 h-4" />
              <span>Monitoring &amp; Alerts</span>
            </NavLink>
          </nav>
        </div>

        {/* User profile & exit */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-800 flex items-center justify-center text-emerald-800 dark:text-emerald-300 font-bold text-xs shrink-0">
                {user?.name?.[0]?.toUpperCase() || 'A'}
              </div>
              <div className="text-xs truncate">
                <p className="font-semibold truncate">{user?.name || 'Administrator'}</p>
                <p className="text-slate-400 text-[10px] truncate">{user?.email || 'admin@dividendtracker.in'}</p>
              </div>
            </div>
            <ThemeToggle />
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <Link
              to="/"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Public</span>
            </Link>
            <button
              onClick={handleLogout}
              type="button"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={closeMobileMenu}
          />
          <div className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between z-10 p-4">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 mb-4">
                <span className="font-bold text-sm">DT Admin Menu</span>
                <button
                  onClick={closeMobileMenu}
                  type="button"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="space-y-1.5">
                <NavLink to="/admin" end onClick={closeMobileMenu} className={navItemClass}>
                  <LayoutDashboard className="w-4 h-4" />
                  <span>Overview</span>
                </NavLink>
                <NavLink to="/admin/dividends" onClick={closeMobileMenu} className={navItemClass}>
                  <Database className="w-4 h-4" />
                  <span>Manage Dividends</span>
                </NavLink>
                <NavLink to="/admin/add-dividend" onClick={closeMobileMenu} className={navItemClass}>
                  <ListPlus className="w-4 h-4" />
                  <span>Add Dividend</span>
                </NavLink>
                <NavLink to="/admin/sync" onClick={closeMobileMenu} className={navItemClass}>
                  <RefreshCw className="w-4 h-4" />
                  <span>Data Synchronization</span>
                </NavLink>
              </nav>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                onClick={() => {
                  closeMobileMenu();
                  handleLogout();
                }}
                type="button"
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout Session</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Admin Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 flex items-center justify-between md:hidden sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileMenuOpen(true)}
              type="button"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open mobile navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-bold text-sm">DT Admin</span>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              to="/"
              className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold"
            >
              Public
            </Link>
          </div>
        </header>

        {/* Content Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
