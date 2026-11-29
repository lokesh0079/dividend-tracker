/**
 * Adapter Registry
 * Manages registered source adapters, provides discovery, health checks, and execution coordination.
 */
import NseCorporateActionAdapter from './NseCorporateActionAdapter.js';
import BseCorporateActionAdapter from './BseCorporateActionAdapter.js';
import VerifiedFilingAdapter from './VerifiedFilingAdapter.js';

class AdapterRegistry {
  constructor() {
    this.adapters = new Map();

    // Register default exchange adapters
    this.register(new NseCorporateActionAdapter());
    this.register(new BseCorporateActionAdapter());
    this.register(new VerifiedFilingAdapter());
  }

  register(adapter) {
    if (!adapter.sourceId) {
      throw new Error('Adapter must have a sourceId');
    }
    this.adapters.set(adapter.sourceId, adapter);
  }

  get(sourceId) {
    return this.adapters.get(sourceId) || null;
  }

  getAll() {
    return Array.from(this.adapters.values());
  }

  getEnabled() {
    return this.getAll().filter((a) => a.isAvailable !== false);
  }

  getProductionReady() {
    return this.getAll().filter((a) => a.isProductionReady === true);
  }

  async getHealthStatus() {
    const statuses = [];
    for (const adapter of this.adapters.values()) {
      const status = await adapter.healthCheck();
      statuses.push({
        ...status,
        description: adapter.description,
        exchange: adapter.exchange,
        baseUrl: adapter.baseUrl,
      });
    }
    return statuses;
  }
}

export const adapterRegistry = new AdapterRegistry();
export default adapterRegistry;
