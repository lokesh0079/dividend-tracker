import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import PwaStatusAndInstall from '../components/pwa/PwaStatusAndInstall';

const mockUpdateServiceWorker = vi.fn();
let mockNeedRefresh = false;

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [mockNeedRefresh, vi.fn()],
    updateServiceWorker: mockUpdateServiceWorker,
  }),
}));

describe('PWA Lifecycle — Offline Indicator, Controlled Update & Install Banner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockNeedRefresh = false;
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('shows offline security notice when browser goes offline and hides it when online', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(<PwaStatusAndInstall />);

    expect(screen.getByText(/You are offline\./i)).toBeInTheDocument();
    expect(screen.getByText(/are not cached offline/i)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/You are offline\./i)).not.toBeInTheDocument();
  });

  it('shows controlled update prompt without auto-reloading and triggers updateServiceWorker on click', () => {
    mockNeedRefresh = true;
    render(<PwaStatusAndInstall />);

    expect(screen.getByText(/A new version of Dividend Tracker is available/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update Now' }));
    expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
  });

  it('shows install prompt on beforeinstallprompt and persists dismissal', () => {
    render(<PwaStatusAndInstall />);
    expect(screen.queryByRole('button', { name: 'Install App' })).not.toBeInTheDocument();

    const promptMock = vi.fn();
    const event = new Event('beforeinstallprompt');
    event.prompt = promptMock;
    event.userChoice = Promise.resolve({ outcome: 'dismissed' });

    act(() => {
      window.dispatchEvent(event);
    });

    expect(screen.getByRole('button', { name: 'Install App' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss install prompt' }));
    expect(screen.queryByRole('button', { name: 'Install App' })).not.toBeInTheDocument();
    expect(localStorage.getItem('dt_pwa_install_dismissed_at')).toBeTruthy();
  });
});
