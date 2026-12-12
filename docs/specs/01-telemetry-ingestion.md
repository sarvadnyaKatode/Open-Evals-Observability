# Spec 01: Telemetry & Ingestion Protocol (OpenTelemetry / OpenInference / GenAI)

**Status:** `Draft — CMD-002`
**Authored By:** Agent B (Parallel Builder)
**Primary References Analysed:** `./refs/langfuse` (packages/shared/src/server/ingestion/types.ts, modelMatch.ts, ingestionAttribution.ts), `./refs/phoenix` (js/app/src, evals/)
**Related Contracts:** `docs/contracts/otlp-trace.sample.json`, `docs/contracts/normalized-span.expected.json`

---

## 1. Overview

REA OEA accepts telemetry through two ingestion paths:

| Path | Protocol | Endpoint | Content-Type |
|---|---|---|---|
| **OTLP/HTTP** | OpenTelemetry protobuf | `POST /api/public/otlp/v1/traces` | `application/x-protobuf` |
| **OTLP/HTTP JSON** | OpenTelemetry JSON | `POST /api/public/otlp/v1/traces` | `application/json` |
| **OTLP/gRPC** | OpenTelemetry gRPC | `grpc://host:4317` (optional) | `application/grpc` |
| **SDK Batch** | REA OEA SDK envelope | `POST /api/public/ingestion` | `application/json` |

The golden fixture in `docs/contracts/otlp-trace.sample.json` and `docs/contracts/normalized-span.expected.json` define the exact wire format and expected normalization output. All parsers must produce output matching those fixtures.

---

## 2. Authentication & API Key Format

### 2.1 Header Convention
```
Authorization: Bearer <secret-key>
```

Secret key format: `sk-rea-<projectId>-<randomBase62(32)>`
Public key format: `pk-rea-<projectId>-<randomBase62(32)>` (read-only; for SDK tracing)

Both key types carry the `projectId` encoded in their prefix to allow fast project resolution without a database lookup on the hot path. The API layer verifies the full key hash against Postgres `api_keys.hashed_key` (SHA-256).

### 2.2 OTLP Basic Auth (SDK Compatibility)
Some OTLP exporters send Basic auth: `Authorization: Basic base64(publicKey:secretKey)`.
The gateway decodes base64, extracts the secret half, and processes as a Bearer token.

### 2.3 Project Scope Derivation
```
authCheck.scope.projectId = apiKey.project_id  (from Postgres)
authCheck.scope.orgId     = project.org_id
authCheck.validKey        = true
```
Any key mismatch or unknown key → `401 Unauthorized`. Key not associated with a project → `403 Forbidden`.

---

## 3. OTLP Envelope Parsing

### 3.1 Protobuf Wire Format
Incoming `application/x-protobuf` body is decoded via `@opentelemetry/otlp-transformer`.
Root type: `ExportTraceServiceRequest` → array of `ResourceSpans`.

### 3.2 JSON Wire Format
Incoming `application/json` body is parsed as the JSON equivalent of `ExportTraceServiceRequest`.
Field names follow camelCase (OpenTelemetry JSON representation).

### 3.3 ResourceSpans Structure
```
ExportTraceServiceRequest {
  resourceSpans: ResourceSpan[]
}

ResourceSpan {
  resource: {
    attributes: KeyValue[]      // resource-level attrs (service.name, deployment.environment, etc.)
  }
  scopeSpans: ScopeSpan[]
}

ScopeSpan {
  scope: {
    name: string                // instrumentation library name
    version: string
  }
  spans: Span[]
}

Span {
  traceId: bytes | hex string
  spanId:  bytes | hex string
  parentSpanId?: bytes | hex string
  name: string
  kind: SpanKind (1=SERVER, 2=CLIENT, 3=PRODUCER, 4=CONSUMER, 5=INTERNAL)
  startTimeUnixNano: uint64
  endTimeUnixNano: uint64
  attributes: KeyValue[]
  events: SpanEvent[]           // e.g. exception events
  status: { code: StatusCode, message?: string }
}
```

