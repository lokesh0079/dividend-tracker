/**
 * Subscribes to /api/stream/prices via SSE using HttpOnly cookie credentials.
 * Never places authentication tokens in URL query parameters.
 */
export function subscribeToPriceStream(keys = [], { onPrice, onConnected, onError } = {}) {
  if (typeof window === 'undefined' || typeof window.EventSource === 'undefined') {
    return () => {};
  }

  const base = import.meta.env.VITE_API_URL || '/api';
  const cleanKeys = [...new Set(keys.filter(Boolean))];
  const query = cleanKeys.length > 0 ? `?keys=${encodeURIComponent(cleanKeys.join(','))}` : '';
  const url = `${base}/stream/prices${query}`;

  const source = new window.EventSource(url, { withCredentials: true });

  source.addEventListener('connected', (event) => {
    if (onConnected) {
      try {
        onConnected(JSON.parse(event.data));
      } catch {
        onConnected({});
      }
    }
  });

  source.addEventListener('price', (event) => {
    if (onPrice) {
      try {
        onPrice(JSON.parse(event.data));
      } catch {
        // ignore malformed frame
      }
    }
  });

  source.onerror = (err) => {
    if (onError) onError(err);
  };

  return () => {
    source.close();
  };
}

export default { subscribeToPriceStream };
