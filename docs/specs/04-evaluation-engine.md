# Spec 04: Evaluation Engine (Offline Experiments + Online Production Evals)

**Status:** `Draft — CMD-001`
**Authored By:** Agent B (Parallel Builder)
**Primary References Analysed:** `./refs/phoenix` (evals/pxi, evals/harbor, js/app/src/components/evaluators), `./refs/langfuse` (packages/shared/src/server/queues.ts, worker/src/features/)
**Related Contracts:** `docs/contracts/postgres.sql`, `docs/contracts/clickhouse.sql`

---

## 1. Overview

The Evaluation Engine has two orthogonal execution modes:

| Mode | Trigger | Latency Target | Storage |
|---|---|---|---|
| **Offline** | User-initiated experiment run against a frozen dataset | Minutes–hours | Postgres (metadata) + ClickHouse (scores) |
| **Online** | Automated sampling of live production traces | Seconds–minutes | ClickHouse (scores) + Postgres (jobs) |

Both modes produce `Score` records that are stored uniformly and surfaced in the UI.

---

## 2. Data Model: Datasets & Experiments

### 2.1 Dataset
A named, versioned collection of evaluation items tied to a project.

```
Dataset {
  id:          UUID (PK)
  project_id:  TEXT NOT NULL
  name:        TEXT NOT NULL
  description: TEXT
  metadata:    JSONB                  // arbitrary key-value
  created_at:  TIMESTAMPTZ DEFAULT now()
  updated_at:  TIMESTAMPTZ DEFAULT now()
}
```

### 2.2 DatasetItem
One evaluation example within a dataset.

```
DatasetItem {
  id:              UUID (PK)
  dataset_id:      UUID REFERENCES Dataset(id) ON DELETE CASCADE
  project_id:      TEXT NOT NULL
  input:           JSONB NOT NULL     // the prompt / query to send
  expected_output: JSONB              // ground-truth label or reference answer
  metadata:        JSONB              // tags, source, difficulty, etc.
  source_trace_id: TEXT               // optional: trace that seeded this item
  source_span_id:  TEXT
  created_at:      TIMESTAMPTZ DEFAULT now()
  valid_from:      TIMESTAMPTZ        // dataset versioning: item active from this timestamp
  valid_to:        TIMESTAMPTZ        // null = current; set when superseded
}
```

### 2.3 DatasetRun (Experiment)
A single versioned execution of a model/prompt against a dataset.

```
DatasetRun {
  id:          UUID (PK)
  dataset_id:  UUID REFERENCES Dataset(id)
  project_id:  TEXT NOT NULL
  name:        TEXT NOT NULL          // e.g. "gpt-4o-mini v3 prompt"
  description: TEXT
  metadata:    JSONB                  // model, temperature, prompt version, etc.
  created_at:  TIMESTAMPTZ DEFAULT now()
}
```

### 2.4 DatasetRunItem
Links one `DatasetItem` to one generated `Trace` (or `Span`) in a run.

```
DatasetRunItem {
  id:             UUID (PK)
  dataset_run_id: UUID REFERENCES DatasetRun(id) ON DELETE CASCADE
  dataset_item_id:UUID REFERENCES DatasetItem(id)
  project_id:     TEXT NOT NULL
  trace_id:       TEXT NOT NULL       // ClickHouse trace pointer
  observation_id: TEXT                // optional: specific span
  created_at:     TIMESTAMPTZ DEFAULT now()
}
```

### 2.5 Experiment Trigger (Queue)
When a user clicks "Run Experiment", the web API publishes:
```
ExperimentCreateEvent {
  projectId:   string
  datasetId:   string
  runId:       string
  description: string | undefined
}
```
→ `experiment-create-queue` → worker bootstraps `DatasetRunItem` rows and schedules eval execution jobs.

---

## 3. Data Model: Scores

A `Score` is the atomic evaluation result. All evaluators (LLM-judge, code, human annotation) write the same record shape.

### 3.1 Score (ClickHouse — high-volume writes, analytical reads)
```
scores (ClickHouse)
  id               String                  UUIDv4
  project_id       LowCardinality(String)
  trace_id         String
  observation_id   Nullable(String)        // null = trace-level score
  dataset_run_id   Nullable(String)        // set for offline experiment scores
  name             LowCardinality(String)  // evaluator name / metric name
  source           Enum8('API'=1, 'EVAL'=2, 'ANNOTATION'=3)
  value            Nullable(Float64)       // numeric score (0.0–1.0 or raw)
  string_value     Nullable(String)        // categorical label
  boolean_value    Nullable(UInt8)         // 0 or 1 for pass/fail
  comment          Nullable(String)        // human annotation comment
  evaluator_id     Nullable(String)        // references EvaluationRule
  job_execution_id Nullable(String)        // references eval_job_executions
  created_at       DateTime DEFAULT now()
```

### 3.2 Score Sources
| `source` | Producer |
|---|---|
| `API` | External system or SDK (`POST /api/public/scores`) |
| `EVAL` | Automated evaluator (LLM-as-judge, code/regex evaluator) |
| `ANNOTATION` | Human annotator via Annotation Queue UI |