---

## 4. Attribute Normalization Matrix

This is the **canonical precedence table**. When multiple attributes supply the same field, the **highest-priority present attribute wins**. Absent attributes fall through to the next.

### 4.1 Span Type Classification (`span_type`)

The internal `span_type` determines rendering in the UI and cost calculation eligibility.

| Priority | Attribute Key | Attribute Value | Assigned `span_type` |
|---|---|---|---|
| 1 | `openinference.span.kind` | `"LLM"` | `LLM` |
| 1 | `openinference.span.kind` | `"TOOL"` | `TOOL` |
| 1 | `openinference.span.kind` | `"CHAIN"` | `CHAIN` |
| 1 | `openinference.span.kind` | `"RETRIEVER"` | `RETRIEVER` |
| 1 | `openinference.span.kind` | `"AGENT"` | `AGENT` |
| 1 | `openinference.span.kind` | `"GUARDRAIL"` | `GUARDRAIL` |
| 1 | `openinference.span.kind` | `"EMBEDDING"` | `EMBEDDING` |
| 2 | `gen_ai.operation.name` | `"chat"` or `"completion"` | `LLM` |
| 2 | `gen_ai.operation.name` | `"embeddings"` | `EMBEDDING` |
| 3 | OTLP `kind` | `CLIENT` or `PRODUCER` and has `gen_ai.*` attrs | `LLM` |
| 4 | SDK event type | `generation-create` / `generation-update` | `LLM` |
| 4 | SDK event type | `tool-create` | `TOOL` |
| 4 | SDK event type | `chain-create` | `CHAIN` |
| 4 | SDK event type | `retriever-create` | `RETRIEVER` |
| 4 | SDK event type | `agent-create` | `AGENT` |
| 4 | SDK event type | `guardrail-create` | `GUARDRAIL` |
| 4 | SDK event type | `embedding-create` | `EMBEDDING` |
| 5 | (fallback) | — | `SPAN` (generic) |

### 4.2 Model Name (`model_name`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `gen_ai.request.model` | Standard OTLP GenAI semantic convention |
| 2 | `llm.model_name` | OpenInference attribute |
| 3 | `gen_ai.response.model` | Model actually used (may differ from request on routing) |
| 4 | `model` | Legacy/custom attribute |
| 5 | SDK field `model` | On `CreateGenerationBody` |

### 4.3 Model Provider (`model_provider`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `gen_ai.system` | Standard: `"openai"`, `"anthropic"`, `"google_vertexai"`, `"aws_bedrock"`, `"cohere"`, `"ollama"` |
| 2 | Derived from `model_name` prefix | `"gpt-"` → `openai`; `"claude-"` → `anthropic`; `"gemini-"` → `google`; `"llama"` / `"mistral"` → `ollama` (configurable) |

### 4.4 Input (`input`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `input.value` | OpenInference; raw string or JSON-stringified messages |
| 2 | `llm.input_messages` | OpenInference messages array (JSON) |
| 3 | `gen_ai.prompt` | OTLP GenAI; deprecated but accepted |
| 4 | SDK field `input` | On `CreateGenerationBody` / `TraceBody` |

If `input.mime_type = "application/json"` or value parses as JSON → store as-is. Otherwise store as plain string.

### 4.5 Output (`output`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `output.value` | OpenInference |
| 2 | `llm.output_messages` | OpenInference |
| 3 | `gen_ai.completion` | OTLP GenAI; deprecated |
| 4 | SDK field `output` | On `CreateGenerationBody` / `TraceBody` |

### 4.6 Input Token Count (`input_tokens` / `prompt_tokens`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `gen_ai.usage.input_tokens` | Standard OTLP GenAI |
| 2 | `llm.token_count.prompt` | OpenInference |
| 3 | `usage.prompt_tokens` | Legacy OpenAI format |
| 4 | SDK `usage.input` / `usage.promptTokens` | Via `MixedUsage` schema; `promptTokens` aliases to `input` |

