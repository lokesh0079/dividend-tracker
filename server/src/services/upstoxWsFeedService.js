import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import priceStreamBroker from './priceStreamBroker.js';
import { DATA_CLASSIFICATIONS } from '../providers/market/BaseMarketDataProvider.js';
import { isIndianMarketOpenNow } from '../utils/tradingCalendar.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROTO_PATH = path.resolve(__dirname, '../proto/MarketDataFeedV3.proto');

const AUTHORIZE_URL = 'https://api.upstox.com/v3/feed/market-data-feed/authorize';
const DEFAULT_INDEX_KEYS = ['NSE_INDEX|Nifty 50', 'BSE_INDEX|SENSEX'];

// Upstox V3 combined limits (individual: 5,000 ltpc / 2,000 full; combined: 2,000 ltpc / 1,500 full)
export const WS_SUBSCRIPTION_LIMITS = Object.freeze({
  MAX_LTPC_COMBINED: 2000,
  MAX_FULL_COMBINED: 1500,
});

let cachedFeedResponseType = null;

export async function getFeedResponseProtoType() {
  if (cachedFeedResponseType) return cachedFeedResponseType;
  const root = await protobuf.load(PROTO_PATH);
  cachedFeedResponseType = root.lookupType('com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse');
  return cachedFeedResponseType;
}

export function extractNormalizedTicks(decoded) {
  const ticks = [];
  const feeds = decoded?.feeds || {};
  const ts = decoded?.currentTs ? new Date(Number(decoded.currentTs)) : new Date();

  for (const [instrumentKey, feed] of Object.entries(feeds)) {
    let ltpc = null;
    let ohlcDay = null;
    let volume = 0;

    if (feed?.ltpc) {
      ltpc = feed.ltpc;
    } else if (feed?.fullFeed?.marketFF) {
      ltpc = feed.fullFeed.marketFF.ltpc;
      volume = Number(feed.fullFeed.marketFF.vtt || 0);
      ohlcDay = feed.fullFeed.marketFF.marketOHLC?.ohlc?.find((c) => c.interval === '1d')
        || feed.fullFeed.marketFF.marketOHLC?.ohlc?.[0];
    } else if (feed?.fullFeed?.indexFF) {
      ltpc = feed.fullFeed.indexFF.ltpc;
      ohlcDay = feed.fullFeed.indexFF.marketOHLC?.ohlc?.find((c) => c.interval === '1d')
        || feed.fullFeed.indexFF.marketOHLC?.ohlc?.[0];
    } else if (feed?.firstLevelWithGreeks?.ltpc) {
      ltpc = feed.firstLevelWithGreeks.ltpc;
      volume = Number(feed.firstLevelWithGreeks.vtt || 0);
    }

    if (!ltpc) continue;
    const currentPrice = Number(ltpc.ltp || 0);
    const previousClose = Number(ltpc.cp || currentPrice);
    const change = Number((currentPrice - previousClose).toFixed(2));
    const changePercent = previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

    const marketOpen = process.env.NODE_ENV === 'test' ? true : isIndianMarketOpenNow();
    const classification =
      currentPrice <= 0
        ? DATA_CLASSIFICATIONS.UNAVAILABLE
        : marketOpen
        ? DATA_CLASSIFICATIONS.REAL_TIME
        : DATA_CLASSIFICATIONS.END_OF_DAY;

    ticks.push({
      instrumentKey,
      currentPrice,
      previousClose,
      open: Number(ohlcDay?.open ?? currentPrice),
      high: Number(ohlcDay?.high ?? currentPrice),
      low: Number(ohlcDay?.low ?? currentPrice),
      volume,
      change,
      changePercent,
      ltt: ltpc.ltt ? Number(ltpc.ltt) : null,
      retrievedAt: ts.toISOString(),
      dataClassification: classification,
      dataSource: marketOpen ? 'Upstox WebSocket V3' : 'Upstox WebSocket V3 (EOD Close)',
      isStreaming: marketOpen,
      priceSourceType: marketOpen ? 'WEBSOCKET_STREAM' : 'END_OF_DAY',
    });
  }

  return ticks;
}

export class UpstoxWsFeedService {
  constructor(options = {}) {
    this.httpClient = options.httpClient || axios;
    this.WebSocketClass = options.WebSocketClass || WebSocket;
    this.broker = options.broker || priceStreamBroker;
    this.getToken = options.getToken || (() => (process.env.UPSTOX_ANALYTICS_TOKEN || '').trim());
    this.maxCombinedLtpc = Number(options.maxCombinedLtpc ?? WS_SUBSCRIPTION_LIMITS.MAX_LTPC_COMBINED);
    this.maxCombinedFull = Number(options.maxCombinedFull ?? WS_SUBSCRIPTION_LIMITS.MAX_FULL_COMBINED);

    this.buckets = {
      indices: new Set(DEFAULT_INDEX_KEYS),
      holdings: new Set(),
      watchlist: new Set(),
      viewed: new Set(),
    };
    this.userViewedKeys = new Map();
    this.maxViewedPerUser = Number(options.maxViewedPerUser ?? 50);

    this.ws = null;
    this.isStopped = true;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.status = 'IDLE';
    this.lastError = null;
    this.onTickCallbacks = new Set();
  }

  onTick(callback) {
    this.onTickCallbacks.add(callback);
    return () => this.onTickCallbacks.delete(callback);
  }