---

## 4. Evaluation Rules (Online Trigger Configuration)

An `EvaluationRule` (stored in Postgres) defines *when* to evaluate and *which evaluator* to run.

```
EvaluationRule {
  id:               UUID (PK)
  project_id:       TEXT NOT NULL
  evaluator_id:     UUID REFERENCES Evaluator(id)
  name:             TEXT NOT NULL
  target_object:    ENUM ('trace' | 'observation' | 'dataset_run_item')
  sampling_rate:    FLOAT8 CHECK (sampling_rate BETWEEN 0 AND 1)  // 0.01 = 1%
  filter_tags:      TEXT[]             // only evaluate spans with ALL listed tags
  filter_error:     BOOLEAN            // true = always evaluate error spans
  filter_negative_feedback: BOOLEAN    // true = always evaluate when user thumbs-down
  filter_latency_ms_min: INT           // only evaluate spans slower than this
  is_active:        BOOLEAN DEFAULT true
  created_at:       TIMESTAMPTZ DEFAULT now()
  updated_at:       TIMESTAMPTZ DEFAULT now()
}
```

**Sampling logic (evaluated at trace-upsert time):**
1. If `filter_error = true` AND span has `status_code = ERROR` → always sample.
2. If `filter_negative_feedback = true` AND trace has user score < 0 → always sample.
3. If `filter_tags` non-empty AND span has ALL tags → check `sampling_rate`.
4. If `filter_latency_ms_min` set AND `duration_ms > threshold` → always sample.
5. Otherwise → random uniform sample at `sampling_rate` (default 1–5% baseline, 100% for errors/negatives).

### 4.1 EvalJobExecution
One concrete execution of an `EvaluationRule` against one trace/span.

```
EvalJobExecution {
  id:                  UUID (PK)
  project_id:          TEXT NOT NULL
  evaluation_rule_id:  UUID REFERENCES EvaluationRule(id)
  evaluator_id:        UUID REFERENCES Evaluator(id)
  trace_id:            TEXT
  observation_id:      TEXT
  dataset_run_item_id: UUID
  status:              ENUM ('scheduled' | 'running' | 'completed' | 'failed' | 'cancelled')
  started_at:          TIMESTAMPTZ
  completed_at:        TIMESTAMPTZ
  error_message:       TEXT
  score_id:            TEXT           // ClickHouse score written on success
  created_at:          TIMESTAMPTZ DEFAULT now()
}
```

---

## 5. Evaluator Registry

An `Evaluator` defines the judge configuration. Multiple `EvaluationRule`s can reference one evaluator.

```
Evaluator {
  id:            UUID (PK)
  project_id:    TEXT NOT NULL
  name:          TEXT NOT NULL
  kind:          ENUM ('llm-as-judge' | 'code' | 'regex' | 'contains' | 'json-distance' | 'levenshtein' | 'exact-match')
  model:         TEXT               // for llm-as-judge: "gpt-4o", "claude-sonnet-4-5", "ollama/llama3"
  model_provider:TEXT               // "openai" | "anthropic" | "ollama"
  prompt_template: TEXT             // Jinja2/Handlebars template; variables: {{input}}, {{output}}, {{expected}}
  output_schema:   JSONB            // JSON Schema defining score fields to extract
  variable_mapping: JSONB           // maps template vars to trace attributes
  config:          JSONB            // evaluator-specific config (e.g. regex pattern, json path, threshold)
  created_at:      TIMESTAMPTZ DEFAULT now()
  updated_at:      TIMESTAMPTZ DEFAULT now()
}
```

### 5.1 Evaluator Kinds

#### LLM-as-Judge
- Renders `prompt_template` with trace `input`/`output`/`expected_output`.
- Calls the configured `model` via provider API (OpenAI, Anthropic, Ollama).
- **Rate limiting**: global semaphore per model provider; configurable via env (`LLM_JUDGE_CONCURRENCY_OPENAI=10`, `_ANTHROPIC=5`, `_OLLAMA=20`).
- Extracts score from JSON response according to `output_schema`.
- Transcript variant: stores full trace conversation as S3 object; passes `transcriptS3Path` in job payload.

#### Code Evaluator (Sandboxed)
- Runs user-provided Python or JavaScript snippet in a **sandboxed subprocess** (no network, no filesystem writes, 5-second CPU timeout).
- Receives `{ input, output, expected_output, metadata }` as JSON stdin.
- Emits `{ score: number, label?: string, passed?: boolean }` on stdout.
- Sandbox isolation: container-level seccomp + no-new-privileges.

#### Deterministic Evaluators (no LLM call)
| Kind | Logic |
|---|---|
| `regex` | `passed = regex.test(output)` |
| `contains` | `passed = output.includes(expected)` |
| `exact-match` | `passed = output.trim() === expected.trim()` |
| `levenshtein` | `score = 1 - (levenshtein(output, expected) / max(len(output), len(expected)))` |
| `json-distance` | Recursive field-level comparison; `score = matching_keys / total_keys` |

---

## 6. Metric Aggregation: pass@k and pass^k

Applied to `DatasetRun` results after all `DatasetRunItem` evals complete.

