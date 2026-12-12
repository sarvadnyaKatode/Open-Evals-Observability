# Spec 03: Asynchronous Ingestion & Queue Pipeline

**Status:** `Draft — CMD-001`
**Authored By:** Agent B (Parallel Builder)
**Primary References Analysed:** `./refs/langfuse` (worker, packages/shared/src/server/queues.ts)
**Related Contracts:** `docs/contracts/otlp-trace.sample.json`, `docs/contracts/clickhouse.sql`

---

## 1. Overview

The ingestion pipeline is designed around a **fire-and-forget gateway** pattern:
the HTTP receiver validates, authenticates, writes the raw payload blob to object storage,
enqueues a lightweight pointer job in Redis/BullMQ, and immediately returns `202 Accepted`.
Heavy work (parsing, normalising, cost-enrichment, ClickHouse bulk insert) happens in
background workers that never block the client.

```
Client SDK / OTLP Agent
        │  POST /api/public/otlp/v1/traces  (or /ingestion)
        ▼
┌───────────────────┐
│  HTTP Gateway     │  Zod-validates envelope · authenticates API key
│  (apps/worker or  │  Writes raw bytes → MinIO (S3)
│   apps/web API    │  Enqueues pointer job → Redis/BullMQ
│   route)          │  Returns 202 immediately
└───────────────────┘
        │
        │  BullMQ job: { fileKey, projectId, publicKey, sdkName, sdkVersion }
        ▼
┌───────────────────────────────────────────┐
│  Ingestion Worker (apps/worker)           │
│  Hydrates payload from MinIO              │
│  Parses OTLP protobuf or JSON             │
│  Normalises spans → internal Span model   │
│  Enriches cost (tokens × price table)     │
│  Bulk-inserts into ClickHouse             │
│  Upserts metadata pointers into Postgres  │
└───────────────────────────────────────────┘
```

---

## 2. Queue Catalogue

Each queue is a named BullMQ queue backed by a dedicated Redis key prefix.
Jobs carry a `timestamp` (ISO), a stable `id` (UUIDv4), a typed `payload`, and an optional
`retryBaggage` for exponential-backoff state.

| Queue Name | Job Name | Payload Type | Purpose |
|---|---|---|---|
| `otel-ingestion-queue` | `otel-ingestion-job` | `OtelIngestionEvent` | OTLP HTTP/JSON ingestion (primary) |
| `secondary-otel-ingestion-queue` | `otel-ingestion-job` | `OtelIngestionEvent` | High-throughput / priority projects (separated) |
| `ingestion-queue` | `ingestion-job` | `IngestionEvent` | Legacy SDK event ingestion with S3-merge |
| `secondary-ingestion-queue` | `ingestion-job` | `IngestionEvent` | High-priority SDK projects (separated) |
| `trace-upsert` | `trace-upsert` | `TraceQueueEvent` | Per-trace aggregation after ingestion |
| `trace-delete-queue` | `trace-delete` | `TracesQueueEvent` | Batch trace deletion |
| `score-delete` | `score-delete` | `ScoresQueueEvent` | Batch score deletion |
| `dataset-delete-queue` | `dataset-delete-job` | `DatasetQueueEvent` | Dataset / run item deletion |
| `batch-action-queue` | `batch-action-processing-job` | `BatchActionProcessingEvent` | Fan-out batch actions (add to annotation queue, eval creation, deletion) |
| `evaluation-execution-queue` | `evaluation-execution-job` | `EvalExecutionEvent` | Scheduled evaluation job dispatch |
| `secondary-evaluation-execution-queue` | `evaluation-execution-job` | `EvalExecutionEvent` | High-throughput eval separation |
| `llm-as-a-judge-execution-queue` | `llm-as-a-judge-execution-job` | `EvalJobExecutionEvent` | LLM-as-judge eval payload (observation or transcript) |
| `code-eval-execution-queue` | `code-eval-execution-job` | `EvalJobExecutionEvent` | Sandboxed deterministic code evaluator |
| `create-eval-queue` | `create-eval-job` | `CreateEvalQueueEvent` | Creates individual eval execution jobs on trace/dataset upsert |
| `experiment-create-queue` | `experiment-create-job` | `ExperimentCreateEvent` | Dataset experiment run bootstrap |
| `dataset-run-item-upsert-queue` | `dataset-run-item-upsert` | `DatasetRunItemUpsertEvent` | Link trace/span to dataset item on upsert |
| `dead-letter-retry-queue` | `dead-letter-retry-job` | `DeadLetterRetryQueueEvent` | Requeue permanently-failed jobs after manual review |
| `batch-export-queue` | `batch-export-job` | `BatchExportJob` | Async CSV/JSONL export |
| `webhook-queue` | `webhook-job` | `WebhookInput` | Outbound webhook delivery (prompt-version, monitor, notification) |
| `entity-change-queue` | `entity-change-job` | `EntityChangeEvent` | Prompt/skill entity fan-out |
| `notification-queue` | `notification-job` | `NotificationEvent` | Email notifications (mentions, gateway alerts) |
| `events-dispatch-queue` | `events-dispatch-job` | `EventsDispatchEvent` | Rule-based topics dispatch (batch of traces) |

