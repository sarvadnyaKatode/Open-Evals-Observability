import { describe, expect, it } from "vitest";
import { ReaOeaClient } from "./index.js";

describe("@rea-oea/sdk-ts", () => {
  it("emits OTLP JSON spans, posts scores, caches prompts with SWR, and runs experiments", async () => {
    const calls: Array<{ url: string; method: string; auth: string | null; body?: unknown }> = [];
    let promptFetches = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, auth: headers.get("authorization"), body });

      if (url.endsWith("/api/public/otel/v1/traces")) {
        return new Response(JSON.stringify({ status: "accepted" }), { status: 202 });
      }
      if (url.endsWith("/api/public/scores")) {
        return new Response(JSON.stringify({ score: { id: "score_1" } }), { status: 201 });
      }
      if (url.includes("/api/public/v2/prompts/support-answer")) {
        promptFetches += 1;
        return new Response(
          JSON.stringify({
            name: "support-answer",
            version: 3,
            type: "chat",
            labels: ["production"],
            template: [
              { role: "system", content: "Use {{context}}." },
              { role: "user", content: "Question: {{question}}" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json", etag: '"v3-abc"' } },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const client = new ReaOeaClient({
      baseUrl: "http://localhost:4318",
      publicKey: ["pk", "rea", "unit"].join("-"),
      secretKey: ["unit", "secret", "key"].join("-"),
      promptCacheTtlMs: 500,
      promptCacheStaleMs: 5000,
      fetchFn: mockFetch,
    });

    let capturedTraceId = "";
    const answer = await client.trace(
      { name: "support-agent", sessionId: "sess_1", userId: "usr_1", input: "Refund?" },
      async (root) => {
        capturedTraceId = root.traceId;
        return client.withSpan(
          {
            name: "llm-call",
            spanType: "LLM",
            traceId: root.traceId,
            parentSpanId: root.spanId,
            model: "gpt-4o-mini",
            input: "Refund window?",
          },
          (child) => {
            child.setUsage({ inputTokens: 40, outputTokens: 12 });
            return "14 days";
          },
        );
      },
    );

    expect(answer).toBe("14 days");
    const flushed = await client.flush();
    expect(flushed.accepted).toBe(2);

    const otlpCall = calls.find((c) => c.url.endsWith("/api/public/otel/v1/traces"));
    expect(otlpCall?.auth).toMatch(/^Basic /);

    await client.score({ traceId: capturedTraceId, name: "faithfulness", value: 0.96 });
    expect(calls.some((c) => c.url.endsWith("/api/public/scores"))).toBe(true);

    // Prompt fetch + cache hit + SWR revalidation
    const p1 = await client.getPrompt("support-answer", { label: "production", nowMs: 1000 });
    const compiled = p1.compile({ context: "14-day policy", question: "Refund?" });
    expect(Array.isArray(compiled)).toBe(true);
    expect(promptFetches).toBe(1);

    await client.getPrompt("support-answer", { label: "production", nowMs: 1200 });
    expect(promptFetches).toBe(1); // fresh cache hit

    await client.getPrompt("support-answer", { label: "production", nowMs: 2000 });
    await new Promise((r) => setTimeout(r, 10));
    expect(promptFetches).toBe(2); // stale-while-revalidate background refresh

    const exp = await client.runExperiment({
      name: "sdk-exp",
      dataset: [
        { id: "1", input: "refund", expected: "14" },
        { id: "2", input: "cancel", expected: "anytime" },
      ],
      repetitions: 2,
      task: (q) => (q === "refund" ? "14 days" : "cancel anytime"),
      evaluator: (out, expVal) => ({
        passed: out.includes(String(expVal)),
        score: out.includes(String(expVal)) ? 1 : 0,
      }),
    });

    expect(exp.passRate).toBe(1);
    expect(exp.passAtK).toBe(1);
    expect(exp.passPowerK).toBe(1);
  });

  it("requeues spans when flush fails so they are retried, not dropped", async () => {
    let failuresLeft = 1;
    const flushedSpanCounts: number[] = [];
    const flakyFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/public/otel/v1/traces")) {
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          return new Response("boom", { status: 503 });
        }
        const body = JSON.parse(String(init?.body)) as {
          resourceSpans: Array<{ scopeSpans: Array<{ spans: unknown[] }> }>;
        };
        flushedSpanCounts.push(body.resourceSpans[0]!.scopeSpans[0]!.spans.length);
        return new Response("{}", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const client = new ReaOeaClient({
      baseUrl: "http://localhost:4318",
      publicKey: "pk-rea-unit",
      secretKey: "unit-secret-key",
      fetchFn: flakyFetch,
    });

    await client.trace({ name: "retry-me" }, async () => "ok");
    await expect(client.flush()).rejects.toThrow(/503/);
    // Second flush must resend the same span instead of an empty queue.
    const retry = await client.flush();
    expect(retry.accepted).toBe(1);
    expect(flushedSpanCounts).toEqual([1]);
    // Queue is drained after a successful flush.
    expect((await client.flush()).accepted).toBe(0);
  });

  it("routes scores/prompts to apiBaseUrl when configured separately", async () => {
    const urls: string[] = [];
    const routingFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      urls.push(url);
      if (url.includes("/api/public/scores")) {
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      if (url.includes("/api/public/v2/prompts/")) {
        return new Response(
          JSON.stringify({
            name: "p",
            version: 1,
            type: "text",
            template: "hi",
            labels: ["production"],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 202 });
    };

    const client = new ReaOeaClient({
      baseUrl: "http://localhost:4318",
      apiBaseUrl: "http://localhost:3000",
      publicKey: "pk-rea-unit",
      secretKey: "unit-secret-key",
      fetchFn: routingFetch,
    });

    await client.trace({ name: "x" }, async () => 1);
    await client.flush();
    await client.score({ traceId: "t", name: "s", value: 1 });
    await client.getPrompt("p");

    expect(urls[0]).toContain("http://localhost:4318/api/public/otel/v1/traces");
    expect(urls[1]).toContain("http://localhost:3000/api/public/scores");
    expect(urls[2]).toContain("http://localhost:3000/api/public/v2/prompts/p");
  });
});
