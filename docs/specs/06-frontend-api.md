# Spec 06: Frontend Information Architecture & API Surface

**Status:** `Draft — CMD-001`
**Authored By:** Agent B (Parallel Builder)
**Primary References Analysed:** `./refs/phoenix` (js/app/src), `./refs/langfuse` (web, packages/shared)
**Related Specs:** Spec 01 (ingestion endpoints), Spec 02 (storage), Spec 03 (queues), Spec 04 (evals)

---

## 1. API Surface

### 1.1 Auth Model
All API calls require one of:
- **Bearer token** (SDK/programmatic): `Authorization: Bearer <secret-key>`
- **Session cookie** (web app): Next.js `next-auth` session, scoped to `projectId` via URL path

API keys stored in Postgres `api_keys` table. Keys are hashed (SHA-256); plaintext shown once at creation.

### 1.2 Public Ingestion / SDK REST Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET`  | `/api/public/health` | Public | Liveness health check for Docker/K8s |
| `GET`  | `/api/public/ready` | Public | Readiness check (Postgres, ClickHouse, Redis, MinIO) |
| `POST` | `/api/public/otel/v1/traces` | Bearer | Ingest OTLP traces (protobuf or JSON) |
| `POST` | `/api/public/otel/v1/metrics` | Bearer | Ingest OTLP metrics |
| `POST` | `/api/public/otel/v1/logs` | Bearer | Ingest OTLP logs |
| `POST` | `/api/public/media` | Bearer | Request pre-signed MinIO upload URL for multi-modal payload |
| `GET`  | `/api/public/media/:mediaId` | Bearer | Fetch signed download URL for media object |
| `GET/POST` | `/api/public/models` | Bearer | List or create custom model pricing rules |
| `GET/POST` | `/api/public/llm-connections` | Bearer | List or create LLM provider connections (OpenAI/Anthropic/Ollama) |
| `GET/POST` | `/api/public/score-configs` | Bearer | List or create score dimension schemas for annotation queues |
| `POST` | `/api/public/ingestion` | Bearer | Langfuse SDK batch events (207 Multi-Status) |
| `GET`  | `/api/public/traces` | Bearer | List traces (paginated) |
| `GET`  | `/api/public/traces/:traceId` | Bearer | Get single trace with spans |
| `GET`  | `/api/public/observations` | Bearer | List observations/spans (paginated) |
| `GET`  | `/api/public/observations/:observationId` | Bearer | Get single observation |
| `GET`  | `/api/public/sessions` | Bearer | List sessions (paginated) |
| `GET`  | `/api/public/sessions/:sessionId` | Bearer | Get session with linked traces |
| `POST` | `/api/public/scores` | Bearer | Create score (source: API\|ANNOTATION) |
| `GET`  | `/api/public/scores` | Bearer | List scores (paginated, filterable) |
| `DELETE` | `/api/public/scores/:scoreId` | Bearer | Delete score |
| `GET`  | `/api/public/datasets` | Bearer | List datasets |
| `POST` | `/api/public/datasets` | Bearer | Create dataset |
| `GET`  | `/api/public/datasets/:datasetId` | Bearer | Get dataset |
| `GET`  | `/api/public/datasets/:datasetId/items` | Bearer | List dataset items |
| `POST` | `/api/public/datasets/:datasetId/items` | Bearer | Create/upsert dataset item |
| `GET`  | `/api/public/datasets/:datasetId/runs` | Bearer | List experiment runs |
| `POST` | `/api/public/datasets/:datasetId/runs` | Bearer | Create experiment run |
| `GET`  | `/api/public/datasets/:datasetId/runs/:runId` | Bearer | Get run with aggregated metrics |
| `GET`  | `/api/public/datasets/:datasetId/runs/:runId/items` | Bearer | List run items |
| `GET`  | `/api/public/datasets/:datasetId/runs/:runId/metrics` | Bearer | Get pass@k / pass^k metrics |
| `GET`  | `/api/public/prompts` | Bearer | List prompt versions |
| `POST` | `/api/public/prompts` | Bearer | Create prompt version |
| `GET`  | `/api/public/prompts/:promptName` | Bearer | Get latest (or versioned) prompt |
| `GET`  | `/api/public/annotation-queues` | Bearer | List annotation queues |
| `POST` | `/api/public/annotation-queues` | Bearer | Create annotation queue |
| `GET`  | `/api/public/annotation-queues/:queueId/items` | Bearer | List queue items |
| `POST` | `/api/public/annotation-queues/:queueId/items/claim` | Bearer+Session | Claim next pending item |
| `PATCH`| `/api/public/annotation-queues/:queueId/items/:itemId` | Bearer+Session | Update item status (skip/complete) |

