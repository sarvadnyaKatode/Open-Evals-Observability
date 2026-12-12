import type {
  ModelPricingRate,
  NormalizedBatch,
  NormalizedSpan,
  NormalizedTrace,
  OtlpAnyValue,
  OtlpExportTraceRequest,
  OtlpKeyValue,
  OtlpSpan,
  SpanLevel,
  SpanStatus,
  SpanType,
} from "./types.js";

const VALID_SPAN_TYPES = new Set<SpanType>([
  "LLM",
  "TOOL",
  "CHAIN",
  "RETRIEVER",
  "AGENT",
  "GUARDRAIL",
  "UNKNOWN",
]);

function unwrapAnyValue(val?: OtlpAnyValue): unknown {
  if (!val) return undefined;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.boolValue !== undefined) return val.boolValue;
  if (val.intValue !== undefined) return Number(val.intValue);
  if (val.doubleValue !== undefined) return val.doubleValue;
  if (val.bytesValue !== undefined) return val.bytesValue;
  if (val.arrayValue?.values) return val.arrayValue.values.map((v) => unwrapAnyValue(v));
  if (val.kvlistValue?.values) {
    const obj: Record<string, unknown> = {};
    for (const kv of val.kvlistValue.values) {
      obj[kv.key] = unwrapAnyValue(kv.value);
    }
    return obj;
  }
  return undefined;
}

function attrsToMap(attrs?: OtlpKeyValue[]): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const kv of attrs ?? []) {
    map[kv.key] = unwrapAnyValue(kv.value);
  }
  return map;
}

function asString(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return JSON.stringify(val);
}

function asNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function nanoToIso(nano: string | number): string {
  const ns = BigInt(nano);
  const ms = Number(ns / 1_000_000n);
  return new Date(ms).toISOString();
}

function nanoDiffMs(startNano: string | number, endNano?: string | number): number {
  if (endNano === undefined) return 0;
  const diffNs = BigInt(endNano) - BigInt(startNano);
  if (diffNs <= 0n) return 0;
  return Number(diffNs) / 1_000_000;
}

function formatUsd12(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "0.000000000000";
  return amount.toFixed(12);
}

export function normalizeEnvironment(raw: string | null): string {
  if (!raw) return "default";
  const lower = raw.toLowerCase().trim();
  if (lower.startsWith("rea-internal-")) {
    return lower.replace(/[^a-z0-9-_]/g, "").slice(0, 40) || "default";
  }
  const stripped = lower
    .replace(/^(rea[-_]|langfuse[-_])/, "")
    .replace(/[^a-z0-9-_]/g, "")
    .slice(0, 40);
  return stripped || "default";
}

function classifySpanType(attrs: Record<string, unknown>, kind?: number): SpanType {
  const oiKind = asString(attrs["openinference.span.kind"])?.toUpperCase();
  if (oiKind && VALID_SPAN_TYPES.has(oiKind as SpanType)) {
    return oiKind as SpanType;
  }
  const genOp = asString(attrs["gen_ai.operation.name"])?.toLowerCase();
  if (genOp === "chat" || genOp === "completion" || genOp === "text_completion") {
    return "LLM";
  }
  const hasGenAi = Object.keys(attrs).some((k) => k.startsWith("gen_ai."));
  if (hasGenAi && (kind === 2 || kind === 3)) {
    return "LLM";
  }
  return "UNKNOWN";
}

function deriveProvider(modelName: string | null, attrs: Record<string, unknown>): string | null {
  const explicit = asString(attrs["gen_ai.system"]) ?? asString(attrs["llm.provider"]);
  if (explicit) return explicit.toLowerCase();
  if (!modelName) return null;
  const lower = modelName.toLowerCase();
  if (lower.startsWith("gpt-") || lower.startsWith("o1") || lower.startsWith("o3")) return "openai";
  if (lower.startsWith("claude-")) return "anthropic";
  if (lower.startsWith("gemini-")) return "google";
  if (lower.includes("llama") || lower.includes("mistral")) return "ollama";
  return null;
}

