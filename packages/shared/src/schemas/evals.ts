import { z } from "zod";
import {
  decimalStringSchema,
  isoDateTimeSchema,
  jsonObjectSchema,
  jsonValueSchema,
  projectIdSchema,
  spanIdSchema,
  timestampInputSchema,
  traceIdSchema,
} from "./common.js";
import { scoreDataTypeSchema } from "./telemetry.js";

// -----------------------------------------------------------------------------
// Prompts & Prompt Events
// -----------------------------------------------------------------------------

export const promptTypeSchema = z.enum(["text", "chat"]);
export type PromptType = z.infer<typeof promptTypeSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.union([z.string(), z.array(jsonObjectSchema)]),
  name: z.string().optional(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const promptSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1),
    project_id: projectIdSchema,
    name: z.string().min(1),
    version: z.number().int().min(1),
    type: z.literal("text"),
    template: z.string(),
    config: jsonObjectSchema.default({}),
    labels: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    commit_message: z.string().nullable().optional(),
    created_by: z.string().nullable().optional(),
    created_at: timestampInputSchema.optional(),
    updated_at: timestampInputSchema.optional(),
  }),
  z.object({
    id: z.string().min(1),
    project_id: projectIdSchema,
    name: z.string().min(1),
    version: z.number().int().min(1),
    type: z.literal("chat"),
    template: z.array(chatMessageSchema),
    config: jsonObjectSchema.default({}),
    labels: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    commit_message: z.string().nullable().optional(),
    created_by: z.string().nullable().optional(),
    created_at: timestampInputSchema.optional(),
    updated_at: timestampInputSchema.optional(),
  }),
]);
export type Prompt = z.infer<typeof promptSchema>;

export const promptEventActionSchema = z.enum(["CREATED", "LABEL_UPDATED", "DELETED"]);
export type PromptEventAction = z.infer<typeof promptEventActionSchema>;

export const promptEventSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  prompt_id: z.string().min(1),
  prompt_name: z.string().min(1),
  version: z.number().int().min(1),
  action: promptEventActionSchema,
  labels_before: z.array(z.string()).default([]),
  labels_after: z.array(z.string()).default([]),
  user_id: z.string().nullable().optional(),
  created_at: timestampInputSchema.optional(),
});
export type PromptEvent = z.infer<typeof promptEventSchema>;

// -----------------------------------------------------------------------------
// Datasets & Experiments
// -----------------------------------------------------------------------------

export const datasetSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  metadata: jsonObjectSchema.default({}),
  input_schema: jsonObjectSchema.nullable().optional(),
  expected_output_schema: jsonObjectSchema.nullable().optional(),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type Dataset = z.infer<typeof datasetSchema>;

export const datasetItemStatusSchema = z.enum(["ACTIVE", "ARCHIVED"]);
export type DatasetItemStatus = z.infer<typeof datasetItemStatusSchema>;

export const datasetItemSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  dataset_id: z.string().min(1),
  status: datasetItemStatusSchema.default("ACTIVE"),
  input: jsonValueSchema,
  expected_output: jsonValueSchema.nullable().optional(),
  metadata: jsonObjectSchema.default({}),
  source_trace_id: traceIdSchema.nullable().optional(),
  source_span_id: spanIdSchema.nullable().optional(),
  valid_from: timestampInputSchema.optional(),
  valid_to: timestampInputSchema.nullable().optional(),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type DatasetItem = z.infer<typeof datasetItemSchema>;

export const experimentStatusSchema = z.enum(["PENDING", "RUNNING", "COMPLETED", "FAILED"]);
export type ExperimentStatus = z.infer<typeof experimentStatusSchema>;

export const experimentSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  dataset_id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  repetitions: z.number().int().min(1).default(1),
  status: experimentStatusSchema.default("PENDING"),
  metadata: jsonObjectSchema.default({}),
  started_at: timestampInputSchema.nullable().optional(),
  completed_at: timestampInputSchema.nullable().optional(),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type Experiment = z.infer<typeof experimentSchema>;

export const experimentRunItemStatusSchema = z.enum(["COMPLETED", "ERROR"]);
export type ExperimentRunItemStatus = z.infer<typeof experimentRunItemStatusSchema>;

