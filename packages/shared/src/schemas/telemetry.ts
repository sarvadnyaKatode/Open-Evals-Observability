import { z } from "zod";
import {
  decimalStringSchema,
  isoDateTimeSchema,
  projectIdSchema,
  spanIdSchema,
  timestampInputSchema,
  traceIdSchema,
} from "./common.js";

export const spanTypeSchema = z.enum([
  "LLM",
  "TOOL",
  "CHAIN",
  "RETRIEVER",
  "AGENT",
  "GUARDRAIL",
  "UNKNOWN",
]);
export type SpanType = z.infer<typeof spanTypeSchema>;

export const telemetryStatusSchema = z.enum(["OK", "ERROR", "UNSET"]);
export type TelemetryStatus = z.infer<typeof telemetryStatusSchema>;

export const observationLevelSchema = z.enum(["DEBUG", "DEFAULT", "WARNING", "ERROR"]);
export type ObservationLevel = z.infer<typeof observationLevelSchema>;

export const traceSchema = z.object({
  project_id: projectIdSchema,
  id: traceIdSchema,
  timestamp: isoDateTimeSchema,
  end_time: isoDateTimeSchema.nullable().optional(),
  latency_ms: z.number().nonnegative().default(0),
  name: z.string().default(""),
  session_id: z.string().nullable().optional(),
  user_id: z.string().nullable().optional(),
  environment: z.string().min(1).default("default"),
  release: z.string().nullable().optional(),
  version: z.string().nullable().optional(),
  status: telemetryStatusSchema.default("OK"),
  status_message: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  metadata: z.record(z.string(), z.string()).default({}),
  input: z.string().nullable().optional(),
  output: z.string().nullable().optional(),
  total_tokens: z.number().int().nonnegative().default(0),
  total_cost_usd: decimalStringSchema.default("0.000000000000"),
  is_public: z.union([z.literal(0), z.literal(1)]).default(0),
  bookmarked: z.union([z.literal(0), z.literal(1)]).default(0),
  created_at: isoDateTimeSchema.optional(),
  updated_at: isoDateTimeSchema.optional(),
  event_ts: isoDateTimeSchema.optional(),
  is_deleted: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type Trace = z.infer<typeof traceSchema>;

export const spanSchema = z.object({
  project_id: projectIdSchema,
  id: spanIdSchema,
  trace_id: traceIdSchema,
  parent_span_id: spanIdSchema.nullable().optional(),
  name: z.string().min(1),
  span_type: spanTypeSchema,
  start_time: isoDateTimeSchema,
  end_time: isoDateTimeSchema.nullable().optional(),
  completion_start_time: isoDateTimeSchema.nullable().optional(),
  latency_ms: z.number().nonnegative().default(0),
  status: telemetryStatusSchema.default("OK"),
  status_message: z.string().nullable().optional(),
  model_name: z.string().nullable().optional(),
  model_provider: z.string().nullable().optional(),
  model_parameters: z.string().nullable().optional(),
  prompt_tokens: z.number().int().nonnegative().default(0),
  completion_tokens: z.number().int().nonnegative().default(0),
  total_tokens: z.number().int().nonnegative().default(0),
  usage_details: z.record(z.string(), z.number().int().nonnegative()).default({}),
  cost_details: z.record(z.string(), decimalStringSchema).default({}),
  total_cost_usd: decimalStringSchema.default("0.000000000000"),
  input: z.string().nullable().optional(),
  output: z.string().nullable().optional(),
  attributes: z.string().default("{}"),
  events: z.string().default("[]"),
  prompt_name: z.string().nullable().optional(),
  prompt_version: z.number().int().positive().nullable().optional(),
  level: observationLevelSchema.default("DEFAULT"),
  tags: z.array(z.string()).default([]),
  retrieval_documents: z.string().nullable().optional(),
  raw_blob_key: z.string().nullable().optional(),
  created_at: isoDateTimeSchema.optional(),
  updated_at: isoDateTimeSchema.optional(),
  event_ts: isoDateTimeSchema.optional(),
  is_deleted: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type Span = z.infer<typeof spanSchema>;

export const scoreDataTypeSchema = z.enum(["NUMERIC", "CATEGORICAL", "BOOLEAN"]);
export type ScoreDataType = z.infer<typeof scoreDataTypeSchema>;

export const scoreSourceSchema = z.enum(["API", "EVAL", "ANNOTATION"]);
export type ScoreSource = z.infer<typeof scoreSourceSchema>;

export const scoreSchema = z.object({
  project_id: projectIdSchema,
  id: z.string().min(1),
  timestamp: isoDateTimeSchema,
  trace_id: traceIdSchema,
  span_id: spanIdSchema.nullable().optional(),
  name: z.string().min(1),
  data_type: scoreDataTypeSchema,
  value: z.number().finite().default(0),
  string_value: z.string().nullable().optional(),
  source: scoreSourceSchema,
  evaluator_id: z.string().nullable().optional(),
  config_id: z.string().nullable().optional(),
  queue_id: z.string().nullable().optional(),
  author_user_id: z.string().nullable().optional(),
  comment: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.string()).default({}),
  created_at: isoDateTimeSchema.optional(),
  updated_at: isoDateTimeSchema.optional(),
  event_ts: isoDateTimeSchema.optional(),
  is_deleted: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type Score = z.infer<typeof scoreSchema>;

export const mediaObjectSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  sha256_hash: z.string().regex(/^[0-9a-f]{64}$/),
  bucket_name: z.string().min(1),
  object_key: z.string().min(1),
  content_type: z.string().min(1),
  content_length: z.number().int().nonnegative(),
  created_at: timestampInputSchema.optional(),
});
export type MediaObject = z.infer<typeof mediaObjectSchema>;

export const ingestionErrorSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  batch_id: z.string().min(1),
  raw_blob_key: z.string().nullable().optional(),
  error_code: z.string().min(1),
  error_message: z.string().min(1),
  retry_count: z.number().int().nonnegative().default(0),
  created_at: timestampInputSchema.optional(),
});
export type IngestionError = z.infer<typeof ingestionErrorSchema>;
