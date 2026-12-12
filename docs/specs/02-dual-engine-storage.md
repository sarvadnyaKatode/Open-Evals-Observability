# Spec 02: Dual-Engine Storage Architecture

**Status:** `Verified`  
**Clean-Room Architectural References:** Langfuse (PostgreSQL + ClickHouse `ReplacingMergeTree`), Arize Phoenix (relational span/dataset/experiment modeling & SQLite fallback), Comet Opik (high-throughput OLAP telemetry).  
**Executable Contracts:**
- `docs/contracts/postgres.sql` (OLTP DDL)
- `docs/contracts/clickhouse.sql` (OLAP DDL)
- `docs/contracts/normalized-span.expected.json` (Golden normalized row shapes)

---

## 1. OLTP vs. OLAP Separation Boundary

REA OEA strictly separates low-volume, strongly consistent relational metadata (**PostgreSQL**) from high-throughput, append-heavy telemetry and evaluation records (**ClickHouse**).

| Engine | Role | Entities Stored | Consistency & Access Pattern |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16 (OLTP)** | Transactional source of truth | `organizations`, `users`, `organization_memberships`, `projects`, `api_keys`, `llm_connections`, `model_pricing`, `prompts`, `datasets`, `dataset_items`, `experiments`, `evaluators`, `eval_rules`, `eval_executions`, `annotation_queues`, `annotation_queue_items`, `media_objects` | ACID transactions, foreign keys, RBAC, low-latency point lookups (`project_id` scoped) |
| **ClickHouse (OLAP)** | High-throughput telemetry & analytics | `traces`, `spans`, `scores`, `experiment_run_items`, `daily_usage_cost` (materialized rollup) | Async batch inserts via BullMQ worker, columnar compression (`ZSTD(3)`), fast time-range/aggregation queries |
| **MinIO / S3 (Blob)** | Raw & multi-modal offload | Raw OTLP ingestion payloads (`raw/{project_id}/{date}/{batch_id}.json`), large images/audio/documents referenced by `media_objects` | Immutable object writes on ingestion; hydrated asynchronously by worker or signed URLs in UI |

### Cross-Engine Join Invariant
- ClickHouse tables **never** hold foreign-key constraints to PostgreSQL; they carry denormalized `project_id` (plus `dataset_id`, `experiment_id`, `prompt_name`, `prompt_version` where needed) so OLAP queries execute without cross-database joins.
- Every query against both PostgreSQL and ClickHouse **must** filter by `project_id` first to enforce strict multi-tenant isolation.

---

## 2. PostgreSQL (OLTP) Design Highlights

Exact executable DDL lives in `docs/contracts/postgres.sql`. Key architectural contracts:

1. **Multi-Tenant Hierarchy & API Keys:**
   - `organizations` -> `projects` -> `api_keys`.
   - API keys use human-identifiable prefixes: public key `pk-rea-<24-hex>` and secret key `sk-rea-<32-hex>`.
   - Secret keys are **never** stored in plaintext. Store `secret_key_sha256` (indexed for constant-time fast lookup on the OTLP hot path, cached in Redis with 60s TTL) plus `display_secret_key` (e.g., `sk-rea-...9f2a`).
2. **Configurable Model Pricing (`model_pricing`):**
   - Supports global defaults (`project_id IS NULL`) and project overrides (`project_id = <id>`).
   - Matches incoming `model_name` via `match_pattern` (PostgreSQL/JS regex) ordered by `project_id NULLS LAST, priority ASC, effective_from DESC`.
   - Stores `input_cost_per_token`, `output_cost_per_token`, `cache_read_cost_per_token`, and `cache_write_cost_per_token` as `NUMERIC(18, 12)` in USD.
3. **Immutable Prompt Versioning (`prompts`):**
   - Unique on `(project_id, name, version)`.
   - `labels TEXT[]` (e.g., `{'production'}`, `{'staging'}`) are atomically moved between versions within a single PostgreSQL transaction so a label points to at most one version per `(project_id, name)`.
