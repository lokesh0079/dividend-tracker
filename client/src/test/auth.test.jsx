import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import authService from '../services/authService';

function TestConsumer() {
  const { user, isAuthenticated, isAdmin, login, logout, sessionExpired } = useAuth();
  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'LOGGED_IN' : 'LOGGED_OUT'}</div>
      <div data-testid="admin-status">{isAdmin ? 'IS_ADMIN' : 'NOT_ADMIN'}</div>
      <div data-testid="user-email">{user?.email || 'NO_USER'}</div>
      <div data-testid="session-expired">{sessionExpired ? 'EXPIRED' : 'ACTIVE'}</div>
      <button
        onClick={async () => {
          await login({ name: 'Admin User', email: 'admin@dt.in', role: 'admin' });
        }}
      >
        MockLogin
      </button>
      <button
        onClick={async () => {
          await logout();
        }}
      >
        MockLogout
      </button>
    </div>
  );
}

describe('Frontend Authentication Context Tests (HttpOnly Cookie-Based)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(authService, 'logout').mockResolvedValue({ success: true });
    vi.spyOn(authService, 'getMe').mockResolvedValue({
      success: true,
      user: { name: 'Admin User', email: 'admin@dt.in', role: 'admin' },
    });
  });

  it('initializes with unauthenticated state when storage is empty', () => {
    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    expect(screen.getByTestId('auth-status')).toHaveTextContent('LOGGED_OUT');
    expect(screen.getByTestId('admin-status')).toHaveTextContent('NOT_ADMIN');
    expect(screen.getByTestId('user-email')).toHaveTextContent('NO_USER');
    // Security check: guarantees NO JWT in Web Storage
    expect(localStorage.getItem('dt_token')).toBeNull();
    expect(sessionStorage.getItem('dt_token')).toBeNull();
  });

  it('updates state on login without exposing JWT in browser storage', async () => {
    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await act(async () => {
      screen.getByText('MockLogin').click();
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('LOGGED_IN');
    expect(screen.getByTestId('admin-status')).toHaveTextContent('IS_ADMIN');
    expect(screen.getByTestId('user-email')).toHaveTextContent('admin@dt.in');

    // Security requirement: JWT must NEVER be present in localStorage or sessionStorage
    expect(localStorage.getItem('dt_token')).toBeNull();
    expect(sessionStorage.getItem('dt_token')).toBeNull();
  });

  it('clears session on logout', async () => {
    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await act(async () => {
      screen.getByText('MockLogin').click();
    });
    expect(screen.getByTestId('auth-status')).toHaveTextContent('LOGGED_IN');

    await act(async () => {
      screen.getByText('MockLogout').click();
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('LOGGED_OUT');
    expect(screen.getByTestId('user-email')).toHaveTextContent('NO_USER');
    expect(localStorage.getItem('dt_token')).toBeNull();
    expect(sessionStorage.getItem('dt_user')).toBeNull();
  });
});