### 1.3 Internal tRPC Procedures (Web App Only)

The web app uses a typed tRPC router mounted at `/api/trpc`. All procedures are session-scoped.

#### Traces Router (`traces.*`)
| Procedure | Input | Output |
|---|---|---|
| `traces.list` | `{ projectId, page, pageSize, filter: TraceFilter }` | `{ data: TraceRow[], total: number }` |
| `traces.getById` | `{ projectId, traceId }` | `{ trace: TraceDetail, spans: Span[] }` |
| `traces.getSpanTree` | `{ projectId, traceId }` | `{ root: SpanNode }` (recursive tree) |
| `traces.getMetrics` | `{ projectId, filter, groupBy, interval }` | `{ series: MetricSeries[] }` |

#### Sessions Router (`sessions.*`)
| Procedure | Input | Output |
|---|---|---|
| `sessions.list` | `{ projectId, page, pageSize, filter: SessionFilter }` | `{ data: SessionRow[], total: number }` |
| `sessions.getById` | `{ projectId, sessionId }` | `{ session: SessionDetail, traces: TraceRow[] }` |

#### Analytics Router (`analytics.*`)
| Procedure | Input | Output |
|---|---|---|
| `analytics.costTimeseries` | `{ projectId, from, to, interval, groupBy: 'model'\|'user'\|'environment' }` | `MetricSeries[]` |
| `analytics.latencyTimeseries` | `{ projectId, from, to, interval, percentile: 50\|75\|95\|99 }` | `MetricSeries[]` |
| `analytics.tokenUsage` | `{ projectId, from, to, groupBy }` | `MetricSeries[]` |
| `analytics.errorRate` | `{ projectId, from, to, interval }` | `MetricSeries[]` |
| `analytics.topModels` | `{ projectId, from, to, limit }` | `{ model: string, cost_usd: number, calls: number }[]` |

#### Evaluations Router (`evals.*`)
| Procedure | Input | Output |
|---|---|---|
| `evals.listRules` | `{ projectId }` | `EvaluationRule[]` |
| `evals.createRule` | `{ projectId, rule: EvaluationRuleInput }` | `EvaluationRule` |
| `evals.listEvaluators` | `{ projectId }` | `Evaluator[]` |
| `evals.createEvaluator` | `{ projectId, evaluator: EvaluatorInput }` | `Evaluator` |
| `evals.getExecutions` | `{ projectId, page, pageSize, filter }` | `{ data: EvalJobExecution[], total: number }` |
| `evals.getRunComparison` | `{ projectId, runIds: string[] }` | `ComparisonMatrix` |

#### Prompts Router (`prompts.*`)
| Procedure | Input | Output |
|---|---|---|
| `prompts.list` | `{ projectId, page, pageSize }` | `PromptVersion[]` |
| `prompts.getByName` | `{ projectId, name, version?: number }` | `PromptVersion` |
| `prompts.create` | `{ projectId, prompt: PromptInput }` | `PromptVersion` |
| `prompts.runPlayground` | `{ projectId, promptId, variables, model, modelParams }` | `{ output: string, usage: TokenUsage, traceId: string }` |

### 1.4 Common Pagination Contract

All list endpoints and tRPC procedures use cursor + offset-limit pagination:

```typescript
// Request query params (REST) or input (tRPC)
{
  page:     number  // 1-indexed, default 1
  pageSize: number  // default 50, max 200
  orderBy?: string  // field name, default "created_at"
  order?:   "asc" | "desc"  // default "desc"
}

// Response envelope
{
  data:     T[]
  total:    number      // total matching rows (for pagination UI)
  page:     number
  pageSize: number
}
```

### 1.5 Filter Contracts

