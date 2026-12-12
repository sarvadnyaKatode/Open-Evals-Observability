import { randomBytes } from "node:crypto";
import type { ModelPricing } from "../schemas/pricing.js";
import type { Prompt } from "../schemas/evals.js";

/**
 * Minimal Redis client contract compatible with `ioredis` and test doubles.
 */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: "EX", time: number): Promise<unknown>;
  mget(...keys: string[]): Promise<(string | null)[]>;
}

export interface SwrEpochCacheOptions<T> {
  namespace: string;
  maxEntries?: number;
  freshTtlMs?: number;
  staleTtlMs?: number;
  redisTtlSeconds?: number;
  epochTtlSeconds?: number;
  redis?: RedisLike | null;
  now?: () => number;
  serialize?: (value: T) => string;
  deserialize?: (raw: string) => T;
}

export interface CacheLookupResult<T> {
  value: T | null;
  source: "l1" | "l2" | "l3" | "miss";
  stale: boolean;
}

interface L1Entry<T> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

const DEFAULT_MAX_ENTRIES = 5_000;
const DEFAULT_FRESH_TTL_MS = 60_000;
const DEFAULT_STALE_TTL_MS = 300_000;
const DEFAULT_REDIS_TTL_SECONDS = 300;
const DEFAULT_EPOCH_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * ADR-004 3-Layer Cache (L1 in-process LRU -> L2 Redis -> L3 Postgres loader)
 * with Stale-While-Revalidate (SWR) background refresh and O(1) Redis epoch invalidation.
 */
export class SwrEpochCache<T> {
  private readonly l1 = new Map<string, L1Entry<T>>();
  private readonly inflight = new Map<string, Promise<T | null>>();
  private readonly namespace: string;
  private readonly maxEntries: number;
  private readonly freshTtlMs: number;
  private readonly staleTtlMs: number;
  private readonly redisTtlSeconds: number;
  private readonly epochTtlSeconds: number;
  private readonly redis: RedisLike | null;
  private readonly now: () => number;
  private readonly serialize: (value: T) => string;
  private readonly deserialize: (raw: string) => T;

  constructor(options: SwrEpochCacheOptions<T>) {
    this.namespace = options.namespace;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.freshTtlMs = options.freshTtlMs ?? DEFAULT_FRESH_TTL_MS;
    this.staleTtlMs = options.staleTtlMs ?? DEFAULT_STALE_TTL_MS;
    this.redisTtlSeconds = options.redisTtlSeconds ?? DEFAULT_REDIS_TTL_SECONDS;
    this.epochTtlSeconds = options.epochTtlSeconds ?? DEFAULT_EPOCH_TTL_SECONDS;
    this.redis = options.redis ?? null;
    this.now = options.now ?? (() => Date.now());
    this.serialize = options.serialize ?? ((val) => JSON.stringify(val));
    this.deserialize = options.deserialize ?? ((raw) => JSON.parse(raw) as T);
  }

  async readEpochs(epochKeys: readonly string[]): Promise<string[]> {
    if (!this.redis || epochKeys.length === 0) {
      return epochKeys.map(() => "0");
    }
    try {
      const values = await this.redis.mget(...epochKeys);
      return values.map((v) => v ?? "0");
    } catch {
      return epochKeys.map(() => "0");
    }
  }

  async rotateEpoch(epochKey: string): Promise<string> {
    const token = randomBytes(6).toString("base64url");
    this.l1.clear();
    if (this.redis) {
      await this.redis.set(epochKey, token, "EX", this.epochTtlSeconds);
    }
    return token;
  }

  clearL1(): void {
    this.l1.clear();
  }

  private setL1(key: string, value: T): void {
    const current = this.now();
    if (this.l1.has(key)) {
      this.l1.delete(key);
    } else if (this.l1.size >= this.maxEntries) {
      const oldestKey = this.l1.keys().next().value;
      if (oldestKey !== undefined) {
        this.l1.delete(oldestKey);
      }
    }
    this.l1.set(key, {
      value,
      expiresAt: current + this.freshTtlMs,
      staleUntil: current + this.freshTtlMs + this.staleTtlMs,
    });
  }