---

## 3. Job Payload Schemas (Zod Contracts)

All schemas use **Zod** (`z.object`, discriminated unions). Zero `any` types allowed.

### 3.1 OtelIngestionEvent
```
{
  data: {
    fileKey: string               // MinIO object key — full path set by producer
    publicKey?: string            // API key attribution (optional for replay compat)
  }
  authCheck: {
    validKey: true
    scope: {
      projectId: string
      accessLevel: "project"
      orgId?: string
    }
  }
  propagatedHeaders?: Record<string, string>
  sdkName?: string
  sdkVersion?: string
  ingestionVersion?: string
  isLangfuseInternal?: boolean    // guards internal eval traces from public schema
}
```

### 3.2 IngestionEvent (Legacy SDK)
```
{
  data: {
    type: EventType               // trace-create | span-create | generation-create | ...
    eventBodyId: string           // idempotency key; deduplication target
    fileKey?: string              // S3/MinIO key; set when blob was offloaded
    skipS3List?: boolean
    forwardToEventsTable?: boolean
    ingestionApiKey?: string
    ingestionSdkName?: string
    ingestionSdkVersion?: string
    bucketPrefix?: string         // exact prefix used by producer; consumer must not reconstruct
  }
  authCheck: {
    validKey: true
    scope: { projectId: string }
  }
}
```

### 3.3 TraceQueueEvent
```
{
  projectId: string
  traceId: string
  exactTimestamp?: Date
  traceEnvironment?: string       // optional for in-flight backward compat
}
```

### 3.4 EvalExecutionEvent
```
{
  projectId: string
  jobExecutionId: string
  delay?: number | null
  evaluatorId?: string            // evaluator v2 identity (optional for backward compat)
  evaluationRuleId?: string
}
```

### 3.5 EvalJobExecutionEvent (discriminated union)
```
// trace-transcript variant
{
  type: "trace-transcript"
  traceId: string
  revision: string
  transcriptS3Path: string
  projectId: string
  jobExecutionId: string
  executionMode?: EvalExecutionMode
  evaluatorId?: string
  evaluationRuleId?: string
  variableMapping?: ObservationVariableMapping[]
  batchActionId?: string
}
// observation variant
{
  type?: "observation"
  observationS3Path: string
  projectId: string
  jobExecutionId: string
  ...same optional fields as above
}
```

### 3.6 RetryBaggage (attached to retryable jobs)
```
{
  originalJobTimestamp: Date
  attempt: number
}
```

---

## 4. Non-Blocking Ingestion Gateway Contract

### 4.1 HTTP Endpoints
| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| `POST` | `/api/public/otlp/v1/traces` | Bearer API key | OTLP protobuf or JSON | `202 Accepted { "status": "queued" }` |
| `POST` | `/api/public/ingestion` | Bearer API key | Langfuse SDK batch JSON | `207 Multi-Status` (per-event accepted/rejected) |

### 4.2 Gateway Steps (Ordered)
1. **Auth** — validate Bearer token against Postgres `api_keys` table; derive `projectId`, `orgId`.
2. **Zod envelope validation** — reject immediately with `400` on schema failure.
3. **Blob upload** — stream raw bytes to MinIO at key `{orgId}/{projectId}/{YYYY-MM-DD}/{uuidv4}`. Key becomes the idempotency anchor.
4. **Enqueue** — publish a pointer job to `otel-ingestion-queue` (or `secondary-otel-ingestion-queue` for priority projects). Job `id` = UUIDv4; set `removeOnComplete: { count: 1000 }` and `removeOnFail: { count: 5000 }`.
5. **Return `202`** immediately. No downstream call.

### 4.3 Priority Queue Routing
- Projects flagged `high_throughput = true` in Postgres route to `secondary-*` queues.
- Worker concurrency on primary queue = 10 concurrent jobs; secondary = 50.

---

## 5. Batch Worker Processing

### 5.1 Worker Configuration
| Parameter | Value | Rationale |
|---|---|---|
| `concurrency` | 10 (primary), 50 (secondary) | Empirical: bounded by ClickHouse write throughput |
| `batchSize` (ClickHouse insert) | 500 spans | Insert latency < 50 ms at this batch size |
| `flushInterval` | 1 000 ms | Max acceptable lag for real-time dashboards |
| `maxPayloadSizeBytes` | 50 MB | Spans exceeding this are split before insert |
| `removeOnComplete.count` | 1 000 | Redis memory cap |
| `removeOnFail.count` | 5 000 | Preserve recent failures for DLQ inspection |