### 4.7 Output Token Count (`output_tokens` / `completion_tokens`)

| Priority | Attribute Key | Notes |
|---|---|---|
| 1 | `gen_ai.usage.output_tokens` | Standard OTLP GenAI |
| 2 | `llm.token_count.completion` | OpenInference |
| 3 | `usage.completion_tokens` | Legacy OpenAI format |
| 4 | SDK `usage.output` / `usage.completionTokens` | Via `MixedUsage` schema |

### 4.8 Total Token Count (`total_tokens`)

```
total_tokens = input_tokens + output_tokens

Fallback: llm.token_count.total  (if direct sum unavailable)
```

### 4.9 Session ID (`session_id`)

| Priority | Attribute Key |
|---|---|
| 1 | `session.id` |
| 2 | `langfuse.session.id` (legacy compat) |
| 3 | SDK field `sessionId` on `TraceBody` |

### 4.10 User ID (`user_id`)

| Priority | Attribute Key |
|---|---|
| 1 | `user.id` |
| 2 | `langfuse.user.id` |
| 3 | SDK field `userId` |

### 4.11 Environment (`environment`)

| Priority | Attribute Key | Normalization |
|---|---|---|
| 1 | `deployment.environment` | Resource attribute (from `resource.attributes`) |
| 2 | `environment` | Span attribute |
| 3 | SDK field `environment` | — |

**Normalization rules:**
- Lowercase, strip reserved prefix `rea-` / `rea_` (and legacy `langfuse-`) from start.
- Truncate to 40 characters.
- Replace invalid chars; allowed: `[a-z0-9-_]`.
- Default if empty/invalid: `"default"`.
- Internal traces (from internal eval workers) skip the prefix strip to preserve `rea-internal-*` namespace.

### 4.12 Release / Version (`release`)

| Priority | Attribute Key |
|---|---|
| 1 | `service.version` | Resource attribute |
| 2 | `release` | Span attribute |
| 3 | SDK field `release` or `version` |

### 4.13 Tags (`tags`)

| Attribute Key | Type | Notes |
|---|---|---|
| `tag.tags` | Array of strings | OpenInference; parsed from `arrayValue` |
| `langfuse.tags` | JSON string array | Legacy compat |
| SDK field `tags` | `string[]` | On `TraceBody` |

Tags are stored as `TEXT[]` in Postgres `traces.tags` and indexed.

### 4.14 Prompt Registry Link (`prompt_name`, `prompt_version`)

| Attribute Key | Maps To |
|---|---|
| `rea.prompt.name` | `prompt_name` |
| `rea.prompt.version` | `prompt_version` (integer) |
| `langfuse.prompt.name` | `prompt_name` (legacy compat) |
| `langfuse.prompt.version` | `prompt_version` (legacy compat) |
| SDK field `promptName` + `promptVersion` | On `CreateGenerationBody` (must both be set or neither) |

### 4.15 Retrieval Documents (RETRIEVER spans)

RETRIEVER spans store retrieved documents as a structured array in `output`:
```
retrieval.documents.{index}.document.id      → document ID
retrieval.documents.{index}.document.score   → relevance score (float)
retrieval.documents.{index}.document.content → document text
retrieval.documents.{index}.document.metadata → JSON metadata
```

Normalized output format (stored in `spans.output` as JSON string):
```json
[
  {
    "document": {
      "id": "doc_refund_policy_v3",
      "score": 0.94,
      "content": "Annual subscriptions qualify for a 14-day full refund from invoice date.",
      "metadata": null
    }
  }
]
```

### 4.16 Tool Calls (TOOL spans)

| Attribute Key | Maps To |
|---|---|
| `tool.name` | `name` on the TOOL span |
| `tool.description` | Stored in `attributes` JSON |
| `tool.parameters` | Stored in `attributes` JSON |
| `input.value` | Tool call arguments (JSON) |
| `output.value` | Tool call result |

---

## 5. Status & Error Mapping

### 5.1 OTLP Status Code → Internal `status`

