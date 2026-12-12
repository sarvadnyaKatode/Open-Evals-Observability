import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SpanRecord, SpanType, TraceRecord } from "./types";

interface OtlpAnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values?: OtlpAnyValue[] };
}

interface OtlpAttribute {
  key: string;
  value?: OtlpAnyValue;
}

interface OtlpSpanInput {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name?: string;
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  attributes?: OtlpAttribute[];
  events?: Array<{ name?: string; timeUnixNano?: string | number; attributes?: OtlpAttribute[] }>;
  status?: { code?: number | string; message?: string };
}

interface OtlpPayload {
  resourceSpans?: Array<{
    resource?: { attributes?: OtlpAttribute[] };
    scopeSpans?: Array<{
      scope?: { name?: string; version?: string };
      spans?: OtlpSpanInput[];
    }>;
  }>;
}

export interface LiveTelemetryStore {
  traces: TraceRecord[];
  spans: SpanRecord[];
}

function resolveLiveFile(): string {
  const dir = resolve(process.cwd(), ".rea-oea-data");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return resolve(dir, "live-telemetry.json");
}

export function loadLiveTelemetry(): LiveTelemetryStore {
  const filePath = resolveLiveFile();
  if (!existsSync(filePath)) return { traces: [], spans: [] };
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as LiveTelemetryStore;
  } catch {
    return { traces: [], spans: [] };
  }
}

function saveLiveTelemetry(data: LiveTelemetryStore): void {
  const filePath = resolveLiveFile();
  writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function unwrapAttr(val?: OtlpAnyValue): unknown {
  if (!val) return undefined;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.intValue !== undefined) return Number(val.intValue);
  if (val.doubleValue !== undefined) return val.doubleValue;
  if (val.boolValue !== undefined) return val.boolValue;
  if (val.arrayValue?.values) return val.arrayValue.values.map(unwrapAttr);
  return undefined;
}

function attrMap(attrs?: OtlpAttribute[]): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const a of attrs ?? []) {
    map[a.key] = unwrapAttr(a.value);
  }
  return map;
}

function classifySpanType(attrs: Record<string, unknown>): SpanType {
  const raw = String(
    attrs["openinference.span.kind"] ??
      attrs["rea.span.type"] ??
      attrs["gen_ai.operation.name"] ??
      "",
  ).toUpperCase();
  if (raw.includes("LLM") || raw === "CHAT" || raw === "TEXT_COMPLETION") return "LLM";
  if (raw.includes("TOOL")) return "TOOL";
  if (raw.includes("RETRIEV")) return "RETRIEVER";
  if (raw.includes("AGENT")) return "AGENT";
  if (raw.includes("GUARD")) return "GUARDRAIL";
  if (raw.includes("CHAIN") || raw.includes("WORKFLOW")) return "CHAIN";
  if (attrs["gen_ai.request.model"] || attrs["llm.model_name"]) return "LLM";
  return "CHAIN";
}

