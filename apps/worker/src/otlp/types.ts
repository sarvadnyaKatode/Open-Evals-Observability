import { z } from "zod";

export const otlpAnyValueSchema: z.ZodType<OtlpAnyValue> = z.lazy(() =>
  z.object({
    stringValue: z.string().optional(),
    boolValue: z.boolean().optional(),
    intValue: z.union([z.string(), z.number()]).optional(),
    doubleValue: z.number().optional(),
    bytesValue: z.string().optional(),
    arrayValue: z
      .object({
        values: z.array(otlpAnyValueSchema).optional(),
      })
      .optional(),
    kvlistValue: z
      .object({
        values: z.array(otlpKeyValueSchema).optional(),
      })
      .optional(),
  }),
);

export interface OtlpAnyValue {
  stringValue?: string;
  boolValue?: boolean;
  intValue?: string | number;
  doubleValue?: number;
  bytesValue?: string;
  arrayValue?: { values?: OtlpAnyValue[] };
  kvlistValue?: { values?: OtlpKeyValue[] };
}

export interface OtlpKeyValue {
  key: string;
  value: OtlpAnyValue;
}

export const otlpKeyValueSchema: z.ZodType<OtlpKeyValue> = z.object({
  key: z.string(),
  value: otlpAnyValueSchema,
});

export const otlpSpanEventSchema = z.object({
  timeUnixNano: z.union([z.string(), z.number()]).optional(),
  name: z.string(),
  attributes: z.array(otlpKeyValueSchema).optional(),
});

export const otlpSpanSchema = z.object({
  traceId: z.string().min(1),
  spanId: z.string().min(1),
  parentSpanId: z.string().optional(),
  name: z.string(),
  kind: z.number().int().optional(),
  startTimeUnixNano: z.union([z.string(), z.number()]),
  endTimeUnixNano: z.union([z.string(), z.number()]).optional(),
  attributes: z.array(otlpKeyValueSchema).optional(),
  events: z.array(otlpSpanEventSchema).optional(),
  status: z
    .object({
      code: z.number().int().optional(),
      message: z.string().optional(),
    })
    .optional(),
});

export const otlpExportTraceRequestSchema = z.object({
  resourceSpans: z
    .array(
      z.object({
        resource: z
          .object({
            attributes: z.array(otlpKeyValueSchema).optional(),
          })
          .optional(),
        scopeSpans: z
          .array(
            z.object({
              scope: z
                .object({
                  name: z.string().optional(),
                  version: z.string().optional(),
                })
                .optional(),
              spans: z.array(otlpSpanSchema).optional(),
            }),
          )
          .optional(),
      }),
    )
    .default([]),
});

export type OtlpSpan = z.infer<typeof otlpSpanSchema>;
export type OtlpSpanEvent = z.infer<typeof otlpSpanEventSchema>;
export type OtlpExportTraceRequest = z.infer<typeof otlpExportTraceRequestSchema>;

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

export const spanStatusSchema = z.enum(["OK", "ERROR", "UNSET"]);
export type SpanStatus = z.infer<typeof spanStatusSchema>;

export const spanLevelSchema = z.enum(["DEBUG", "DEFAULT", "WARNING", "ERROR"]);
export type SpanLevel = z.infer<typeof spanLevelSchema>;

export interface ModelPricingRate {
  model_name: string;
  match_pattern: string;
  provider?: string | null;
  input_cost_per_token: number;
  output_cost_per_token: number;
  cache_read_cost_per_token?: number;
  cache_write_cost_per_token?: number;
  priority?: number;
}

export interface NormalizedTrace {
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
  is_deleted: 0 | 1;
  event_ts: string;
}

export interface NormalizedSpan {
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
  level: SpanLevel;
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
  tags: string[];
  retrieval_documents: string | null;
  prompt_name: string | null;
  prompt_version: number | null;
  raw_blob_key: string | null;
  event_ts: string;
  is_deleted: 0 | 1;
}

export interface NormalizedBatch {
  traces: NormalizedTrace[];
  spans: NormalizedSpan[];
}

export const ingestionJobPayloadSchema = z.object({
  batchId: z.string().min(1),
  projectId: z.string().min(1),
  rawBlobKey: z.string().min(1),
  contentType: z.enum(["application/json", "application/x-protobuf"]),
  receivedAt: z.string().datetime(),
  highThroughput: z.boolean().default(false),
});

export type IngestionJobPayload = z.infer<typeof ingestionJobPayloadSchema>;
