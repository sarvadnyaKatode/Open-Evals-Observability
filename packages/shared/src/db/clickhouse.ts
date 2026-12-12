import { createClient, type ClickHouseClient } from "@clickhouse/client";
import { loadStorageEnv } from "./env.js";
import { projectIdSchema } from "../schemas/common.js";
import type { Score, Span, Trace } from "../schemas/telemetry.js";
import type { ExperimentRunItem } from "../schemas/evals.js";

export type { ClickHouseClient };

export interface ClickHouseConfig {
  url?: string;
  database?: string;
  username?: string;
  password?: string;
}

export function createClickHouseClient(config: ClickHouseConfig = {}): ClickHouseClient {
  const env = loadStorageEnv();
  return createClient({
    url: config.url ?? env.CLICKHOUSE_URL,
    database: config.database ?? env.CLICKHOUSE_DB,
    username: config.username ?? env.CLICKHOUSE_USER,
    password: config.password ?? env.CLICKHOUSE_PASSWORD,
  });
}

export interface ParameterizedClickHouseQuery {
  query: string;
  query_params: Record<string, string | number | string[]>;
}

export interface TraceQueryFilters {
  projectId: string;
  traceId?: string;
  sessionId?: string;
  userId?: string;
  environment?: string;
  status?: "OK" | "ERROR" | "UNSET";
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface SpanQueryFilters {
  projectId: string;
  traceId?: string;
  spanId?: string;
  spanType?: Span["span_type"];
  modelName?: string;
  limit?: number;
  offset?: number;
}

export interface ScoreQueryFilters {
  projectId: string;
  traceId?: string;
  spanId?: string;
  name?: string;
  source?: Score["source"];
  limit?: number;
  offset?: number;
}

export interface ExperimentRunItemQueryFilters {
  projectId: string;
  datasetId?: string;
  experimentId?: string;
  limit?: number;
  offset?: number;
}

function assertProjectId(projectId: string): string {
  return projectIdSchema.parse(projectId);
}

function clampLimit(limit: number | undefined, fallback = 50): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.max(1, Math.min(1000, Math.floor(limit)));
}

function clampOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset)) return 0;
  return Math.max(0, Math.floor(offset));
}

/**
 * Builds a tenant-isolated ClickHouse query on `traces FINAL` with `is_deleted = 0`.
 */
export function buildSelectTracesQuery(filters: TraceQueryFilters): ParameterizedClickHouseQuery {
  const projectId = assertProjectId(filters.projectId);
  const conditions: string[] = ["project_id = {projectId:String}", "is_deleted = 0"];
  const params: Record<string, string | number | string[]> = {
    projectId,
    limit: clampLimit(filters.limit, 50),
    offset: clampOffset(filters.offset),
  };

  if (filters.traceId) {
    conditions.push("id = {traceId:String}");
    params["traceId"] = filters.traceId;
  }
  if (filters.sessionId) {
    conditions.push("session_id = {sessionId:String}");
    params["sessionId"] = filters.sessionId;
  }
  if (filters.userId) {
    conditions.push("user_id = {userId:String}");
    params["userId"] = filters.userId;
  }
  if (filters.environment) {
    conditions.push("environment = {environment:String}");
    params["environment"] = filters.environment;
  }
  if (filters.status) {
    conditions.push("status = {status:String}");
    params["status"] = filters.status;
  }
  if (filters.from) {
    conditions.push("timestamp >= parseDateTime64BestEffort({from:String}, 3, 'UTC')");
    params["from"] = filters.from;
  }
  if (filters.to) {
    conditions.push("timestamp <= parseDateTime64BestEffort({to:String}, 3, 'UTC')");
    params["to"] = filters.to;
  }

  return {
    query: `SELECT * FROM traces FINAL WHERE ${conditions.join(" AND ")} ORDER BY timestamp DESC LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    query_params: params,
  };
}

/**
 * Builds a tenant-isolated ClickHouse query on `spans FINAL` with `is_deleted = 0`.
 */
export function buildSelectSpansQuery(filters: SpanQueryFilters): ParameterizedClickHouseQuery {
  const projectId = assertProjectId(filters.projectId);
  const conditions: string[] = ["project_id = {projectId:String}", "is_deleted = 0"];
  const params: Record<string, string | number | string[]> = {
    projectId,
    limit: clampLimit(filters.limit, 500),
    offset: clampOffset(filters.offset),
  };

  if (filters.traceId) {
    conditions.push("trace_id = {traceId:String}");
    params["traceId"] = filters.traceId;
  }
  if (filters.spanId) {
    conditions.push("id = {spanId:String}");
    params["spanId"] = filters.spanId;
  }
  if (filters.spanType) {
    conditions.push("span_type = {spanType:String}");
    params["spanType"] = filters.spanType;
  }
  if (filters.modelName) {
    conditions.push("model_name = {modelName:String}");
    params["modelName"] = filters.modelName;
  }

  return {
    query: `SELECT * FROM spans FINAL WHERE ${conditions.join(" AND ")} ORDER BY start_time ASC LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    query_params: params,
  };
}