export const experimentRunItemSchema = z.object({
  project_id: projectIdSchema,
  id: z.string().min(1),
  dataset_id: z.string().min(1),
  experiment_id: z.string().min(1),
  dataset_item_id: z.string().min(1),
  repetition_number: z.number().int().min(1).default(1),
  trace_id: traceIdSchema,
  span_id: spanIdSchema.nullable().optional(),
  status: experimentRunItemStatusSchema.default("COMPLETED"),
  error_message: z.string().nullable().optional(),
  latency_ms: z.number().nonnegative().default(0),
  total_cost_usd: decimalStringSchema.default("0.000000000000"),
  created_at: isoDateTimeSchema.optional(),
  event_ts: isoDateTimeSchema.optional(),
  is_deleted: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type ExperimentRunItem = z.infer<typeof experimentRunItemSchema>;

// -----------------------------------------------------------------------------
// Evaluators, Rules & Executions
// -----------------------------------------------------------------------------

export const evaluatorKindSchema = z.enum(["LLM_JUDGE", "CODE", "REGEX", "JSON_SCHEMA"]);
export type EvaluatorKind = z.infer<typeof evaluatorKindSchema>;

export const evaluatorSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  kind: evaluatorKindSchema,
  score_name: z.string().min(1),
  score_data_type: scoreDataTypeSchema,
  config: jsonObjectSchema,
  is_archived: z.boolean().default(false),
  created_by: z.string().nullable().optional(),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type Evaluator = z.infer<typeof evaluatorSchema>;

export const evalRuleStatusSchema = z.enum(["ACTIVE", "PAUSED"]);
export type EvalRuleStatus = z.infer<typeof evalRuleStatusSchema>;

export const evalTargetObjectSchema = z.enum(["TRACE", "SPAN"]);
export type EvalTargetObject = z.infer<typeof evalTargetObjectSchema>;

export const evalRuleSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  evaluator_id: z.string().min(1),
  name: z.string().min(1),
  status: evalRuleStatusSchema.default("ACTIVE"),
  target_object: evalTargetObjectSchema.default("TRACE"),
  filter_json: z.array(jsonValueSchema).default([]),
  sampling_rate: z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === "string" ? Number(v) : v))
    .refine((v) => Number.isFinite(v) && v >= 0 && v <= 1, {
      message: "sampling_rate must be between 0 and 1",
    })
    .default(0.05),
  delay_ms: z.number().int().nonnegative().default(5000),
  rate_limit_rpm: z.number().int().positive().default(60),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type EvalRule = z.infer<typeof evalRuleSchema>;

export const evalExecutionStatusSchema = z.enum(["PENDING", "RUNNING", "COMPLETED", "FAILED"]);
export type EvalExecutionStatus = z.infer<typeof evalExecutionStatusSchema>;

export const evalExecutionSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  eval_rule_id: z.string().nullable().optional(),
  evaluator_id: z.string().min(1),
  target_trace_id: traceIdSchema,
  target_span_id: spanIdSchema.nullable().optional(),
  status: evalExecutionStatusSchema.default("PENDING"),
  output_score_id: z.string().nullable().optional(),
  error_message: z.string().nullable().optional(),
  started_at: timestampInputSchema.nullable().optional(),
  completed_at: timestampInputSchema.nullable().optional(),
  created_at: timestampInputSchema.optional(),
});
export type EvalExecution = z.infer<typeof evalExecutionSchema>;

// -----------------------------------------------------------------------------
// Score Configs & Human Annotation Queues
// -----------------------------------------------------------------------------

export const scoreConfigCategorySchema = z.object({
  label: z.string().min(1),
  value: z.number(),
});

export const scoreConfigSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  name: z.string().min(1),
  data_type: scoreDataTypeSchema,
  min_value: z.number().nullable().optional(),
  max_value: z.number().nullable().optional(),
  categories: z.array(scoreConfigCategorySchema).nullable().optional(),
  description: z.string().nullable().optional(),
  is_archived: z.boolean().default(false),
  created_at: timestampInputSchema.optional(),
});
export type ScoreConfig = z.infer<typeof scoreConfigSchema>;

export const annotationQueueSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  score_config_ids: z.array(z.string()).default([]),
  created_at: timestampInputSchema.optional(),
  updated_at: timestampInputSchema.optional(),
});
export type AnnotationQueue = z.infer<typeof annotationQueueSchema>;

export const annotationQueueObjectTypeSchema = z.enum(["TRACE", "SPAN"]);
export const annotationQueueItemStatusSchema = z.enum(["PENDING", "COMPLETED", "SKIPPED"]);

export const annotationQueueItemSchema = z.object({
  id: z.string().min(1),
  project_id: projectIdSchema,
  queue_id: z.string().min(1),
  object_type: annotationQueueObjectTypeSchema,
  object_id: z.string().min(1),
  status: annotationQueueItemStatusSchema.default("PENDING"),
  locked_by_user_id: z.string().nullable().optional(),
  locked_at: timestampInputSchema.nullable().optional(),
  annotated_by: z.string().nullable().optional(),
  completed_at: timestampInputSchema.nullable().optional(),
  created_at: timestampInputSchema.optional(),
});
export type AnnotationQueueItem = z.infer<typeof annotationQueueItemSchema>;