#### TraceFilter
```typescript
{
  search?:       string    // full-text search on trace name, user_id, session_id
  userId?:       string
  sessionId?:    string
  environment?:  string
  tags?:         string[]
  from?:         string    // ISO 8601
  to?:           string    // ISO 8601
  minLatencyMs?: number
  maxLatencyMs?: number
  hasErrors?:    boolean
  scoreNames?:   string[]  // filter traces that have scores with these names
  scoreRange?:   { name: string; min: number; max: number }
}
```

#### SessionFilter
```typescript
{
  search?:    string
  userId?:    string
  from?:      string
  to?:        string
  hasErrors?: boolean
}
```

---

## 2. Frontend Information Architecture (IA)

### 2.1 URL Structure (Next.js App Router)
```
/                                       → Redirect to /projects
/projects                               → Project list
/projects/[projectId]/                  → Project dashboard (cost/latency overview)
/projects/[projectId]/traces            → Trace list
/projects/[projectId]/traces/compare    → Side-by-side two-trace comparison (Phoenix parity)
/projects/[projectId]/traces/[traceId]  → Trace waterfall detail
/projects/[projectId]/spans             → Flat filterable spans/observations table
/projects/[projectId]/sessions          → Session list
/projects/[projectId]/sessions/[sessionId] → Session thread view
/projects/[projectId]/users             → Per-user cost/session table
/projects/[projectId]/users/[userId]    → Per-user trace & cost drilldown
/projects/[projectId]/analytics         → Analytics dashboard
/projects/[projectId]/scores            → Score distribution & judge calibration
/projects/[projectId]/evals             → Evaluation rules list
/projects/[projectId]/evals/[ruleId]    → Eval rule detail + execution history
/projects/[projectId]/datasets          → Dataset list
/projects/[projectId]/datasets/[datasetId]            → Dataset items
/projects/[projectId]/datasets/[datasetId]/versions   → Dataset revision history
/projects/[projectId]/datasets/[datasetId]/compare    → Side-by-side experiment matrix & charts
/projects/[projectId]/datasets/[datasetId]/runs       → Experiment runs list
/projects/[projectId]/datasets/[datasetId]/runs/[runId] → Run comparison detail
/projects/[projectId]/prompts           → Prompt registry list
/projects/[projectId]/prompts/[promptName] → Prompt version history
/projects/[projectId]/playground        → Interactive prompt playground
/projects/[projectId]/playground/spans/[spanId] → Direct trace-to-playground replay link
/projects/[projectId]/models            → Configurable model pricing editor
/projects/[projectId]/annotation-queues → Annotation queue list
/projects/[projectId]/annotation-queues/[queueId] → Annotation labeling UI
/projects/[projectId]/settings/providers → LLM connections (OpenAI, Anthropic, Ollama)
/settings                               → User + org settings
/settings/api-keys                      → API key management
/redirects/traces/[traceOtelId]         → Direct OTel trace ID redirect (SDK deep links)
```

---

## 3. Core UI Views & Data Queries

### 3.1 Trace Waterfall / Split-Pane Tree & Flamegraph Inspector

**Layout:** Split pane — left: collapsible span tree; right: selected span detail panel.

**Data source:** `traces.getSpanTree` → renders recursive `SpanNode` tree.

**SpanNode shape:**
```typescript
{
  spanId:       string
  parentSpanId: string | null
  name:         string
  kind:         "SERVER" | "CLIENT" | "PRODUCER" | "CONSUMER" | "INTERNAL"
  startTimeUnixNano: bigint
  endTimeUnixNano:   bigint
  durationMs:   number
  statusCode:   "OK" | "ERROR" | "UNSET"
  model?:       string
  inputTokens?: number
  outputTokens?: number
  costUsd?:     number
  attributes:   Record<string, string | number | boolean>
  scores:       Score[]          // scores attached to this span
  mediaKeys:    { input?: string; output?: string }  // pre-signed URL triggers
  children:     SpanNode[]
}
```

**Flamegraph:** Horizontal bar per span, proportional to `durationMs`, colour-coded by `kind`. Hovering shows tooltip with `name`, duration, tokens, cost.

**Span Detail Panel tabs:**
1. `Input / Output` — rendered Markdown or JSON viewer; large blobs fetched via pre-signed MinIO URL.
2. `Attributes` — key-value table of OTLP attributes.
3. `Scores` — list of `Score` records for this span with `source` badge.
4. `Feedback` — `POST /api/public/scores` form for user thumbs-up/down + comment.

