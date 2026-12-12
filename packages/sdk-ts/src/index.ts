// Web-standard crypto & base64 so @rea-oea/sdk-ts runs in Node, Edge, and Browser runtimes.

export type SpanKind =
  | "LLM"
  | "TOOL"
  | "CHAIN"
  | "RETRIEVER"
  | "AGENT"
  | "GUARDRAIL"
  | "UNKNOWN";

export interface ReaOeaClientConfig {
  /**
   * OTLP ingestion endpoint origin (worker, default http://localhost:4318).
   */
  baseUrl: string;
  /**
   * Origin serving the public REST API (scores, prompts) — the Next.js web
   * app, default http://localhost:3000. Defaults to `baseUrl` when omitted
   * (only correct when a single origin fronts both services).
   */
  apiBaseUrl?: string;
  publicKey: string;
  secretKey: string;
  serviceName?: string;
  environment?: string;
  promptCacheTtlMs?: number;
  promptCacheStaleMs?: number;
  fetchFn?: typeof fetch;
}

export interface SpanOptions {
  name: string;
  spanType?: SpanKind;
  traceId?: string;
  parentSpanId?: string;
  sessionId?: string;
  userId?: string;
  model?: string;
  input?: unknown;
  attributes?: Record<string, string | number | boolean>;
}

export interface ActiveSpan {
  traceId: string;
  spanId: string;
  setOutput: (output: unknown) => void;
  setUsage: (usage: { inputTokens: number; outputTokens: number }) => void;
  setAttribute: (key: string, value: string | number | boolean) => void;
}

export interface ScoreInput {
  traceId: string;
  spanId?: string;
  name: string;
  value: number;
  stringValue?: string;
  dataType?: "NUMERIC" | "BOOLEAN" | "CATEGORICAL";
  comment?: string;
}

export interface PromptMessage {
  role: string;
  content: string;
}

export interface PromptPayload {
  name: string;
  version: number;
  type: "text" | "chat";
  template: string | PromptMessage[];
  labels: string[];
  config?: Record<string, unknown>;
}

export class CompiledPrompt {
  constructor(public readonly prompt: PromptPayload) {}

  compile(variables: Record<string, string> = {}): string | PromptMessage[] {
    const replace = (text: string) =>
      text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) =>
        variables[key] !== undefined ? variables[key]! : `{{${key}}}`,
      );
    if (typeof this.prompt.template === "string") {
      return replace(this.prompt.template);
    }
    return this.prompt.template.map((msg) => ({
      ...msg,
      content: replace(msg.content),
    }));
  }
}

interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: Array<{
    key: string;
    value: { stringValue?: string; intValue?: string; doubleValue?: number; boolValue?: boolean };
  }>;
  status: { code: number; message?: string };
}

interface PromptCacheEntry {
  prompt: PromptPayload;
  etag?: string;
  fetchedAt: number;
  revalidating?: boolean;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toOtlpAttr(key: string, value: string | number | boolean) {
  if (typeof value === "boolean") return { key, value: { boolValue: value } };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { key, value: { intValue: String(value) } }
      : { key, value: { doubleValue: value } };
  }
  return { key, value: { stringValue: value } };
}

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) res = (res * (n - r + i)) / i;
  return res;
}

export class ReaOeaClient {
  private readonly baseUrl: string;
  private readonly apiBaseUrl: string;
  private readonly authHeader: string;
  private readonly serviceName: string;
  private readonly environment: string;
  private readonly promptCacheTtlMs: number;
  private readonly promptCacheStaleMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly pendingSpans: OtlpSpan[] = [];
  private readonly promptCache = new Map<string, PromptCacheEntry>();