| OTLP `status.code` | Internal `status` |
|---|---|
| `0` (UNSET) | `"UNSET"` |
| `1` (OK) | `"OK"` |
| `2` (ERROR) | `"ERROR"` |

`status_message` ← `status.message` (if present).

### 5.2 Exception Events
OTLP `SpanEvent` with name `"exception"` → extract:
- `exception.type` → `status_message` prefix
- `exception.message` → appended to `status_message`
- `exception.stacktrace` → stored in `attributes["exception.stacktrace"]`

If a span has an exception event AND `status.code = 0` (UNSET), override internal status to `"ERROR"`.

### 5.3 SDK `level` Field
SDK `ObservationLevel` (`DEBUG | DEFAULT | WARNING | ERROR`) maps to internal `status`:
- `ERROR` → `"ERROR"`
- `WARNING` → `"UNSET"` (warning, not an error in OTLP terms)
- `DEFAULT` / `DEBUG` → `"OK"`

---

## 6. Cost Extraction & Model Matching

### 6.1 Extraction Precedence
1. **Explicit cost fields** (from SDK `usageDetails.inputCost`, `usageDetails.outputCost`, or OTLP `gen_ai.usage.cost`): stored directly.
2. **Token count + price lookup**: if explicit costs are absent, look up the model in the `models` Postgres table using `findModel(projectId, model_name)`.

### 6.2 Model Matching Cache (3-Layer)

The price lookup is expensive; a 3-layer cache minimises Postgres hits:

```
Request → L1 (In-Process LRU, 10s TTL, max 20k entries)
            ↓ MISS
          L2 (Redis, TTL from env CACHE_MODEL_MATCH_TTL_SECONDS, default 300s)
            ↓ MISS
          L3 (Postgres: models table, regex match_pattern)
            ↑ SET L2 and L1 on hit
```

Cache invalidation uses epoch tokens stored in Redis:
- **Project epoch**: rotated when project-level model definitions change.
- **Global epoch**: rotated on worker restart or when Langfuse built-in prices change.
- Cache key: `model-price-tiers:{projectId}:{global_epoch}.{project_epoch}:{uri_encoded_model_name}`

### 6.3 Price Lookup SQL
Match priority: project-scoped models > organization-scoped models > built-in models.
Match algorithm: `model_name ~ match_pattern` (PostgreSQL POSIX regex). Most specific match wins (ordered by scope rank, then `start_date DESC`, then `updated_at DESC`).

### 6.4 Cost Calculation
```
input_cost_usd  = input_tokens  × model.input_price  (per token, USD)
output_cost_usd = output_tokens × model.output_price (per token, USD)
total_cost_usd  = input_cost_usd + output_cost_usd
```

Anthropic cache-creation tokens split by TTL bucket:
- `cache_creation.ephemeral_5m_input_tokens` → `input_cache_creation_5m` (priced differently)
- `cache_creation.ephemeral_1h_input_tokens` → `input_cache_creation_1h`
- Remainder → `cache_creation_input_tokens`

---

## 7. Tree & Session Reconstruction

### 7.1 Span Tree (Within a Trace)

Each span carries `trace_id` (16 bytes hex) + `span_id` (8 bytes hex) + optional `parent_span_id`.

**Reconstruction algorithm** (applied during ClickHouse query at read time, NOT at ingestion):
1. Build adjacency map: `parent_span_id → [child spans]`.
2. Root span = span with `parent_span_id = null` (or no parent in this trace).
3. Recursive tree DFS from root; children sorted by `start_time_unix_nano` ascending.
4. **Out-of-order arrivals**: spans may arrive out of order. ClickHouse stores all spans flat; the tree is reconstructed at query time. No in-memory accumulation at ingestion.

### 7.2 Session Reconstruction (Across Traces)

A session groups multiple traces under a shared `session_id` (from `session.id` attribute).

- Postgres `traces` table: `session_id TEXT` indexed.
- Session view = `SELECT * FROM traces WHERE project_id = ? AND session_id = ? ORDER BY timestamp ASC`.
- Each trace's root span provides one "turn" in the session thread UI (Spec 06 §3.2).