**Keyboard shortcuts:** `j/k` = navigate spans; `Enter` = expand/collapse; `Escape` = close panel.

### 3.2 Session Thread View

**Purpose:** Chronological multi-turn conversation view, stitching all traces sharing a `sessionId`.

**Layout:** Chat-style vertical timeline. Each trace = one "turn" (user message → assistant response). Within a turn, root-level LLM spans render as assistant messages; tool calls rendered as collapsible cards.

**Data query:** `sessions.getById` → sorted traces by `start_time` → for each trace, root LLM span `input`/`output`.

**Filtering sidebar:** Filter by `environment`, date range, user.

**Session summary bar:** Total cost, total tokens, turn count, duration span.

### 3.3 Cost / Latency / Token Analytics Dashboard

**Layout:** 4 KPI cards (top) → 3 time-series charts (middle) → 2 breakdown tables (bottom).

**KPI Cards:**
| Card | Metric | Query |
|---|---|---|
| Total Cost | `SUM(cost_usd)` in window | `analytics.costTimeseries` |
| Total Tokens | `SUM(total_tokens)` | `analytics.tokenUsage` |
| P95 Latency | 95th percentile `duration_ms` | `analytics.latencyTimeseries { percentile: 95 }` |
| Error Rate | `countIf(status_code='ERROR') / count()` | `analytics.errorRate` |

**Time-Series Charts** (ECharts / Recharts):
1. **Cost over time** — line chart; `groupBy = model` toggle.
2. **Token usage** — stacked bar (input vs output tokens); `groupBy = model | environment`.
3. **Latency percentiles** — multi-line (P50, P95, P99).

**Breakdown Tables** (TanStack Table):
1. **Top models** — model, calls, avg latency, total tokens, total cost.
2. **Top users** — userId, sessions, traces, total cost.

**Filter bar:** date range picker, environment multi-select, model multi-select.

**Data granularity:** 1-minute, 1-hour, 1-day intervals. ClickHouse query uses `toStartOfInterval(start_time, INTERVAL 1 HOUR)`.

### 3.4 Dataset & Experiment Comparison Matrix

**Layout:** Left sidebar = dataset item list → main area = run comparison grid.

**Run comparison grid (TanStack Table):**
- Rows = `DatasetItem` (input preview truncated to 120 chars)
- Columns = one per `DatasetRun` (run name, created_at)
- Cell content = aggregated score badge + status icon (pass/fail/pending)
- Column header = run-level `pass@1`, `pass@3`, `pass^3` aggregate scores

**Detail drawer:** Clicking a cell opens a drawer showing:
- Full `input` / `expected_output` / actual `output` (from linked trace span)
- All `Score` records for that `DatasetRunItem`

**Run diff view:** Selecting 2 runs shows side-by-side diff of outputs for each item (unified diff viewer).

**Data query:**
1. `evals.getRunComparison({ projectId, runIds })` → server-side JOIN of `dataset_run_items` + `scores` from ClickHouse → returns `ComparisonMatrix`.

```typescript
ComparisonMatrix {
  runs:  DatasetRun[]
  items: {
    datasetItemId: string
    input:         unknown
    expectedOutput: unknown
    results: {
      [runId: string]: {
        output:   unknown
        scores:   Score[]
        traceId:  string
        statusCode: string
      }
    }
  }[]
  aggregates: {
    [runId: string]: {
      passAt1:  number
      passAt3:  number
      passPow3: number
    }
  }
}
```

### 3.5 Prompt Registry & Interactive Playground

**Registry list:** Name, latest version number, created/updated, labels/tags.

**Version history:** Timeline of versions; diff viewer between any two versions.

**Playground (`/projects/[projectId]/playground`):**

**Left panel:** Prompt template editor (CodeMirror); variable injection sidebar; model selector dropdown (grouped by provider: OpenAI, Anthropic, Ollama); model params (temperature 0–2, max_tokens, top_p, stop sequences).

**Right panel:** Output viewer (Markdown rendered); token usage; cost estimate; latency.

**Run button:** Calls `prompts.runPlayground` → fires real LLM call via worker → response streamed back via SSE (`/api/playground/stream`).

**Save to dataset:** Button to save current input/output pair as `DatasetItem`.

