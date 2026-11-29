import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import PublicLayout from '../layouts/PublicLayout';
import AdminLayout from '../layouts/AdminLayout';
import HomePage from '../pages/public/HomePage';
import UpcomingDividendsPage from '../pages/public/UpcomingDividendsPage';
import DividendCalendarPage from '../pages/public/DividendCalendarPage';
import PersonalDividendCalendarPage from '../pages/public/PersonalDividendCalendarPage';
import StockMarketPage from '../pages/public/StockMarketPage';
import StockDetailsPage from '../pages/public/StockDetailsPage';
import DividendCalculatorPage from '../pages/public/DividendCalculatorPage';
import PortfolioPage from '../pages/public/PortfolioPage';
import AboutPage from '../pages/public/AboutPage';

import AdminLoginPage from '../pages/admin/AdminLoginPage';
import AdminDashboardPage from '../pages/admin/AdminDashboardPage';
import AdminDividendsPage from '../pages/admin/AdminDividendsPage';
import AdminAddDividendPage from '../pages/admin/AdminAddDividendPage';
import AdminSyncPage from '../pages/admin/AdminSyncPage';
import AdminMonitoringPage from '../pages/admin/AdminMonitoringPage';
import NotFoundPage from '../pages/NotFoundPage';
import { useAuth } from '../context/AuthContext';

function ProtectedAdminRoute({ children }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }
  if (!isAuthenticated || !isAdmin) {
    return <Navigate to="/admin/login" replace />;
  }
  return children;
}

export default function AppRoutes() {
  return (
    <Routes>
      {/* Public Pages with PublicLayout */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/upcoming-dividends" element={<UpcomingDividendsPage />} />
        <Route path="/calendar" element={<DividendCalendarPage />} />
        <Route path="/personal-calendar" element={<PersonalDividendCalendarPage />} />
        <Route path="/stocks" element={<StockMarketPage />} />
        <Route path="/stocks/:symbol" element={<StockDetailsPage />} />
        <Route path="/calculator" element={<DividendCalculatorPage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
      </Route>

      {/* Protected Admin Routes */}
      <Route
        path="/admin"
        element={
          <ProtectedAdminRoute>
            <AdminLayout />
          </ProtectedAdminRoute>
        }
      >
        <Route index element={<AdminDashboardPage />} />
        <Route path="dividends" element={<AdminDividendsPage />} />
        <Route path="dividends/edit/:id" element={<AdminAddDividendPage />} />
        <Route path="add-dividend" element={<AdminAddDividendPage />} />
        <Route path="sync" element={<AdminSyncPage />} />
        <Route path="monitoring" element={<AdminMonitoringPage />} />
      </Route>

      {/* 404 Route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