function extractRetrievalDocuments(attrs: Record<string, unknown>): string | null {
  const docsByIndex = new Map<number, Record<string, unknown>>();
  const regex = /^retrieval\.documents\.(\d+)\.document\.(.+)$/;

  for (const [key, val] of Object.entries(attrs)) {
    const match = regex.exec(key);
    if (!match || !match[2]) continue;
    const idx = Number(match[1]);
    const field = match[2];
    const existing = docsByIndex.get(idx) ?? {};
    existing[field] = val;
    docsByIndex.set(idx, existing);
  }

  if (docsByIndex.size === 0) return null;

  const sorted = [...docsByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, doc]) => ({ document: doc }));

  return JSON.stringify(sorted);
}

function extractModelParameters(attrs: Record<string, unknown>): string | null {
  const params: Record<string, unknown> = {};
  const paramMap: Array<[string, string]> = [
    ["gen_ai.request.temperature", "temperature"],
    ["gen_ai.request.max_tokens", "max_tokens"],
    ["gen_ai.request.top_p", "top_p"],
    ["gen_ai.request.frequency_penalty", "frequency_penalty"],
    ["gen_ai.request.presence_penalty", "presence_penalty"],
  ];
  for (const [attrKey, paramKey] of paramMap) {
    if (attrs[attrKey] !== undefined) {
      params[paramKey] = attrs[attrKey];
    }
  }
  const oiInvocation = asString(attrs["llm.invocation_parameters"]);
  if (oiInvocation) {
    try {
      const parsed = JSON.parse(oiInvocation) as Record<string, unknown>;
      Object.assign(params, parsed);
    } catch {
      // ignore malformed invocation parameters
    }
  }
  return Object.keys(params).length > 0 ? JSON.stringify(params) : null;
}

function extractTags(attrs: Record<string, unknown>): string[] {
  const raw = attrs["tag.tags"] ?? attrs["langfuse.tags"];
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v)).filter((v) => v.length > 0);
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v));
    } catch {
      return raw ? [raw] : [];
    }
  }
  return [];
}

function mapStatus(span: OtlpSpan): { status: SpanStatus; statusMessage: string | null; level: SpanLevel } {
  const code = span.status?.code ?? 0;
  let status: SpanStatus = code === 1 ? "OK" : code === 2 ? "ERROR" : "UNSET";
  let statusMessage = span.status?.message ?? null;

  for (const ev of span.events ?? []) {
    if (ev.name === "exception") {
      const evAttrs = attrsToMap(ev.attributes);
      const exType = asString(evAttrs["exception.type"]);
      const exMsg = asString(evAttrs["exception.message"]);
      const combined = [exType, exMsg].filter(Boolean).join(": ");
      if (combined) {
        statusMessage = statusMessage ? `${statusMessage} (${combined})` : combined;
      }
      if (status === "UNSET") status = "ERROR";
    }
  }

  const level: SpanLevel = status === "ERROR" ? "ERROR" : "DEFAULT";
  return { status, statusMessage, level };
}

export function matchModelPricing(
  modelName: string | null,
  rates: ModelPricingRate[],
): ModelPricingRate | null {
  if (!modelName) return null;
  const sorted = [...rates].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  for (const rate of sorted) {
    try {
      if (new RegExp(rate.match_pattern, "i").test(modelName)) {
        return rate;
      }
    } catch {
      if (rate.model_name.toLowerCase() === modelName.toLowerCase()) {
        return rate;
      }
    }
  }
  return null;
}

export interface NormalizeOptions {
  projectId: string;
  rawBlobKey?: string | null;
  pricingRates?: ModelPricingRate[];
  eventTs?: string;
}