  private async refresh(cacheKey: string, loader: () => Promise<T | null>): Promise<T | null> {
    const existing = this.inflight.get(cacheKey);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      try {
        const loaded = await loader();
        if (loaded === null) {
          return null;
        }
        this.setL1(cacheKey, loaded);
        if (this.redis) {
          try {
            await this.redis.set(cacheKey, this.serialize(loaded), "EX", this.redisTtlSeconds);
          } catch {
            // Redis write failure is non-fatal; L1 retains fresh copy.
          }
        }
        return loaded;
      } finally {
        this.inflight.delete(cacheKey);
      }
    })();

    this.inflight.set(cacheKey, promise);
    return promise;
  }

  async getOrLoad(params: {
    key: string;
    epochKeys?: readonly string[];
    loader: () => Promise<T | null>;
  }): Promise<CacheLookupResult<T>> {
    const epochs = params.epochKeys ? await this.readEpochs(params.epochKeys) : [];
    const epochSuffix = epochs.length > 0 ? `:${epochs.join(".")}` : "";
    const fullKey = `${this.namespace}:${params.key}${epochSuffix}`;
    const current = this.now();

    const l1Entry = this.l1.get(fullKey);
    if (l1Entry) {
      // Touch for LRU ordering
      this.l1.delete(fullKey);
      this.l1.set(fullKey, l1Entry);

      if (current <= l1Entry.expiresAt) {
        return { value: l1Entry.value, source: "l1", stale: false };
      }
      if (current <= l1Entry.staleUntil) {
        void this.refresh(fullKey, params.loader).catch(() => undefined);
        return { value: l1Entry.value, source: "l1", stale: true };
      }
      this.l1.delete(fullKey);
    }

    if (this.redis) {
      try {
        const raw = await this.redis.get(fullKey);
        if (raw !== null) {
          const parsed = this.deserialize(raw);
          this.setL1(fullKey, parsed);
          return { value: parsed, source: "l2", stale: false };
        }
      } catch {
        // Fall through to L3 loader if Redis is unavailable.
      }
    }

    const loaded = await this.refresh(fullKey, params.loader);
    if (loaded === null) {
      return { value: null, source: "miss", stale: false };
    }
    return { value: loaded, source: "l3", stale: false };
  }
}

export function getModelPriceGlobalEpochKey(): string {
  return "model-price-epoch:global";
}

export function getModelPriceProjectEpochKey(projectId: string): string {
  return `model-price-epoch:${projectId}`;
}

export function getPromptEpochKey(projectId: string, promptName: string): string {
  return `prompt-epoch:${projectId}:${promptName}`;
}

/**
 * Specialized ADR-004 cache for per-project model pricing tables.
 * Key shape: `model-price-tiers:{projectId}:{globalEpoch}.{projectEpoch}:{scope}`
 */
export class ModelPricingCache {
  private readonly cache: SwrEpochCache<ModelPricing[]>;

  constructor(options: Omit<SwrEpochCacheOptions<ModelPricing[]>, "namespace"> = {}) {
    this.cache = new SwrEpochCache<ModelPricing[]>({
      freshTtlMs: 10_000,
      staleTtlMs: 60_000,
      redisTtlSeconds: 300,
      ...options,
      namespace: "model-price-tiers",
    });
  }

  getForProject(
    projectId: string,
    loader: () => Promise<ModelPricing[]>,
    modelKey = "all",
  ): Promise<CacheLookupResult<ModelPricing[]>> {
    return this.cache.getOrLoad({
      key: `${projectId}:${encodeURIComponent(modelKey)}`,
      epochKeys: [getModelPriceGlobalEpochKey(), getModelPriceProjectEpochKey(projectId)],
      loader,
    });
  }

  invalidateProject(projectId: string): Promise<string> {
    return this.cache.rotateEpoch(getModelPriceProjectEpochKey(projectId));
  }

  invalidateGlobal(): Promise<string> {
    return this.cache.rotateEpoch(getModelPriceGlobalEpochKey());
  }
}

/**
 * Specialized ADR-004 cache for versioned Prompt Registry lookups.
 * Key shape: `prompt-cache:{projectId}:{name}:{label}:{epoch}`
 */
export class PromptVersionCache {
  private readonly cache: SwrEpochCache<Prompt>;

  constructor(options: Omit<SwrEpochCacheOptions<Prompt>, "namespace"> = {}) {
    this.cache = new SwrEpochCache<Prompt>({
      freshTtlMs: 60_000,
      staleTtlMs: 300_000,
      redisTtlSeconds: 300,
      ...options,
      namespace: "prompt-cache",
    });
  }

  getByLabelOrVersion(
    projectId: string,
    name: string,
    labelOrVersion: string | number,
    loader: () => Promise<Prompt | null>,
  ): Promise<CacheLookupResult<Prompt>> {
    return this.cache.getOrLoad({
      key: `${projectId}:${encodeURIComponent(name)}:${encodeURIComponent(String(labelOrVersion))}`,
      epochKeys: [getPromptEpochKey(projectId, name)],
      loader,
    });
  }

  invalidatePrompt(projectId: string, name: string): Promise<string> {
    return this.cache.rotateEpoch(getPromptEpochKey(projectId, name));
  }
}
