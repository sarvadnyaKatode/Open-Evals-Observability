import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { insertScores, type Score } from "@rea-oea/shared";
import { getWebClickHouseClient } from "./db-clients";
import { loadLiveTelemetry } from "./otlp-ingest";
import type {
  AnalyticsSummary,
  ScoreRecord,
  SessionSummary,
  SpanRecord,
  SpanTreeNode,
  SpanType,
  TraceDetail,
  TraceListFilters,
  TraceRecord,
} from "./types";

interface FixturePayload {
  traces: TraceRecord[];
  spans: SpanRecord[];
  scores: ScoreRecord[];
}

let cachedFixture: FixturePayload | null = null;

function resolveFixturePath(): string {
  const candidates = [
    resolve(process.cwd(), "docs/fixtures/session-traces.seed.json"),
    resolve(process.cwd(), "../../docs/fixtures/session-traces.seed.json"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[1] ?? candidates[0]!;
}

export function loadSeedFixture(): FixturePayload {
  if (cachedFixture) return cachedFixture;
  const raw = readFileSync(resolveFixturePath(), "utf8");
  cachedFixture = JSON.parse(raw) as FixturePayload;
  return cachedFixture;
}

async function queryClickHouse<T>(sql: string): Promise<T[] | null> {
  const baseUrl = process.env.CLICKHOUSE_URL;
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("database", process.env.CLICKHOUSE_DB ?? "rea_oea");
    url.searchParams.set("query", `${sql} FORMAT JSONEachRow`);

    const headers: Record<string, string> = {};
    if (process.env.CLICKHOUSE_USER) {
      const creds = `${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD ?? ""}`;
      headers.authorization = `Basic ${Buffer.from(creds).toString("base64")}`;
    }

    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text) return [];
    return text.split("\n").map((line) => JSON.parse(line) as T);
  } catch {
    return null;
  }
}

export async function persistScoreToClickHouse(score: ScoreRecord): Promise<boolean> {
  const ch = getWebClickHouseClient();
  if (!ch) return false;
  try {
    const now = score.timestamp || new Date().toISOString();
    const row: Score = {
      project_id: score.project_id,
      id: score.id,
      timestamp: now,
      trace_id: score.trace_id,
      span_id: score.span_id ?? null,
      name: score.name,
      data_type: score.data_type,
      value: score.value,
      string_value: score.string_value ?? null,
      source: score.source,
      evaluator_id: score.evaluator_id ?? null,
      config_id: null,
      queue_id: null,
      author_user_id: null,
      comment: score.comment ?? null,
      metadata: score.metadata ?? {},
      created_at: now,
      updated_at: now,
      event_ts: now,
      is_deleted: 0,
    };
    await insertScores(ch, [row]);
    return true;
  } catch {
    return false;
  }
}

function escapeSqlLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function groupScoresByTrace(scores: ScoreRecord[]): Record<string, ScoreRecord[]> {
  const grouped: Record<string, ScoreRecord[]> = {};
  for (const sc of scores) {
    const arr = grouped[sc.trace_id] ?? [];
    arr.push(sc);
    grouped[sc.trace_id] = arr;
  }
  return grouped;
}