  constructor(config: ReaOeaClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiBaseUrl = (config.apiBaseUrl ?? config.baseUrl).replace(/\/+$/, "");
    this.authHeader = `Basic ${btoa(`${config.publicKey}:${config.secretKey}`)}`;
    this.serviceName = config.serviceName ?? "rea-oea-ts-app";
    this.environment = config.environment ?? "production";
    this.promptCacheTtlMs = config.promptCacheTtlMs ?? 60_000;
    this.promptCacheStaleMs = config.promptCacheStaleMs ?? 300_000;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async withSpan<T>(
    options: SpanOptions,
    fn: (span: ActiveSpan) => Promise<T> | T,
  ): Promise<T> {
    const traceId = options.traceId ?? randomHex(16);
    const spanId = randomHex(8);
    const startNs = BigInt(Date.now()) * 1_000_000n;

    const attrs: Record<string, string | number | boolean> = {
      "openinference.span.kind": options.spanType ?? "CHAIN",
      "deployment.environment": this.environment,
      ...(options.attributes ?? {}),
    };
    if (options.sessionId) attrs["session.id"] = options.sessionId;
    if (options.userId) attrs["user.id"] = options.userId;
    if (options.model) attrs["gen_ai.request.model"] = options.model;
    if (options.input !== undefined) {
      attrs["input.value"] =
        typeof options.input === "string" ? options.input : JSON.stringify(options.input);
    }

    const active: ActiveSpan = {
      traceId,
      spanId,
      setOutput: (output) => {
        attrs["output.value"] =
          typeof output === "string" ? output : JSON.stringify(output);
      },
      setUsage: ({ inputTokens, outputTokens }) => {
        attrs["gen_ai.usage.input_tokens"] = inputTokens;
        attrs["gen_ai.usage.output_tokens"] = outputTokens;
      },
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
    };

    let statusCode = 1;
    let statusMessage: string | undefined;
    try {
      const result = await fn(active);
      if (attrs["output.value"] === undefined && result !== undefined) {
        active.setOutput(result);
      }
      return result;
    } catch (err) {
      statusCode = 2;
      statusMessage = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      const endNs = BigInt(Date.now()) * 1_000_000n;
      this.pendingSpans.push({
        traceId,
        spanId,
        parentSpanId: options.parentSpanId,
        name: options.name,
        kind: 1,
        startTimeUnixNano: startNs.toString(),
        endTimeUnixNano: (endNs > startNs ? endNs : startNs + 1_000_000n).toString(),
        attributes: Object.entries(attrs).map(([k, v]) => toOtlpAttr(k, v)),
        status: statusMessage ? { code: statusCode, message: statusMessage } : { code: statusCode },
      });
    }
  }

  async trace<T>(
    options: Omit<SpanOptions, "parentSpanId">,
    fn: (span: ActiveSpan) => Promise<T> | T,
  ): Promise<T> {
    return this.withSpan({ ...options, spanType: options.spanType ?? "AGENT" }, fn);
  }

  async flush(): Promise<{ accepted: number }> {
    if (this.pendingSpans.length === 0) return { accepted: 0 };
    const batch = this.pendingSpans.splice(0, this.pendingSpans.length);
    const payload = {
      resourceSpans: [
        {
          resource: {
            attributes: [toOtlpAttr("service.name", this.serviceName)],
          },
          scopeSpans: [
            {
              scope: { name: "@rea-oea/sdk-ts", version: "0.1.0" },
              spans: batch,
            },
          ],
        },
      ],
    };

    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/api/public/otel/v1/traces`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: this.authHeader,
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      // Requeue at the front so spans are retried on the next flush instead
      // of being silently dropped on transient network failures.
      this.pendingSpans.unshift(...batch);
      throw err;
    }

    if (!res.ok) {
      this.pendingSpans.unshift(...batch);
      throw new Error(`OTLP flush failed with status ${res.status}`);
    }
    return { accepted: batch.length };
  }

  async score(input: ScoreInput): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(`${this.apiBaseUrl}/api/public/scores`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: this.authHeader,
      },
      body: JSON.stringify({
        trace_id: input.traceId,
        span_id: input.spanId ?? null,
        name: input.name,
        value: input.value,
        string_value: input.stringValue ?? null,
        dataType: input.dataType ?? "NUMERIC",
        source: "API",
        comment: input.comment ?? null,
      }),
    });
    if (!res.ok) {
      throw new Error(`Score submission failed with status ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async getPrompt(
    name: string,
    options?: { label?: string; version?: number; nowMs?: number },
  ): Promise<CompiledPrompt> {
    const cacheKey = `${name}:${options?.version ?? options?.label ?? "production"}`;
    const now = options?.nowMs ?? Date.now();
    const cached = this.promptCache.get(cacheKey);

    if (cached) {
      const age = now - cached.fetchedAt;
      if (age < this.promptCacheTtlMs) {
        return new CompiledPrompt(cached.prompt);
      }
      if (age < this.promptCacheStaleMs) {
        if (!cached.revalidating) {
          cached.revalidating = true;
          void this.fetchPromptFromOrigin(name, options, cacheKey, cached.etag, now).finally(() => {
            const entry = this.promptCache.get(cacheKey);
            if (entry) entry.revalidating = false;
          });
        }
        return new CompiledPrompt(cached.prompt);
      }
    }

    const fresh = await this.fetchPromptFromOrigin(name, options, cacheKey, cached?.etag, now);
    return new CompiledPrompt(fresh);
  }

  private async fetchPromptFromOrigin(
    name: string,
    options: { label?: string; version?: number } | undefined,
    cacheKey: string,
    etag?: string,
    nowMs?: number,
  ): Promise<PromptPayload> {
    const params = new URLSearchParams();
    if (options?.version !== undefined) params.set("version", String(options.version));
    else if (options?.label) params.set("label", options.label);

    const url = `${this.apiBaseUrl}/api/public/v2/prompts/${encodeURIComponent(name)}${
      params.toString() ? `?${params.toString()}` : ""
    }`;
    const headers: Record<string, string> = { authorization: this.authHeader };
    if (etag) headers["if-none-match"] = etag;

    const res = await this.fetchFn(url, { method: "GET", headers });
    const ts = nowMs ?? Date.now();
    if (res.status === 304) {
      const existing = this.promptCache.get(cacheKey);
      if (existing) {
        existing.fetchedAt = ts;
        return existing.prompt;
      }
    }
    if (!res.ok) {
      throw new Error(`Prompt fetch failed with status ${res.status}`);
    }
    const prompt = (await res.json()) as PromptPayload;
    this.promptCache.set(cacheKey, {
      prompt,
      etag: res.headers.get("etag") ?? undefined,
      fetchedAt: ts,
    });
    return prompt;
  }

  async runExperiment<TInput, TOutput>(params: {
    name: string;
    dataset: Array<{ id: string; input: TInput; expected?: unknown }>;
    task: (input: TInput) => Promise<TOutput> | TOutput;
    evaluator: (output: TOutput, expected?: unknown) => Promise<{ passed: boolean; score: number }> | { passed: boolean; score: number };
    repetitions?: number;
  }): Promise<{
    name: string;
    itemCount: number;
    repetitions: number;
    passRate: number;
    passAtK: number;
    passPowerK: number;
  }> {
    const k = Math.max(1, params.repetitions ?? 1);
    let totalPassed = 0;
    let totalTrials = 0;
    let passAtKSum = 0;
    let passPowerKSum = 0;

    for (const item of params.dataset) {
      let itemPassed = 0;
      for (let r = 0; r < k; r++) {
        const output = await params.task(item.input);
        const evalRes = await params.evaluator(output, item.expected);
        totalTrials += 1;
        if (evalRes.passed) {
          totalPassed += 1;
          itemPassed += 1;
        }
      }
      const denom = combinations(k, k);
      const itemPassAtK = k - itemPassed < k ? 1 : denom > 0 ? 1 - combinations(k - itemPassed, k) / denom : 0;
      passAtKSum += itemPassAtK;
      passPowerKSum += Math.pow(itemPassed / k, k);
    }

    const itemCount = Math.max(1, params.dataset.length);
    return {
      name: params.name,
      itemCount: params.dataset.length,
      repetitions: k,
      passRate: Number((totalPassed / Math.max(1, totalTrials)).toFixed(4)),
      passAtK: Number((passAtKSum / itemCount).toFixed(4)),
      passPowerK: Number((passPowerKSum / itemCount).toFixed(4)),
    };
  }
}

export const sdkName = "@rea-oea/sdk-ts";