### 5.2 Worker Processing Steps
1. **Dequeue** — BullMQ picks up `OtelIngestionEvent`.
2. **Hydrate** — stream raw bytes from MinIO using `fileKey`.
3. **Parse** — decode OTLP protobuf (via `@opentelemetry/otlp-transformer`) or JSON envelope.
4. **Normalise** — map OTLP fields to internal `Span` model (see Spec 02 for schema).
5. **Cost Enrichment** — look up token counts from span attributes → query price table in Postgres → compute `cost_usd`.
6. **ClickHouse bulk insert** — INSERT INTO `spans` with `async_insert=1, wait_for_async_insert=0` for max throughput.
7. **Postgres upsert** — write lightweight `traces` metadata row (id, projectId, name, userId, sessionId, timestamps).
8. **Downstream fan-out** — publish `TraceQueueEvent` to `trace-upsert` queue to trigger eval rule evaluation and topics.

---

## 6. Reliability, Idempotency & Error Handling

### 6.1 Idempotency Keys
- **OTLP traces**: idempotency = MinIO `fileKey` (producer-set, immutable). Worker checks `spans` ClickHouse table for existing `trace_id + span_id` before insert; uses `INSERT ... SETTINGS deduplicate_blocks_in_dependent_materialized_views=1`.
- **Legacy SDK events**: idempotency = `eventBodyId` field. Worker queries `events` Postgres table for existing row before processing.

### 6.2 Retry & Backoff
```
BullMQ job options:
  attempts: 5
  backoff:
    type: "exponential"
    delay: 1_000  // ms, doubles each attempt → 1s, 2s, 4s, 8s, 16s
```

### 6.3 Unrecoverable Errors → DLQ
- Errors that extend `UnrecoverableError` bypass retry and move directly to the BullMQ `failed` state.
- A periodic cron job (`dead-letter-retry-queue`) inspects failed jobs and re-enqueues resolvable ones after human review flag is set.
- DLQ event payload: `{ timestamp: Date }` — the worker fetches the full original job from BullMQ failed list.

### 6.4 Large Multi-Modal Payload Offloading Rules
| Payload Type | Threshold | Action |
|---|---|---|
| Span `input`/`output` | > 100 KB | Offload to MinIO; store `{orgId}/{projectId}/media/{uuidv4}` key in span attribute `rea_oea.media_key` |
| Image attachment | > 1 MB | Always offload; store key; serve via pre-signed URL with 1-hour TTL |
| Audio/video attachment | Any size | Always offload to MinIO |

The queue job carries only the MinIO key; the worker streams the blob on demand.

### 6.5 Poison-Pill Detection
If a job fails on all 5 attempts, it moves to BullMQ `failed`. The DLQ runner logs `projectId`, `fileKey`, error class, and error message to Postgres `ingestion_errors` table for operator review.

---

## 7. Queue Health & Observability

| Metric | Source | Alert Threshold |
|---|---|---|
| `bullmq_queue_waiting` | BullMQ metrics runner | > 10 000 |
| `bullmq_queue_failed` | BullMQ metrics runner | > 500 |
| `ingestion_lag_ms` | `job.processedOn - job.timestamp` | P99 > 5 000 ms |
| `clickhouse_insert_duration_ms` | Worker instrumentation | P99 > 2 000 ms |
| `minio_upload_error_rate` | Worker instrumentation | > 1% |

Metrics are exposed as OTLP metrics and scraped by the internal observability pipeline.

---

## 8. Contract Requests for Orchestrator

> The following fields must be reflected in `docs/contracts/clickhouse.sql` and `docs/contracts/postgres.sql`:

**ClickHouse `spans` table** must include:
- `trace_id String`, `span_id String`, `parent_span_id Nullable(String)`
- `project_id String`, `org_id String`
- `name String`, `kind LowCardinality(String)` (SERVER | CLIENT | PRODUCER | CONSUMER | INTERNAL)
- `start_time_unix_nano UInt64`, `end_time_unix_nano UInt64`, `duration_ms Float64`
- `status_code LowCardinality(String)` (OK | ERROR | UNSET), `status_message Nullable(String)`
- `input String`, `output String` (truncated; full blob key in `input_media_key`, `output_media_key`)
- `input_media_key Nullable(String)`, `output_media_key Nullable(String)`
- `attributes String` (JSON blob for OTLP resource/span attributes)
- `model LowCardinality(String)`, `model_provider LowCardinality(String)`
- `input_tokens UInt32`, `output_tokens UInt32`, `total_tokens UInt32`
- `cost_usd Float64`
- `environment LowCardinality(String)`, `session_id Nullable(String)`, `user_id Nullable(String)`
- `sdk_name LowCardinality(String)`, `sdk_version LowCardinality(String)`
- `created_at DateTime DEFAULT now()` (partition key month)

**Postgres `ingestion_errors` table** must include:
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `project_id TEXT NOT NULL`, `org_id TEXT`
- `queue_name TEXT NOT NULL`, `job_id TEXT NOT NULL`
- `file_key TEXT`, `error_class TEXT`, `error_message TEXT`
- `attempt_count INT`, `created_at TIMESTAMPTZ DEFAULT now()`
- `resolved_at TIMESTAMPTZ` (operator sets to dismiss)