function estimateCostUsd(model: string | null, inputTokens: number, outputTokens: number): number {
  if (!model) return 0;
  const m = model.toLowerCase();
  if (m.includes("llama") || m.includes("ollama")) return 0;
  if (m.includes("gpt-4o-mini")) {
    return Number(((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000).toFixed(8));
  }
  if (m.includes("gpt-4o")) {
    return Number(((inputTokens * 2.5 + outputTokens * 10.0) / 1_000_000).toFixed(8));
  }
  if (m.includes("claude")) {
    return Number(((inputTokens * 3.0 + outputTokens * 15.0) / 1_000_000).toFixed(8));
  }
  return Number(((inputTokens * 0.5 + outputTokens * 1.5) / 1_000_000).toFixed(8));
}

function nsToIso(ns?: string | number): string {
  if (!ns) return new Date().toISOString();
  const num = Number(ns);
  if (!Number.isFinite(num) || num <= 0) return new Date().toISOString();
  const ms = num > 1e15 ? Math.floor(num / 1e6) : num;
  return new Date(ms).toISOString();
}

export function ingestOtlpPayload(
  projectId: string,
  payload: OtlpPayload,
): { acceptedTraces: number; acceptedSpans: number; traceIds: string[] } {
  const store = loadLiveTelemetry();
  const newSpans: SpanRecord[] = [];
  const touchedTraces = new Map<string, SpanRecord[]>();

  for (const rs of payload.resourceSpans ?? []) {
    const resAttrs = attrMap(rs.resource?.attributes);
    const serviceName = String(resAttrs["service.name"] ?? "external-agent");
    const env = String(resAttrs["deployment.environment"] ?? "production");

    for (const ss of rs.scopeSpans ?? []) {
      for (const rawSpan of ss.spans ?? []) {
        const traceId = rawSpan.traceId || `trace_${Date.now()}`;
        const spanId = rawSpan.spanId || `span_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const attrs = { ...resAttrs, ...attrMap(rawSpan.attributes) };

        const startIso = nsToIso(rawSpan.startTimeUnixNano);
        const endIso = nsToIso(rawSpan.endTimeUnixNano);
        const latencyMs = Math.max(1, Date.parse(endIso) - Date.parse(startIso));

        const modelName =
          (attrs["gen_ai.request.model"] as string | undefined) ??
          (attrs["llm.model_name"] as string | undefined) ??
          null;
        const promptTokens = Number(
          attrs["gen_ai.usage.input_tokens"] ?? attrs["llm.token_count.prompt"] ?? 0,
        );
        const completionTokens = Number(
          attrs["gen_ai.usage.output_tokens"] ?? attrs["llm.token_count.completion"] ?? 0,
        );
        const totalTokens = promptTokens + completionTokens;
        const costUsd = estimateCostUsd(modelName, promptTokens, completionTokens);

        const rawStatus = rawSpan.status?.code;
        const isError = rawStatus === 2 || rawStatus === "STATUS_CODE_ERROR" || rawStatus === "ERROR";
        const spanType = classifySpanType(attrs);

        const inputVal = attrs["input.value"] ?? attrs["gen_ai.prompt"] ?? null;
        const outputVal = attrs["output.value"] ?? attrs["gen_ai.completion"] ?? null;

        const spanRecord: SpanRecord = {
          project_id: projectId,
          id: spanId,
          trace_id: traceId,
          parent_span_id: rawSpan.parentSpanId || null,
          name: rawSpan.name || serviceName,
          span_type: spanType,
          start_time: startIso,
          end_time: endIso,
          latency_ms: latencyMs,
          status: isError ? "ERROR" : "OK",
          status_message: rawSpan.status?.message ?? null,
          model_name: modelName,
          model_provider: (attrs["gen_ai.system"] as string | undefined) ?? null,
          model_parameters: JSON.stringify({
            temperature: attrs["gen_ai.request.temperature"],
            max_tokens: attrs["gen_ai.request.max_tokens"],
          }),
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens,
          total_cost_usd: costUsd.toFixed(8),
          completion_start_time: null,
          usage_details: {},
          cost_details: {},
          input: inputVal !== null ? (typeof inputVal === "string" ? inputVal : JSON.stringify(inputVal)) : null,
          output: outputVal !== null ? (typeof outputVal === "string" ? outputVal : JSON.stringify(outputVal)) : null,
          attributes: JSON.stringify({ ...attrs, "deployment.environment": env }),
          events: JSON.stringify(rawSpan.events ?? []),
          prompt_name: (attrs["rea.prompt.name"] as string | undefined) ?? null,
          prompt_version:
            attrs["rea.prompt.version"] !== undefined ? Number(attrs["rea.prompt.version"]) : null,
        };

        newSpans.push(spanRecord);
        const list = touchedTraces.get(traceId) ?? [];
        list.push(spanRecord);
        touchedTraces.set(traceId, list);
      }
    }
  }

  // Upsert spans
  const spanById = new Map(store.spans.map((s) => [`${s.project_id}:${s.id}`, s]));
  for (const s of newSpans) {
    spanById.set(`${s.project_id}:${s.id}`, s);
  }
  store.spans = [...spanById.values()];

  // Recompute parent TraceRecords for each touched trace_id
  const traceById = new Map(store.traces.map((t) => [`${t.project_id}:${t.id}`, t]));
  const traceIds: string[] = [];

  for (const [traceId, batchSpans] of touchedTraces.entries()) {
    traceIds.push(traceId);
    const allTraceSpans = store.spans.filter(
      (s) => s.project_id === projectId && s.trace_id === traceId,
    );
    const rootSpan =
      allTraceSpans.find((s) => !s.parent_span_id) ?? batchSpans[0]!;
    const rootAttrs = JSON.parse(rootSpan.attributes || "{}") as Record<string, unknown>;

    const minStart = Math.min(...allTraceSpans.map((s) => Date.parse(s.start_time)));
    const maxEnd = Math.max(...allTraceSpans.map((s) => Date.parse(s.end_time ?? s.start_time)));
    const totalTokens = allTraceSpans.reduce((sum, s) => sum + s.total_tokens, 0);
    const totalCost = allTraceSpans.reduce((sum, s) => sum + Number(s.total_cost_usd), 0);
    const hasError = allTraceSpans.some((s) => s.status === "ERROR");

    const traceRecord: TraceRecord = {
      project_id: projectId,
      id: traceId,
      name: rootSpan.name,
      session_id: (rootAttrs["session.id"] as string | undefined) ?? null,
      user_id: (rootAttrs["user.id"] as string | undefined) ?? null,
      environment: String(rootAttrs["deployment.environment"] ?? "production"),
      release: null,
      version: null,
      tags: ["live-otlp", String(rootAttrs["service.name"] ?? "agent")],
      status: hasError ? "ERROR" : "OK",
      status_message: hasError ? rootSpan.status_message : null,
      latency_ms: Math.max(1, maxEnd - minStart),
      total_tokens: totalTokens,
      total_cost_usd: totalCost.toFixed(8),
      timestamp: new Date(minStart).toISOString(),
      end_time: new Date(maxEnd).toISOString(),
      input: rootSpan.input,
      output: rootSpan.output,
      metadata: { service: String(rootAttrs["service.name"] ?? "external-agent") },
    };

    traceById.set(`${projectId}:${traceId}`, traceRecord);
  }

  store.traces = [...traceById.values()].sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
  );
  saveLiveTelemetry(store);

  return {
    acceptedTraces: traceIds.length,
    acceptedSpans: newSpans.length,
    traceIds,
  };
}