**Comparison mode:** Run same prompt against multiple models side-by-side (up to 4 columns).

**Data flow:**
```
User clicks Run
→ POST /api/trpc/prompts.runPlayground
  → Worker picks up job from BullMQ
  → Calls LLM provider API
  → Records trace via internal OTLP ingestion
  → Returns { output, usage, traceId }
→ Playground links to trace in Trace Waterfall
```

### 3.6 Human Annotation Queue UI

**Layout:** Two-column: left = queue item list (filterable, paginated); right = annotation workspace.

**Annotation workspace:**
1. **Claim button** — `POST /api/public/annotation-queues/{queueId}/items/claim`; starts 10-min countdown timer.
2. **Context panel** — renders `input` and `output` from linked trace span (Markdown).
3. **Score form** — dynamically rendered from `queue.score_config`:
   - `numeric`: slider or number input (range min–max)
   - `categorical`: button group (one per category)
   - `boolean`: two-button pass/fail (keyboard: `y` / `n`)
4. **Comment field** — optional free-text.
5. **Submit** (`Enter`) → `POST /api/public/scores` with `source=ANNOTATION`.
6. **Skip** (`s`) → `PATCH` item status to `skipped`.
7. **Next item** loads automatically after submit/skip.

**Queue management (admin):**
- Create/edit queue with score dimension configuration.
- Assign traces to queue via Batch Action from Trace list (multi-select → "Add to annotation queue").
- Queue stats: pending / active (claimed) / completed / skipped counts.

**Export:**
- `GET /api/public/annotation-queues/{queueId}/items?status=completed&format=jsonl`
- Returns JSONL: `{ input, output, expected_output, scores: Score[], metadata }` per line.

---

## 4. Shared UI Components

| Component | Library | Usage |
|---|---|---|
| Data tables | TanStack Table v8 | All list views; virtual scroll for 10 k+ rows |
| Charts | Recharts or ECharts | Analytics dashboard time-series |
| Code/JSON viewer | CodeMirror 6 | Span input/output, prompt editor |
| Diff viewer | `react-diff-viewer-continued` | Run comparison, prompt version diff |
| Date range picker | `react-day-picker` | Analytics filter bar |
| Toast notifications | `sonner` | Mutation feedback |
| Command palette | `cmdk` | Global search (traces, sessions, prompts) |
| Keyboard shortcuts | Custom hook | Annotator, trace navigator |

---

## 5. Authentication & Authorization

| Role | Permissions |
|---|---|
| `OWNER` | Full access + billing + member management |
| `ADMIN` | Full project access; no billing |
| `MEMBER` | Read + create traces/scores/prompts; cannot delete or manage eval rules |
| `VIEWER` | Read-only access to traces, analytics, datasets |

Row-level security enforced at API layer: every query includes `WHERE project_id = :projectId AND org_id = :orgId`.

---

## 6. Contract Requests for Orchestrator

> The following are needed in `docs/contracts/postgres.sql`:

- `api_keys` table: `(id UUID PK, project_id TEXT, org_id TEXT, hashed_key TEXT UNIQUE, name TEXT, last_used_at TIMESTAMPTZ, created_at TIMESTAMPTZ, expires_at TIMESTAMPTZ NULL)`
- `projects` table: `(id UUID PK, org_id TEXT, name TEXT, high_throughput BOOLEAN DEFAULT false, created_at TIMESTAMPTZ)`
- `organizations` table: `(id UUID PK, name TEXT, plan TEXT, created_at TIMESTAMPTZ)`
- `users` table: `(id UUID PK, email TEXT UNIQUE, name TEXT, created_at TIMESTAMPTZ)`
- `memberships` table: `(id UUID PK, user_id UUID, org_id TEXT, role TEXT CHECK (role IN ('OWNER','ADMIN','MEMBER','VIEWER')), created_at TIMESTAMPTZ)`

> The following ClickHouse views are needed for analytics queries (in `docs/contracts/clickhouse.sql`):

- Materialized view `mv_spans_hourly`: `(project_id, model, environment, hour, sum_cost_usd, sum_input_tokens, sum_output_tokens, count_spans, count_errors, p50_duration_ms, p95_duration_ms, p99_duration_ms)`
- Materialized view `mv_spans_daily`: same dimensions, day granularity.