### 7.3 Trace Metadata Upsert (Postgres)

The root span's attributes populate the `traces` Postgres row:
```
traces.id           ← trace_id (hex string, deduplicated by PK)
traces.name         ← root span's `name`
traces.session_id   ← resolved from §4.9
traces.user_id      ← resolved from §4.10
traces.environment  ← resolved from §4.11
traces.release      ← resolved from §4.12
traces.tags         ← resolved from §4.13
traces.input        ← root span input (§4.4)
traces.output       ← root span output (§4.5)
traces.timestamp    ← root span start_time
traces.end_time     ← maximum end_time across all spans in trace
traces.total_tokens ← sum of token counts across all LLM spans in trace
traces.total_cost_usd ← sum of cost_usd across all LLM spans
```

**Upsert strategy**: `INSERT INTO traces ... ON CONFLICT (project_id, id) DO UPDATE SET ...` — later arrivals of the same `trace_id` merge/update the row.

---

## 8. SDK Batch Ingestion (`POST /api/public/ingestion`)

### 8.1 Request Schema
```
{
  batch: IngestionEvent[]
  metadata?: Record<string, unknown>
}
```

`IngestionEvent` = discriminated union on `type`:
```
type IngestionEvent =
  | { type: "trace-create";       id: string; timestamp: ISO8601; body: TraceBody }
  | { type: "span-create";        id: string; timestamp: ISO8601; body: CreateSpanBody }
  | { type: "span-update";        id: string; timestamp: ISO8601; body: UpdateSpanBody }
  | { type: "generation-create";  id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "generation-update";  id: string; timestamp: ISO8601; body: UpdateGenerationBody }
  | { type: "event-create";       id: string; timestamp: ISO8601; body: CreateEventBody }
  | { type: "score-create";       id: string; timestamp: ISO8601; body: ScoreBody }
  | { type: "agent-create";       id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "tool-create";        id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "chain-create";       id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "retriever-create";   id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "guardrail-create";   id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "embedding-create";   id: string; timestamp: ISO8601; body: CreateGenerationBody }
  | { type: "sdk-log";            id: string; timestamp: ISO8601; body: SdkLogEvent }
```

### 8.2 CreateGenerationBody (Key Fields)
```typescript
{
  id:                   string           // UUIDv4; idempotency key
  traceId?:             string
  name?:                string
  startTime:            ISO8601
  endTime?:             ISO8601
  completionStartTime?: ISO8601          // first token time (TTFT)
  model?:               string
  modelParameters?:     Record<string, string | number | boolean | string[] | Record<string, string>>
  input?:               unknown          // any JSON value
  output?:              unknown
  usage?: {
    input?:             number           // input token count
    output?:            number           // output token count
    total?:             number
    unit?:              "TOKENS" | "CHARACTERS" | "MILLISECONDS" | "SECONDS" | "IMAGES" | "REQUESTS"
    // OpenAI compat aliases (normalized at parse time):
    promptTokens?:      number           // alias for input
    completionTokens?:  number           // alias for output
    totalTokens?:       number           // alias for total
    inputCost?:         number           // explicit USD cost
    outputCost?:        number
    totalCost?:         number
  }
  usageDetails?:        Record<string, number>  // granular: reasoning_tokens, cache_read, etc.
  costDetails?:         Record<string, number>  // granular: input_cost, output_cost
  promptName?:          string           // must pair with promptVersion
  promptVersion?:       number           // must pair with promptName
  parentObservationId?: string
  environment?:         string
  tags?:                string[]
  metadata?:            Record<string, unknown>
  statusMessage?:       string
  level?:               "DEBUG" | "DEFAULT" | "WARNING" | "ERROR"
  version?:             string
}
```

### 8.3 Response Schema (`207 Multi-Status`)
```json
{
  "successes": [{ "id": "evt_uuid", "status": 201 }],
  "errors":    [{ "id": "evt_uuid", "status": 400, "message": "...", "error": "..." }]
}
```