  setBucketKeys(bucketName, keys = []) {
    if (!this.buckets[bucketName]) {
      throw new Error(`Invalid subscription bucket: ${bucketName}`);
    }
    this.buckets[bucketName] = new Set(keys.filter(Boolean));
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._sendSubscriptions();
    }
  }

  setUserViewedKeys(userId, keys = []) {
    const uid = String(userId || 'anonymous');
    const clean = [...new Set(keys.filter(Boolean))].slice(0, this.maxViewedPerUser);
    if (clean.length === 0) {
      this.userViewedKeys.delete(uid);
    } else {
      this.userViewedKeys.set(uid, clean);
    }
    const union = new Set();
    for (const userKeys of this.userViewedKeys.values()) {
      for (const k of userKeys) union.add(k);
    }
    this.buckets.viewed = union;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._sendSubscriptions();
    }
  }

  /**
   * Builds a prioritized subscription plan respecting Upstox V3 combined limits:
   * Priority: indices -> holdings -> watchlist -> viewed.
   */
  buildSubscriptionPlan() {
    const ordered = [];
    const seen = new Set();

    for (const bucket of ['indices', 'holdings', 'watchlist', 'viewed']) {
      for (const key of this.buckets[bucket]) {
        if (!seen.has(key)) {
          seen.add(key);
          ordered.push({ key, bucket });
        }
      }
    }

    const selected = ordered.slice(0, this.maxCombinedLtpc);
    const droppedForCapacity = ordered.slice(this.maxCombinedLtpc).map((x) => x.key);

    // Full mode reserved for top priority keys up to maxCombinedFull; remainder in ltpc
    const fullKeys = selected
      .filter((x) => x.bucket === 'indices' || x.bucket === 'holdings')
      .slice(0, this.maxCombinedFull)
      .map((x) => x.key);
    const fullSet = new Set(fullKeys);
    const ltpcKeys = selected.filter((x) => !fullSet.has(x.key)).map((x) => x.key);

    return {
      fullKeys,
      ltpcKeys,
      totalSubscribed: selected.length,
      droppedForCapacity,
    };
  }

  async decodeBuffer(buffer) {
    const FeedResponse = await getFeedResponseProtoType();
    const message = FeedResponse.decode(new Uint8Array(buffer));
    const obj = FeedResponse.toObject(message, { longs: Number, enums: String });
    return extractNormalizedTicks(obj);
  }

  async start() {
    const token = this.getToken();
    if (!token) {
      this.status = 'NOT_CONFIGURED';
      return { started: false, status: this.status };
    }
    this.isStopped = false;
    await this._connect(token);
    return { started: true, status: this.status };
  }

  async _connect(token) {
    if (this.isStopped) return;
    try {
      this.status = 'AUTHORIZING';
      const authRes = await this.httpClient.get(AUTHORIZE_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        timeout: 8000,
        validateStatus: () => true,
      });

      const wsUrl = authRes.data?.data?.authorized_redirect_uri || authRes.data?.data?.authorizedRedirectUri;
      if (authRes.status < 200 || authRes.status >= 300 || !wsUrl) {
        throw new Error(`WS authorize failed (HTTP ${authRes.status})`);
      }

      this.status = 'CONNECTING';
      this.ws = new this.WebSocketClass(wsUrl, { followRedirects: true });

      this.ws.on('open', () => {
        this.status = 'CONNECTED';
        this.reconnectAttempts = 0;
        this.lastError = null;
        this._sendSubscriptions();
      });

      this.ws.on('message', async (data) => {
        try {
          const ticks = await this.decodeBuffer(data);
          for (const tick of ticks) {
            this.broker.broadcastTick(tick);
            for (const cb of this.onTickCallbacks) {
              try {
                cb(tick);
              } catch {
                // ignore listener error
              }
            }
          }
        } catch (err) {
          this.lastError = `Protobuf decode error: ${err.message}`;
        }
      });

      this.ws.on('error', (err) => {
        this.lastError = err.message;
      });

      this.ws.on('close', () => {
        this.status = this.isStopped ? 'STOPPED' : 'DISCONNECTED';
        if (!this.isStopped) {
          this._scheduleReconnect();
        }
      });
    } catch (err) {
      this.status = 'ERROR';
      this.lastError = err.message;
      if (!this.isStopped) {
        this._scheduleReconnect();
      }
    }
  }

  _sendSubscriptions() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const plan = this.buildSubscriptionPlan();

    if (plan.fullKeys.length > 0) {
      this.ws.send(
        Buffer.from(
          JSON.stringify({
            guid: crypto.randomUUID(),
            method: 'sub',
            data: { mode: 'full', instrumentKeys: plan.fullKeys },
          })
        )
      );
    }

    if (plan.ltpcKeys.length > 0) {
      this.ws.send(
        Buffer.from(
          JSON.stringify({
            guid: crypto.randomUUID(),
            method: 'sub',
            data: { mode: 'ltpc', instrumentKeys: plan.ltpcKeys },
          })
        )
      );
    }
  }

  _scheduleReconnect() {
    if (this.reconnectTimer || this.isStopped) return;
    this.reconnectAttempts += 1;
    const delayMs = Math.min(60000, 1000 * Math.pow(2, Math.min(this.reconnectAttempts, 6)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      const token = this.getToken();
      if (token && !this.isStopped) {
        this._connect(token);
      }
    }, delayMs);
    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  stop() {
    this.isStopped = true;
    this.status = 'STOPPED';
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  getStatus() {
    const plan = this.buildSubscriptionPlan();
    return {
      status: this.status,
      lastError: this.lastError,
      reconnectAttempts: this.reconnectAttempts,
      subscribedTotal: plan.totalSubscribed,
      fullModeCount: plan.fullKeys.length,
      ltpcModeCount: plan.ltpcKeys.length,
      droppedForCapacityCount: plan.droppedForCapacity.length,
    };
  }
}

export const upstoxWsFeedService = new UpstoxWsFeedService();
export default upstoxWsFeedService;