/**
 * Builds a tenant-isolated ClickHouse query on `scores FINAL` with `is_deleted = 0`.
 */
export function buildSelectScoresQuery(filters: ScoreQueryFilters): ParameterizedClickHouseQuery {
  const projectId = assertProjectId(filters.projectId);
  const conditions: string[] = ["project_id = {projectId:String}", "is_deleted = 0"];
  const params: Record<string, string | number | string[]> = {
    projectId,
    limit: clampLimit(filters.limit, 200),
    offset: clampOffset(filters.offset),
  };

  if (filters.traceId) {
    conditions.push("trace_id = {traceId:String}");
    params["traceId"] = filters.traceId;
  }
  if (filters.spanId) {
    conditions.push("span_id = {spanId:String}");
    params["spanId"] = filters.spanId;
  }
  if (filters.name) {
    conditions.push("name = {name:String}");
    params["name"] = filters.name;
  }
  if (filters.source) {
    conditions.push("source = {source:String}");
    params["source"] = filters.source;
  }

  return {
    query: `SELECT * FROM scores FINAL WHERE ${conditions.join(" AND ")} ORDER BY timestamp DESC LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    query_params: params,
  };
}

/**
 * Builds a tenant-isolated ClickHouse query on `experiment_run_items FINAL` with `is_deleted = 0`.
 */
export function buildSelectExperimentRunItemsQuery(
  filters: ExperimentRunItemQueryFilters,
): ParameterizedClickHouseQuery {
  const projectId = assertProjectId(filters.projectId);
  const conditions: string[] = ["project_id = {projectId:String}", "is_deleted = 0"];
  const params: Record<string, string | number | string[]> = {
    projectId,
    limit: clampLimit(filters.limit, 500),
    offset: clampOffset(filters.offset),
  };

  if (filters.datasetId) {
    conditions.push("dataset_id = {datasetId:String}");
    params["datasetId"] = filters.datasetId;
  }
  if (filters.experimentId) {
    conditions.push("experiment_id = {experimentId:String}");
    params["experimentId"] = filters.experimentId;
  }

  return {
    query: `SELECT * FROM experiment_run_items FINAL WHERE ${conditions.join(" AND ")} ORDER BY created_at ASC LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    query_params: params,
  };
}

export async function queryTraces(
  client: ClickHouseClient,
  filters: TraceQueryFilters,
): Promise<Trace[]> {
  const spec = buildSelectTracesQuery(filters);
  const resultSet = await client.query({
    query: spec.query,
    query_params: spec.query_params,
    format: "JSONEachRow",
  });
  return resultSet.json<Trace>();
}

export async function querySpans(
  client: ClickHouseClient,
  filters: SpanQueryFilters,
): Promise<Span[]> {
  const spec = buildSelectSpansQuery(filters);
  const resultSet = await client.query({
    query: spec.query,
    query_params: spec.query_params,
    format: "JSONEachRow",
  });
  return resultSet.json<Span>();
}

export async function queryScores(
  client: ClickHouseClient,
  filters: ScoreQueryFilters,
): Promise<Score[]> {
  const spec = buildSelectScoresQuery(filters);
  const resultSet = await client.query({
    query: spec.query,
    query_params: spec.query_params,
    format: "JSONEachRow",
  });
  return resultSet.json<Score>();
}

export async function queryExperimentRunItems(
  client: ClickHouseClient,
  filters: ExperimentRunItemQueryFilters,
): Promise<ExperimentRunItem[]> {
  const spec = buildSelectExperimentRunItemsQuery(filters);
  const resultSet = await client.query({
    query: spec.query,
    query_params: spec.query_params,
    format: "JSONEachRow",
  });
  return resultSet.json<ExperimentRunItem>();
}

export async function insertTraces(
  client: ClickHouseClient,
  traces: readonly Trace[],
): Promise<void> {
  if (traces.length === 0) return;
  await client.insert({
    table: "traces",
    values: [...traces],
    format: "JSONEachRow",
    clickhouse_settings: {
      date_time_input_format: "best_effort",
    },
  });
}

export async function insertSpans(
  client: ClickHouseClient,
  spans: readonly Span[],
): Promise<void> {
  if (spans.length === 0) return;
  await client.insert({
    table: "spans",
    values: [...spans],
    format: "JSONEachRow",
    clickhouse_settings: {
      date_time_input_format: "best_effort",
    },
  });
}

export async function insertScores(
  client: ClickHouseClient,
  scores: readonly Score[],
): Promise<void> {
  if (scores.length === 0) return;
  await client.insert({
    table: "scores",
    values: [...scores],
    format: "JSONEachRow",
    clickhouse_settings: {
      date_time_input_format: "best_effort",
    },
  });
}

export async function insertExperimentRunItems(
  client: ClickHouseClient,
  items: readonly ExperimentRunItem[],
): Promise<void> {
  if (items.length === 0) return;
  await client.insert({
    table: "experiment_run_items",
    values: [...items],
    format: "JSONEachRow",
    clickhouse_settings: {
      date_time_input_format: "best_effort",
    },
  });
}