Each event in the batch is processed independently. A single bad event does not fail the entire batch.

---

## 9. Attribute Normalization: Complete Example

Using the golden fixture `docs/contracts/otlp-trace.sample.json`:

**Input OTLP span** (LLM span `33f067aa0ba902ba`):
```
openinference.span.kind    = "LLM"       → span_type = LLM
gen_ai.system              = "openai"    → model_provider = "openai"
gen_ai.request.model       = "gpt-4o-mini" → model_name = "gpt-4o-mini" (priority 1)
llm.model_name             = "gpt-4o-mini" (priority 2, shadowed by above)
gen_ai.request.temperature = 0.2        → modelParameters.temperature = 0.2
gen_ai.usage.input_tokens  = 420        → input_tokens = 420 (priority 1)
gen_ai.usage.output_tokens = 35         → output_tokens = 35 (priority 1)
llm.token_count.total      = 455        → total_tokens = 455 (fallback if sum not available)
rea.prompt.name            = "support-answer-synthesizer" → prompt_name
rea.prompt.version         = 3          → prompt_version = 3
input.value                = "[{...}]"  → input (OpenInference, priority 1)
output.value               = "{...}"    → output (OpenInference, priority 1)
```

**Expected normalized span** (matches `normalized-span.expected.json`):
```
span_type        = "LLM"
model_name       = "gpt-4o-mini"
model_provider   = "openai"
input_tokens     = 420
output_tokens    = 35
total_tokens     = 455
cost_usd         = 420 × 0.00000015 + 35 × 0.0000006 = 0.000084
prompt_name      = "support-answer-synthesizer"
prompt_version   = 3
```

---

## 10. Contract Requests for Orchestrator

> The following must be reflected in `docs/contracts/postgres.sql`:

**`models` table** (for model matching and cost lookup):
```
models (
  id               UUID PK,
  project_id       TEXT,                    -- null = Langfuse built-in
  organization_id  TEXT,                    -- null = project or Langfuse scope
  scope            TEXT CHECK (scope IN ('PROJECT','ORGANIZATION','LANGFUSE')),
  model_name       TEXT NOT NULL,           -- display name
  match_pattern    TEXT NOT NULL,           -- PostgreSQL POSIX regex for matching
  start_date       TIMESTAMPTZ,             -- price valid from (NULL = always)
  input_price      NUMERIC(20,10),          -- USD per input token
  output_price     NUMERIC(20,10),          -- USD per output token
  total_price      NUMERIC(20,10),          -- USD per token (if flat pricing)
  unit             TEXT DEFAULT 'TOKENS',   -- TOKENS | CHARACTERS | MILLISECONDS | etc.
  tokenizer_id     TEXT,                    -- tiktoken tokenizer identifier
  tokenizer_config JSONB,
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now()
)
```

> **ClickHouse `spans` table** additions (beyond Spec 03):
- `model_parameters String` (JSON blob: `{"temperature": 0.2}`)
- `prompt_name Nullable(String)` — prompt registry link
- `prompt_version Nullable(UInt32)` — prompt version number
- `completion_start_time_unix_nano Nullable(UInt64)` — first-token timestamp for TTFT calc
- `usage_details String` (JSON: granular token breakdown including cache, reasoning)
- `cost_details String` (JSON: granular cost breakdown)
- `tags Array(String)` — from `tag.tags` or SDK tags (trace-level only; indexed as BLOOM)
- `level LowCardinality(String)` — DEBUG | DEFAULT | WARNING | ERROR
- `retrieval_documents Nullable(String)` (JSON array; set for RETRIEVER spans)

> **`traces` table** additions (beyond Spec 03's basic metadata):
- `tags TEXT[] DEFAULT '{}'` — indexed with GIN
- `release TEXT`
- `is_deleted SMALLINT DEFAULT 0` — soft delete flag
- `public BOOLEAN DEFAULT false` — public share flag
- `metadata JSONB`
