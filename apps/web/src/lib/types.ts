export type SpanType =
  | "LLM"
  | "TOOL"
  | "CHAIN"
  | "RETRIEVER"
  | "AGENT"
  | "GUARDRAIL"
  | "UNKNOWN";

export type SpanStatus = "OK" | "ERROR" | "UNSET";
export type ScoreSource = "API" | "EVAL" | "ANNOTATION";
export type ScoreDataType = "NUMERIC" | "CATEGORICAL" | "BOOLEAN";

export interface TraceRecord {
  project_id: string;
  id: string;
  timestamp: string;
  end_time: string | null;
  latency_ms: number;
  name: string;
  session_id: string | null;
  user_id: string | null;
  environment: string;
  release: string | null;
  version: string | null;
  status: SpanStatus;
  status_message: string | null;
  tags: string[];
  metadata: Record<string, string>;
  input: string | null;
  output: string | null;
  total_tokens: number;
  total_cost_usd: string;
}

export interface SpanRecord {
  project_id: string;
  id: string;
  trace_id: string;
  parent_span_id: string | null;
  name: string;
  span_type: SpanType;
  start_time: string;
  end_time: string | null;
  completion_start_time: string | null;
  latency_ms: number;
  status: SpanStatus;
  status_message: string | null;
  model_name: string | null;
  model_provider: string | null;
  model_parameters: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  usage_details: Record<string, number>;
  cost_details: Record<string, string>;
  total_cost_usd: string;
  input: string | null;
  output: string | null;
  attributes: string;
  events: string;
  prompt_name: string | null;
  prompt_version: number | null;
}

export interface ScoreRecord {
  project_id: string;
  id: string;
  timestamp: string;
  trace_id: string;
  span_id: string | null;
  name: string;
  data_type: ScoreDataType;
  value: number;
  string_value: string | null;
  source: ScoreSource;
  evaluator_id: string | null;
  comment: string | null;
  metadata: Record<string, string>;
}

export interface SpanTreeNode {
  span: SpanRecord;
  depth: number;
  offsetPct: number;
  widthPct: number;
  scores: ScoreRecord[];
  children: SpanTreeNode[];
}

export interface TraceDetail {
  trace: TraceRecord;
  spans: SpanRecord[];
  tree: SpanTreeNode[];
  scores: ScoreRecord[];
  dataSource: "clickhouse" | "fixture";
}

export interface SessionSummary {
  session_id: string;
  project_id: string;
  user_id: string | null;
  trace_count: number;
  first_timestamp: string;
  last_timestamp: string;
  total_latency_ms: number;
  total_tokens: number;
  total_cost_usd: number;
  error_count: number;
  traces: TraceRecord[];
}

export interface AnalyticsSummary {
  project_id: string;
  dataSource: "clickhouse" | "fixture";
  totalTraces: number;
  totalSpans: number;
  errorCount: number;
  errorRatePct: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  totalTokens: number;
  totalCostUsd: number;
  byModel: Array<{
    model_name: string;
    span_count: number;
    total_tokens: number;
    total_cost_usd: number;
    avg_latency_ms: number;
  }>;
  bySpanType: Array<{
    span_type: SpanType;
    span_count: number;
    error_count: number;
    avg_latency_ms: number;
  }>;
  scoreSummary: Array<{
    name: string;
    count: number;
    avg_value: number;
    source: ScoreSource;
  }>;
}

export interface TraceListFilters {
  search?: string;
  status?: SpanStatus | "ALL";
  tag?: string;
  sessionId?: string;
}