export function normalizeOtlpTraceRequest(
  req: OtlpExportTraceRequest,
  options: NormalizeOptions,
): NormalizedBatch {
  const { projectId, rawBlobKey = null, pricingRates = [] } = options;
  const eventTs = options.eventTs ?? new Date().toISOString();

  const normalizedSpans: NormalizedSpan[] = [];
  const traceMetaMap = new Map<
    string,
    {
      resourceAttrs: Record<string, unknown>;
      spans: Array<{ span: NormalizedSpan; attrs: Record<string, unknown> }>;
    }
  >();

  for (const rs of req.resourceSpans) {
    const resourceAttrs = attrsToMap(rs.resource?.attributes);

    for (const ss of rs.scopeSpans ?? []) {
      for (const rawSpan of ss.spans ?? []) {
        const attrs = attrsToMap(rawSpan.attributes);
        const spanType = classifySpanType(attrs, rawSpan.kind);

        const modelName =
          asString(attrs["gen_ai.request.model"]) ??
          asString(attrs["llm.model_name"]) ??
          asString(attrs["gen_ai.response.model"]) ??
          asString(attrs["model"]);

        const modelProvider = deriveProvider(modelName, attrs);
        const modelParameters = extractModelParameters(attrs);

        const promptTokens =
          asNumber(attrs["gen_ai.usage.input_tokens"]) ??
          asNumber(attrs["llm.token_count.prompt"]) ??
          asNumber(attrs["usage.prompt_tokens"]) ??
          0;
        const completionTokens =
          asNumber(attrs["gen_ai.usage.output_tokens"]) ??
          asNumber(attrs["llm.token_count.completion"]) ??
          asNumber(attrs["usage.completion_tokens"]) ??
          0;
        const explicitTotal = asNumber(attrs["llm.token_count.total"]);
        const totalTokens =
          promptTokens + completionTokens > 0
            ? promptTokens + completionTokens
            : (explicitTotal ?? 0);

        const usageDetails: Record<string, number> = {};
        if (promptTokens > 0) usageDetails.input = promptTokens;
        if (completionTokens > 0) usageDetails.output = completionTokens;
        if (totalTokens > 0) usageDetails.total = totalTokens;

        const cacheReadTokens = asNumber(attrs["gen_ai.usage.cache_read_input_tokens"]) ?? 0;
        if (cacheReadTokens > 0) usageDetails.cache_read = cacheReadTokens;

        const matchedRate = matchModelPricing(modelName, pricingRates);
        const costDetails: Record<string, string> = {};
        let totalCostNum = 0;

        if (matchedRate && (promptTokens > 0 || completionTokens > 0 || cacheReadTokens > 0)) {
          const inputCost = promptTokens * matchedRate.input_cost_per_token;
          const outputCost = completionTokens * matchedRate.output_cost_per_token;
          const cacheReadCost = cacheReadTokens * (matchedRate.cache_read_cost_per_token ?? 0);
          costDetails.input = formatUsd12(inputCost);
          costDetails.output = formatUsd12(outputCost);
          if (cacheReadCost > 0) costDetails.cache_read = formatUsd12(cacheReadCost);
          totalCostNum = inputCost + outputCost + cacheReadCost;
        }

        const retrievalDocs = extractRetrievalDocuments(attrs);
        const input =
          asString(attrs["input.value"]) ??
          asString(attrs["llm.input_messages"]) ??
          asString(attrs["gen_ai.prompt"]);
        const output =
          asString(attrs["output.value"]) ??
          asString(attrs["llm.output_messages"]) ??
          asString(attrs["gen_ai.completion"]) ??
          retrievalDocs;

        const { status, statusMessage, level } = mapStatus(rawSpan);
        const startTime = nanoToIso(rawSpan.startTimeUnixNano);
        const endTime = rawSpan.endTimeUnixNano ? nanoToIso(rawSpan.endTimeUnixNano) : null;
        const latencyMs = nanoDiffMs(rawSpan.startTimeUnixNano, rawSpan.endTimeUnixNano);

        const promptName =
          asString(attrs["rea.prompt.name"]) ?? asString(attrs["langfuse.prompt.name"]);
        const promptVersion =
          asNumber(attrs["rea.prompt.version"]) ?? asNumber(attrs["langfuse.prompt.version"]);

        const normalized: NormalizedSpan = {
          project_id: projectId,
          id: rawSpan.spanId.toLowerCase(),
          trace_id: rawSpan.traceId.toLowerCase(),
          parent_span_id: rawSpan.parentSpanId ? rawSpan.parentSpanId.toLowerCase() : null,
          name: rawSpan.name,
          span_type: spanType,
          start_time: startTime,
          end_time: endTime,
          completion_start_time: null,
          latency_ms: latencyMs,
          status,
          status_message: statusMessage,
          level,
          model_name: modelName,
          model_provider: modelProvider,
          model_parameters: modelParameters,
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens,
          usage_details: usageDetails,
          cost_details: costDetails,
          total_cost_usd: formatUsd12(totalCostNum),
          input,
          output,
          attributes: JSON.stringify(attrs),
          events: JSON.stringify(rawSpan.events ?? []),
          tags: extractTags(attrs),
          retrieval_documents: retrievalDocs,
          prompt_name: promptName,
          prompt_version: promptVersion !== null ? Math.trunc(promptVersion) : null,
          raw_blob_key: rawBlobKey,
          event_ts: eventTs,
          is_deleted: 0,
        };

        normalizedSpans.push(normalized);

        const traceBucket = traceMetaMap.get(normalized.trace_id) ?? {
          resourceAttrs,
          spans: [],
        };
        traceBucket.spans.push({ span: normalized, attrs });
        traceMetaMap.set(normalized.trace_id, traceBucket);
      }
    }
  }

  const normalizedTraces: NormalizedTrace[] = [];

  for (const [traceId, bucket] of traceMetaMap.entries()) {
    const sorted = [...bucket.spans].sort(
      (a, b) => Date.parse(a.span.start_time) - Date.parse(b.span.start_time),
    );
    const rootEntry = sorted.find((s) => s.span.parent_span_id === null) ?? sorted[0];
    if (!rootEntry) continue;
    const root = rootEntry.span;

    let maxEndMs = root.end_time ? Date.parse(root.end_time) : Date.parse(root.start_time);
    let totalTokens = 0;
    let totalCostNum = 0;
    let sessionId: string | null = null;
    let userId: string | null = null;
    let traceStatus: SpanStatus = root.status;
    let traceStatusMsg: string | null = root.status_message;
    const tagSet = new Set<string>();

    for (const { span, attrs } of sorted) {
      if (span.end_time) {
        const endMs = Date.parse(span.end_time);
        if (endMs > maxEndMs) maxEndMs = endMs;
      }
      totalTokens += span.total_tokens;
      totalCostNum += Number(span.total_cost_usd);
      if (!sessionId) {
        sessionId = asString(attrs["session.id"]) ?? asString(attrs["langfuse.session.id"]);
      }
      if (!userId) {
        userId = asString(attrs["user.id"]) ?? asString(attrs["langfuse.user.id"]);
      }
      for (const tag of span.tags) tagSet.add(tag);
      if (span.status === "ERROR") {
        traceStatus = "ERROR";
        if (!traceStatusMsg && span.status_message) traceStatusMsg = span.status_message;
      }
    }

    const startMs = Date.parse(root.start_time);
    const environment = normalizeEnvironment(
      asString(bucket.resourceAttrs["deployment.environment"]) ??
        asString(rootEntry.attrs["environment"]),
    );
    const release =
      asString(bucket.resourceAttrs["service.version"]) ?? asString(rootEntry.attrs["release"]);

    const metadata: Record<string, string> = {};
    const serviceName = asString(bucket.resourceAttrs["service.name"]);
    if (serviceName) metadata["service.name"] = serviceName;

    normalizedTraces.push({
      project_id: projectId,
      id: traceId,
      timestamp: root.start_time,
      end_time: new Date(maxEndMs).toISOString(),
      latency_ms: Math.max(0, maxEndMs - startMs),
      name: root.name,
      session_id: sessionId,
      user_id: userId,
      environment,
      release,
      version: release,
      status: traceStatus,
      status_message: traceStatusMsg,
      tags: [...tagSet],
      metadata,
      input: root.input,
      output: root.output,
      total_tokens: totalTokens,
      total_cost_usd: formatUsd12(totalCostNum),
      is_deleted: 0,
      event_ts: eventTs,
    });
  }

  return { traces: normalizedTraces, spans: normalizedSpans };
}