### 6.1 pass@k (Any-Pass)
Probability that at least one of `k` independent samples passes.

```
pass@k = 1 - C(n - c, k) / C(n, k)

where:
  n = total samples for the item
  c = number of passing samples
  k = target k
```

### 6.2 pass^k (All-Pass)
Probability that all `k` samples pass (strict correctness).

```
pass^k = (c / n)^k
```

### 6.3 Aggregation Pipeline
1. After `ExperimentCreate` worker completes all items, write per-item scores to ClickHouse.
2. Aggregate query on ClickHouse: `SELECT dataset_item_id, countIf(boolean_value=1) AS c, count() AS n, name FROM scores WHERE dataset_run_id = ? GROUP BY dataset_item_id, name`.
3. Compute `pass@k`, `pass^k` in application layer; store aggregated `DatasetRunMetric` in Postgres.
4. Expose via `GET /api/public/datasets/{datasetId}/runs/{runId}/metrics`.

---

## 7. Human Annotation Queues

### 7.1 AnnotationQueue
```
AnnotationQueue {
  id:          UUID (PK)
  project_id:  TEXT NOT NULL
  name:        TEXT NOT NULL
  description: TEXT
  score_config: JSONB        // list of score dimensions: [{ name, type: "numeric"|"categorical"|"boolean", range?, categories? }]
  created_at:  TIMESTAMPTZ DEFAULT now()
}
```

### 7.2 AnnotationQueueItem
```
AnnotationQueueItem {
  id:                   UUID (PK)
  queue_id:             UUID REFERENCES AnnotationQueue(id) ON DELETE CASCADE
  project_id:           TEXT NOT NULL
  trace_id:             TEXT NOT NULL
  observation_id:       TEXT
  status:               ENUM ('pending' | 'active' | 'completed' | 'skipped')
  assigned_to_user_id:  TEXT
  claimed_at:           TIMESTAMPTZ        // lock expiry at claimed_at + 10 min
  completed_at:         TIMESTAMPTZ
  created_at:           TIMESTAMPTZ DEFAULT now()
}
```

### 7.3 Annotation Workflow
1. **Populate queue** via Batch Action (`trace-add-to-annotation-queue`, `observation-add-to-annotation-queue`, `session-add-to-annotation-queue`) — pushes `AnnotationQueueItem` rows.
2. **Claim item** — annotator hits `POST /api/public/annotation-queues/{queueId}/items/claim`; server sets `status = active`, `assigned_to_user_id`, `claimed_at`. Claim TTL = 10 minutes.
3. **Submit annotation** — `POST /api/public/scores` with `source = ANNOTATION`, `queue_item_id` → writes Score to ClickHouse, sets item `status = completed`.
4. **Skip item** — `PATCH /api/public/annotation-queues/{queueId}/items/{itemId}` `{ status: "skipped" }`.
5. **Keyboard shortcuts**: annotators use `1–5` for numeric, letter keys for categorical, `y/n` for boolean, `→` for next item, `s` for skip.
6. **Export** — `GET /api/public/annotation-queues/{queueId}/items?status=completed` → JSONL download for LLM-judge few-shot calibration.

---

## 8. Queue Integration

| Trigger | Queue Published | Consumer |
|---|---|---|
| Trace ingested (`trace-upsert`) | `create-eval-queue` | Scheduler: creates `eval-execution-queue` jobs per active rule |
| `DatasetRunItem` created | `dataset-run-item-upsert-queue` | Links item → spawns eval job |
| Eval job scheduled | `evaluation-execution-queue` / `secondary-*` | Dispatcher: hydrates job, routes to `llm-as-a-judge-queue` or `code-eval-queue` |
| LLM-as-judge ready | `llm-as-a-judge-execution-queue` | Executor: calls LLM API, writes Score |
| Code eval ready | `code-eval-execution-queue` | Executor: runs sandbox, writes Score |

---

## 9. Contract Requests for Orchestrator

> The following must be reflected in `docs/contracts/postgres.sql`:

**New tables needed:**
- `datasets` — per §2.1
- `dataset_items` — per §2.2 (with `valid_from`, `valid_to` versioning columns)
- `dataset_runs` — per §2.3
- `dataset_run_items` — per §2.4 (FK to `traces` via `trace_id` TEXT, not UUID FK)
- `evaluators` — per §5 (kind ENUM, model, prompt_template, output_schema JSONB, variable_mapping JSONB, config JSONB)
- `evaluation_rules` — per §4 (sampling_rate, filter_tags TEXT[], filter_error BOOL, etc.)
- `eval_job_executions` — per §4.1
- `annotation_queues` — per §7.1
- `annotation_queue_items` — per §7.2 (claimed_at + 10-min TTL logic enforced at app layer)
- `dataset_run_metrics` — `(id, dataset_run_id, name, pass_at_k FLOAT8, pass_pow_k FLOAT8, k INT, created_at)`

> **ClickHouse `scores` table** — per §3.1. Add columns:
- `dataset_run_id Nullable(String)` for offline experiment linkage
- `queue_item_id Nullable(String)` for annotation queue linkage