4. **Datasets, Offline Experiments & Online Eval Rules:**
   - `datasets` -> `dataset_items` (`input JSONB`, `expected_output JSONB`, `metadata JSONB`, `status: ACTIVE | ARCHIVED`, optional `source_trace_id`/`source_span_id`).
   - `experiments` tracks versioned runs (`dataset_id`, `name`, `repetitions` for `pass@k` / `pass^k`, `metadata JSONB`).
   - `evaluators` (`LLM_JUDGE | CODE | REGEX | JSON_SCHEMA`) and `eval_rules` (sampling ratio `0.0000..1.0000`, filter JSON predicates, delay ms, active status).
5. **Human Annotation Queues:**
   - `annotation_queues` + `annotation_queue_items` with optimistic locking (`locked_by_user_id`, `locked_at`) so concurrent annotators never label the same trace/span simultaneously.

---

## 3. ClickHouse (OLAP) Design Highlights

Exact executable DDL lives in `docs/contracts/clickhouse.sql`. Key architectural contracts:

1. **Asynchronous Upserts via `ReplacingMergeTree(event_ts, is_deleted)`:**
   - OTLP spans frequently arrive out of order or receive late updates (e.g., trace metadata enriched after child spans arrive, or soft deletes).
   - Every core OLAP table (`traces`, `spans`, `scores`, `experiment_run_items`) includes `event_ts DateTime64(3)` and `is_deleted UInt8 DEFAULT 0`.
   - Workers perform **append-only batch inserts** with a monotonically advancing `event_ts`. ClickHouse merges duplicates asynchronously in the background.
   - All read queries use `FINAL` (or `argMax(..., event_ts)` grouped by `(project_id, id)`) and filter `WHERE is_deleted = 0`.
2. **Partitioning & Primary Keys:**
   - Partitioned monthly by `toYYYYMM(timestamp)` / `toYYYYMM(start_time)` for fast TTL retention drops.
   - `traces`: `ORDER BY (project_id, toDate(timestamp), id)` with bloom filter indexes on `id`, `session_id`, `user_id`, and `mapKeys(metadata)`.
   - `spans`: `ORDER BY (project_id, toDate(start_time), trace_id, id)` so fetching an entire trace waterfall (`WHERE project_id = ? AND trace_id = ?`) hits a contiguous granule range.
   - `scores`: `ORDER BY (project_id, toDate(timestamp), name, id)` with bloom filter index on `(project_id, trace_id, span_id)`.
3. **Storage & Precision:**
   - Large JSON text columns (`input`, `output`, `attributes`) use `CODEC(ZSTD(3))`.
   - Token counts use `UInt64` + `usage_details Map(LowCardinality(String), UInt64)` for extensible provider metrics (cached tokens, reasoning tokens).
   - USD costs use `Decimal64(12)` + `cost_details Map(LowCardinality(String), Decimal64(12))` to avoid floating-point drift in cost dashboards.
4. **Materialized Analytics Rollups:**
   - `mv_daily_usage_cost` feeds `daily_usage_cost` (`SummingMergeTree`) keyed by `(project_id, day, model_name, span_type)` for sub-50ms Cost/Latency/Token Dashboard queries.

---

## 4. Lightweight Local Development Profile (SQLite + DuckDB)

For single-node local development or CI without Dockerized Postgres/ClickHouse:

| Production Component | Lightweight Local Equivalent | Compatibility Notes |
| :--- | :--- | :--- |
| PostgreSQL 16 | **SQLite 3** (WAL mode) | `JSONB` maps to `TEXT` JSON; `TEXT[]` maps to JSON array strings; `NUMERIC(18,12)` maps to `REAL` or string-encoded decimal via Drizzle/Prisma adapter. |
| ClickHouse | **DuckDB** (embedded `.duckdb` file) | Uses identical column names as `clickhouse.sql`; deduplication on reads uses `QUALIFY row_number() OVER (PARTITION BY project_id, id ORDER BY event_ts DESC) = 1` instead of `ReplacingMergeTree FINAL`. |
| MinIO / S3 | Local filesystem (`.rea-data/blobs/`) | Same `StorageAdapter` interface (`putObject`, `getObject`, `deleteObject`). |
| Redis / BullMQ | In-process async FIFO queue | Same `QueueAdapter` interface; zero external daemon required for unit/CI runs. |

> **Default Mode:** `docker-compose.yml` (M0) boots the full **PostgreSQL + ClickHouse + Redis + MinIO** stack locally; the SQLite + DuckDB profile is an optional `REA_STORAGE_PROFILE=lite` adapter for fast unit tests.
