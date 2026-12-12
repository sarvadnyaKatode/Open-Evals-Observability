import { describe, expect, it, vi } from "vitest";
import {
  ModelPricingCache,
  PromptVersionCache,
  SwrEpochCache,
  type RedisLike,
} from "../cache/swr-epoch-cache.js";
import type { Prompt } from "../schemas/evals.js";

function createMockRedis(): RedisLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
      return "OK";
    },
    async mget(...keys) {
      return keys.map((k) => store.get(k) ?? null);
    },
  };
}

describe("ADR-004 3-layer SWR + Redis epoch cache", () => {
  it("progresses L3 -> L1 fresh -> L1 stale (SWR refresh) and invalidates via epoch rotation", async () => {
    const redis = createMockRedis();
    let nowMs = 1_000_000;
    let loadCount = 0;

    const cache = new SwrEpochCache<{ v: number }>({
      namespace: "test-ns",
      freshTtlMs: 1_000,
      staleTtlMs: 5_000,
      redis,
      now: () => nowMs,
    });

    const loader = async () => {
      loadCount += 1;
      return { v: loadCount };
    };

    const first = await cache.getOrLoad({
      key: "item",
      epochKeys: ["test-epoch:p1"],
      loader,
    });
    expect(first).toEqual({ value: { v: 1 }, source: "l3", stale: false });

    const second = await cache.getOrLoad({
      key: "item",
      epochKeys: ["test-epoch:p1"],
      loader,
    });
    expect(second).toEqual({ value: { v: 1 }, source: "l1", stale: false });
    expect(loadCount).toBe(1);

    // Advance into stale window: returns stale value immediately and triggers background refresh.
    nowMs += 2_000;
    const staleHit = await cache.getOrLoad({
      key: "item",
      epochKeys: ["test-epoch:p1"],
      loader,
    });
    expect(staleHit).toEqual({ value: { v: 1 }, source: "l1", stale: true });

    await vi.waitFor(() => expect(loadCount).toBe(2));

    const refreshed = await cache.getOrLoad({
      key: "item",
      epochKeys: ["test-epoch:p1"],
      loader,
    });
    expect(refreshed).toEqual({ value: { v: 2 }, source: "l1", stale: false });

    // Rotating the epoch forces L3 reload across all instances sharing Redis.
    await cache.rotateEpoch("test-epoch:p1");
    const afterInvalidation = await cache.getOrLoad({
      key: "item",
      epochKeys: ["test-epoch:p1"],
      loader,
    });
    expect(afterInvalidation).toEqual({ value: { v: 3 }, source: "l3", stale: false });
  });

  it("supports PromptVersionCache L2 Redis hit and ModelPricingCache epoch invalidation", async () => {
    const redis = createMockRedis();
    const promptCacheA = new PromptVersionCache({ redis });
    const promptCacheB = new PromptVersionCache({ redis });

    const samplePrompt: Prompt = {
      id: "prompt_1",
      project_id: "proj_1",
      name: "support-answer",
      version: 1,
      type: "text",
      template: "Hello {{name}}",
      config: {},
      labels: ["production"],
      tags: [],
    };

    const resA = await promptCacheA.getByLabelOrVersion(
      "proj_1",
      "support-answer",
      "production",
      async () => samplePrompt,
    );
    expect(resA.source).toBe("l3");

    // Second instance misses L1 but hits L2 Redis without hitting Postgres loader.
    const resB = await promptCacheB.getByLabelOrVersion(
      "proj_1",
      "support-answer",
      "production",
      async () => {
        throw new Error("Should not hit L3 loader");
      },
    );
    expect(resB.source).toBe("l2");
    expect(resB.value?.version).toBe(1);

    // Invalidating prompt rotates epoch so instance B fetches v2.
    await promptCacheA.invalidatePrompt("proj_1", "support-answer");
    const resBUpdated = await promptCacheB.getByLabelOrVersion(
      "proj_1",
      "support-answer",
      "production",
      async () => ({ ...samplePrompt, version: 2 }),
    );
    expect(resBUpdated.source).toBe("l3");
    expect(resBUpdated.value?.version).toBe(2);

    const pricingCache = new ModelPricingCache({ redis });
    let pricingCalls = 0;
    await pricingCache.getForProject("proj_1", async () => {
      pricingCalls += 1;
      return [];
    });
    await pricingCache.invalidateProject("proj_1");
    await pricingCache.getForProject("proj_1", async () => {
      pricingCalls += 1;
      return [];
    });
    expect(pricingCalls).toBe(2);
  });
});
