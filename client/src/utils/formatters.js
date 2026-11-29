/**
 * Format currency values (default INR)
 */
export function formatCurrency(amount, currency = 'INR') {
  if (amount === undefined || amount === null || isNaN(amount)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 2
  }).format(amount);
}

/**
 * Format stock price without ever showing ₹0.00 for unavailable prices
 */
export function formatStockPrice(amount, currency = 'INR') {
  if (amount === undefined || amount === null || isNaN(amount) || Number(amount) <= 0) {
    return 'Unavailable';
  }
  return formatCurrency(Number(amount), currency);
}

/**
 * Format optional corporate action date with explicit fallback label
 */
export function formatOptionalDate(dateStr, fallback = 'Not announced') {
  if (!dateStr) return fallback;
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Format date string to readable format (e.g. 15 Oct 2024)
 */
export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Format percentage
 */
export function formatPercentage(val) {
  if (val === undefined || val === null || isNaN(val)) return '0.00%';
  const num = Number(val);
  const prefix = num > 0 ? '+' : '';
  return `${prefix}${num.toFixed(2)}%`;
}

/**
 * Format compact numbers (e.g., 1.5M, 20.4Cr)
 */
export function formatCompactNumber(num) {
  if (num === undefined || num === null || isNaN(num)) return '0';
  if (num >= 10000000) {
    return `${(num / 10000000).toFixed(2)} Cr`;
  }
  if (num >= 100000) {
    return `${(num / 100000).toFixed(2)} L`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1)}k`;
  }
  return num.toString();
}
