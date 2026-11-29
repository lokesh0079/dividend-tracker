import crypto from 'node:crypto';

class PriceStreamBroker {
  constructor() {
    this.clients = new Map();
    this.heartbeatInterval = null;
  }

  startHeartbeat(intervalMs = 25000) {
    if (this.heartbeatInterval) return;
    this.heartbeatInterval = setInterval(() => {
      for (const client of this.clients.values()) {
        try {
          client.res.write(': ping\n\n');
        } catch {
          this.removeClient(client.id);
        }
      }
    }, intervalMs);
    if (typeof this.heartbeatInterval.unref === 'function') {
      this.heartbeatInterval.unref();
    }
  }

  stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  addClient(res, keys = null) {
    const id = crypto.randomUUID();
    const keySet = Array.isArray(keys) && keys.length > 0 ? new Set(keys) : null;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const client = { id, res, keys: keySet, connectedAt: new Date().toISOString() };
    this.clients.set(id, client);
    this.startHeartbeat();

    res.write(`event: connected\ndata: ${JSON.stringify({ clientId: id, subscribedKeys: keySet ? [...keySet] : 'ALL' })}\n\n`);

    res.on('close', () => {
      this.removeClient(id);
    });

    return id;
  }

  removeClient(id) {
    this.clients.delete(id);
    if (this.clients.size === 0) {
      this.stopHeartbeat();
    }
  }

  broadcastTick(tick) {
    if (!tick || !tick.instrumentKey || this.clients.size === 0) return 0;
    const payload = `event: price\ndata: ${JSON.stringify(tick)}\n\n`;
    let delivered = 0;

    for (const client of this.clients.values()) {
      if (client.keys && !client.keys.has(tick.instrumentKey)) continue;
      try {
        client.res.write(payload);
        delivered += 1;
      } catch {
        this.removeClient(client.id);
      }
    }
    return delivered;
  }

  getClientCount() {
    return this.clients.size;
  }

  closeAll() {
    this.stopHeartbeat();
    for (const client of this.clients.values()) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }
}

export const priceStreamBroker = new PriceStreamBroker();
export default priceStreamBroker;