async function loadProjectDataset(
  projectId: string,
): Promise<{ traces: TraceRecord[]; spans: SpanRecord[]; scores: ScoreRecord[]; dataSource: "clickhouse" | "fixture" }> {
  const safePid = escapeSqlLiteral(projectId);
  const chTraces = await queryClickHouse<TraceRecord>(
    `SELECT * FROM traces FINAL WHERE project_id = '${safePid}' AND is_deleted = 0 ORDER BY timestamp DESC LIMIT 200`,
  );

  // Use live ClickHouse whenever reachable (even if the project has 0 traces yet).
  if (chTraces !== null) {
    const [chSpans, chScores] = await Promise.all([
      queryClickHouse<SpanRecord>(
        `SELECT * FROM spans FINAL WHERE project_id = '${safePid}' AND is_deleted = 0 ORDER BY start_time ASC LIMIT 2000`,
      ),
      queryClickHouse<ScoreRecord>(
        `SELECT * FROM scores FINAL WHERE project_id = '${safePid}' AND is_deleted = 0 ORDER BY timestamp DESC LIMIT 1000`,
      ),
    ]);
    return {
      traces: chTraces,
      spans: chSpans ?? [],
      scores: chScores ?? [],
      dataSource: "clickhouse",
    };
  }

  const fixture = loadSeedFixture();
  const matchedTraces = fixture.traces.filter((t) => t.project_id === projectId);
  const baseTraces = matchedTraces.length > 0 ? matchedTraces : fixture.traces;
  const baseTraceIds = new Set(baseTraces.map((t) => t.id));
  const baseSpans = fixture.spans.filter((s) => baseTraceIds.has(s.trace_id));
  const scores = fixture.scores.filter((sc) => baseTraceIds.has(sc.trace_id));

  // Merge locally ingested OTLP traces/spans for this project
  const live = loadLiveTelemetry();
  const liveTraces = live.traces.filter((t) => t.project_id === projectId);
  const liveSpans = live.spans.filter((s) => s.project_id === projectId);

  const tracesById = new Map<string, TraceRecord>(baseTraces.map((t) => [t.id, t]));
  for (const lt of liveTraces) {
    tracesById.set(lt.id, lt);
  }
  const spansById = new Map<string, SpanRecord>(baseSpans.map((s) => [s.id, s]));
  for (const ls of liveSpans) {
    spansById.set(ls.id, ls);
  }

  return {
    traces: [...tracesById.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    spans: [...spansById.values()],
    scores,
    dataSource: "fixture",
  };
}

export function buildSpanTree(
  trace: TraceRecord,
  spans: SpanRecord[],
  scores: ScoreRecord[],
): SpanTreeNode[] {
  const traceStartMs = Date.parse(trace.timestamp);
  const traceDurationMs = Math.max(1, trace.latency_ms);

  const scoresBySpan = new Map<string, ScoreRecord[]>();
  for (const score of scores) {
    if (!score.span_id) continue;
    const list = scoresBySpan.get(score.span_id) ?? [];
    list.push(score);
    scoresBySpan.set(score.span_id, list);
  }

  const byId = new Map<string, SpanTreeNode>();
  const sorted = [...spans].sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));

  for (const span of sorted) {
    const spanStartMs = Date.parse(span.start_time);
    const rawOffset = ((spanStartMs - traceStartMs) / traceDurationMs) * 100;
    const offsetPct = Math.max(0, Math.min(98, Number(rawOffset.toFixed(2))));
    const rawWidth = (Math.max(1, span.latency_ms) / traceDurationMs) * 100;
    const widthPct = Math.max(1.5, Math.min(100 - offsetPct, Number(rawWidth.toFixed(2))));

    byId.set(span.id, {
      span,
      depth: 0,
      offsetPct,
      widthPct,
      scores: scoresBySpan.get(span.id) ?? [],
      children: [],
    });
  }

  const roots: SpanTreeNode[] = [];
  for (const node of byId.values()) {
    const parentId = node.span.parent_span_id;
    if (parentId && byId.has(parentId)) {
      byId.get(parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const assignDepth = (nodes: SpanTreeNode[], depth: number) => {
    for (const node of nodes) {
      node.depth = depth;
      assignDepth(node.children, depth + 1);
    }
  };
  assignDepth(roots, 0);

  return roots;
}

export async function listTraces(
  projectId: string,
  filters: TraceListFilters = {},
): Promise<{
  traces: TraceRecord[];
  spans: SpanRecord[];
  scores: ScoreRecord[];
  scoresByTrace: Record<string, ScoreRecord[]>;
  dataSource: "clickhouse" | "fixture";
}> {
  const dataset = await loadProjectDataset(projectId);
  const q = filters.search?.trim().toLowerCase();

  const filtered = dataset.traces.filter((t) => {
    if (filters.status && filters.status !== "ALL" && t.status !== filters.status) return false;
    if (filters.tag && !t.tags.includes(filters.tag)) return false;
    if (filters.sessionId && t.session_id !== filters.sessionId) return false;
    if (q) {
      const hay = [t.name, t.id, t.user_id ?? "", t.session_id ?? "", t.input ?? "", t.output ?? ""]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return {
    traces: filtered,
    spans: dataset.spans,
    scores: dataset.scores,
    scoresByTrace: groupScoresByTrace(dataset.scores),
    dataSource: dataset.dataSource,
  };
}

export async function getTraceDetail(
  projectId: string,
  traceId: string,
): Promise<TraceDetail | null> {
  const dataset = await loadProjectDataset(projectId);
  const trace = dataset.traces.find((t) => t.id === traceId);
  if (!trace) return null;

  const spans = dataset.spans.filter((s) => s.trace_id === trace.id);
  const scores = dataset.scores.filter((sc) => sc.trace_id === trace.id);
  const tree = buildSpanTree(trace, spans, scores);

  return { trace, spans, scores, tree, dataSource: dataset.dataSource };
}

export async function listSpans(
  projectId: string,
  spanType?: SpanType | "ALL",
): Promise<{ spans: SpanRecord[]; dataSource: "clickhouse" | "fixture" }> {
  const dataset = await loadProjectDataset(projectId);
  const spans =
    spanType && spanType !== "ALL"
      ? dataset.spans.filter((s) => s.span_type === spanType)
      : dataset.spans;
  return { spans, dataSource: dataset.dataSource };
}

export async function getSpanById(
  projectId: string,
  spanId: string,
): Promise<SpanRecord | null> {
  const dataset = await loadProjectDataset(projectId);
  return dataset.spans.find((s) => s.id === spanId) ?? null;
}

export async function listSessions(
  projectId: string,
): Promise<{ sessions: SessionSummary[]; dataSource: "clickhouse" | "fixture" }> {
  const dataset = await loadProjectDataset(projectId);
  const grouped = new Map<string, TraceRecord[]>();

  for (const trace of dataset.traces) {
    if (!trace.session_id) continue;
    const list = grouped.get(trace.session_id) ?? [];
    list.push(trace);
    grouped.set(trace.session_id, list);
  }

  const sessions: SessionSummary[] = [];
  for (const [sessionId, traces] of grouped.entries()) {
    const sorted = [...traces].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const totalTokens = sorted.reduce((acc, t) => acc + t.total_tokens, 0);
    const totalCostUsd = sorted.reduce((acc, t) => acc + Number(t.total_cost_usd), 0);
    const totalLatencyMs = sorted.reduce((acc, t) => acc + t.latency_ms, 0);
    const errorCount = sorted.filter((t) => t.status === "ERROR").length;
    sessions.push({
      session_id: sessionId,
      project_id: projectId,
      user_id: sorted[0]?.user_id ?? null,
      trace_count: sorted.length,
      first_timestamp: sorted[0]?.timestamp ?? "",
      last_timestamp: sorted[sorted.length - 1]?.timestamp ?? "",
      total_latency_ms: totalLatencyMs,
      total_tokens: totalTokens,
      total_cost_usd: Number(totalCostUsd.toFixed(6)),
      error_count: errorCount,
      traces: sorted,
    });
  }

  return { sessions, dataSource: dataset.dataSource };
}

export async function getSessionDetail(
  projectId: string,
  sessionId: string,
): Promise<{
  session: SessionSummary;
  spansByTrace: Record<string, SpanRecord[]>;
  scoresByTrace: Record<string, ScoreRecord[]>;
  dataSource: "clickhouse" | "fixture";
} | null> {
  const { sessions, dataSource } = await listSessions(projectId);
  const session = sessions.find((s) => s.session_id === sessionId);
  if (!session) return null;

  const dataset = await loadProjectDataset(projectId);
  const spansByTrace: Record<string, SpanRecord[]> = {};
  const scoresByTrace: Record<string, ScoreRecord[]> = {};
  for (const trace of session.traces) {
    spansByTrace[trace.id] = dataset.spans
      .filter((s) => s.trace_id === trace.id)
      .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
    scoresByTrace[trace.id] = dataset.scores.filter((sc) => sc.trace_id === trace.id);
  }

  return { session, spansByTrace, scoresByTrace, dataSource };
}

export async function getAnalytics(projectId: string): Promise<AnalyticsSummary> {
  const dataset = await loadProjectDataset(projectId);
  const latencies = dataset.traces.map((t) => t.latency_ms).sort((a, b) => a - b);
  const p95Idx = Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95));
  const p95LatencyMs = latencies.length > 0 ? (latencies[p95Idx] ?? 0) : 0;
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length)
      : 0;

  const totalCostUsd = dataset.traces.reduce((s, t) => s + Number(t.total_cost_usd), 0);
  const totalTokens = dataset.traces.reduce((s, t) => s + t.total_tokens, 0);
  const errorCount = dataset.traces.filter((t) => t.status === "ERROR").length;

  const modelMap = new Map<
    string,
    { span_count: number; total_tokens: number; cost_usd: number; latency_sum: number }
  >();
  const spanTypeMap = new Map<
    SpanType,
    { span_count: number; error_count: number; latency_sum: number }
  >();

  for (const span of dataset.spans) {
    const stEntry = spanTypeMap.get(span.span_type) ?? {
      span_count: 0,
      error_count: 0,
      latency_sum: 0,
    };
    stEntry.span_count += 1;
    if (span.status === "ERROR") stEntry.error_count += 1;
    stEntry.latency_sum += span.latency_ms;
    spanTypeMap.set(span.span_type, stEntry);

    if (!span.model_name) continue;
    const entry = modelMap.get(span.model_name) ?? {
      span_count: 0,
      total_tokens: 0,
      cost_usd: 0,
      latency_sum: 0,
    };
    entry.span_count += 1;
    entry.total_tokens += span.total_tokens;
    entry.cost_usd += Number(span.total_cost_usd);
    entry.latency_sum += span.latency_ms;
    modelMap.set(span.model_name, entry);
  }

  const byModel = [...modelMap.entries()].map(([model_name, m]) => ({
    model_name,
    span_count: m.span_count,
    total_tokens: m.total_tokens,
    total_cost_usd: Number(m.cost_usd.toFixed(6)),
    avg_latency_ms: Math.round(m.latency_sum / Math.max(1, m.span_count)),
  }));

  const bySpanType = [...spanTypeMap.entries()].map(([span_type, st]) => ({
    span_type,
    span_count: st.span_count,
    error_count: st.error_count,
    avg_latency_ms: Math.round(st.latency_sum / Math.max(1, st.span_count)),
  }));

  const scoreAgg = new Map<
    string,
    { count: number; sum: number; source: ScoreRecord["source"] }
  >();
  for (const sc of dataset.scores) {
    const cur = scoreAgg.get(sc.name) ?? { count: 0, sum: 0, source: sc.source };
    cur.count += 1;
    cur.sum += sc.value;
    scoreAgg.set(sc.name, cur);
  }
  const scoreSummary = [...scoreAgg.entries()].map(([name, agg]) => ({
    name,
    count: agg.count,
    avg_value: Number((agg.sum / Math.max(1, agg.count)).toFixed(4)),
    source: agg.source,
  }));

  return {
    project_id: projectId,
    dataSource: dataset.dataSource,
    totalTraces: dataset.traces.length,
    totalSpans: dataset.spans.length,
    errorCount,
    errorRatePct:
      dataset.traces.length > 0
        ? Number(((errorCount / dataset.traces.length) * 100).toFixed(1))
        : 0,
    avgLatencyMs,
    p95LatencyMs,
    totalTokens,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    byModel,
    bySpanType,
    scoreSummary,
  };
}
