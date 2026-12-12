-- =============================================================================
-- REA OEA — ClickHouse OLAP Contract DDL
-- Source of Truth for Modules 1, 2, 3, and 4
-- Uses ReplacingMergeTree(event_ts, is_deleted) for idempotent async upserts.
-- All read queries MUST use FINAL (or argMax by event_ts) and filter is_deleted = 0.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Traces Table
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS traces (
    project_id      String,
    id              String,                         -- 32-char lowercase hex OTel trace_id
    timestamp       DateTime64(3, 'UTC'),           -- Root span start_time
    end_time        Nullable(DateTime64(3, 'UTC')),
    latency_ms      Float64 DEFAULT 0,
    name            String DEFAULT '',
    session_id      Nullable(String),
    user_id         Nullable(String),
    environment     LowCardinality(String) DEFAULT 'default',
    release         Nullable(String),
    version         Nullable(String),
    status          LowCardinality(String) DEFAULT 'OK', -- OK | ERROR | UNSET
    status_message  Nullable(String),
    tags            Array(LowCardinality(String)) DEFAULT [],
    metadata        Map(LowCardinality(String), String),
    input           Nullable(String) CODEC(ZSTD(3)),
    output          Nullable(String) CODEC(ZSTD(3)),
    total_tokens    UInt64 DEFAULT 0,
    total_cost_usd  Decimal64(12) DEFAULT 0,
    is_public       UInt8 DEFAULT 0,
    bookmarked      UInt8 DEFAULT 0,
    created_at      DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at      DateTime64(3, 'UTC') DEFAULT now64(3),
    event_ts        DateTime64(3, 'UTC'),
    is_deleted      UInt8 DEFAULT 0,

    INDEX idx_trace_id id TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_session_id session_id TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_user_id user_id TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_tags tags TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_metadata_keys mapKeys(metadata) TYPE bloom_filter(0.01) GRANULARITY 1
)
ENGINE = ReplacingMergeTree(event_ts, is_deleted)
PARTITION BY toYYYYMM(timestamp)
PRIMARY KEY (project_id, toDate(timestamp))
ORDER BY (project_id, toDate(timestamp), id);

-- -----------------------------------------------------------------------------
-- 2. Spans Table (Hierarchical Execution Tree)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS spans (
    project_id              String,
    id                      String,                 -- 16-char lowercase hex OTel span_id
    trace_id                String,                 -- 32-char lowercase hex OTel trace_id
    parent_span_id          Nullable(String),       -- NULL for root span
    name                    String,
    span_type               LowCardinality(String), -- LLM | TOOL | CHAIN | RETRIEVER | AGENT | GUARDRAIL | UNKNOWN
    start_time              DateTime64(3, 'UTC'),
    end_time                Nullable(DateTime64(3, 'UTC')),
    completion_start_time   Nullable(DateTime64(3, 'UTC')), -- TTFT marker
    latency_ms              Float64 DEFAULT 0,
    status                  LowCardinality(String) DEFAULT 'OK', -- OK | ERROR | UNSET
    status_message          Nullable(String),
    model_name              Nullable(String),
    model_provider          LowCardinality(Nullable(String)),
    model_parameters        Nullable(String) CODEC(ZSTD(3)), -- JSON string
    prompt_tokens           UInt64 DEFAULT 0,
    completion_tokens       UInt64 DEFAULT 0,
    total_tokens            UInt64 DEFAULT 0,
    usage_details           Map(LowCardinality(String), UInt64),        -- e.g. cache_read, reasoning
    cost_details            Map(LowCardinality(String), Decimal64(12)), -- input, output, cache_read
    total_cost_usd          Decimal64(12) DEFAULT 0,
    input                   Nullable(String) CODEC(ZSTD(3)),            -- JSON string
    output                  Nullable(String) CODEC(ZSTD(3)),            -- JSON string
    attributes              String DEFAULT '{}' CODEC(ZSTD(3)),         -- Full normalized JSON attributes
    events                  String DEFAULT '[]' CODEC(ZSTD(3)),         -- OTel span events (exceptions, etc.)
    prompt_name             Nullable(String),
    prompt_version          Nullable(UInt32),
    level                   LowCardinality(String) DEFAULT 'DEFAULT', -- DEBUG | DEFAULT | WARNING | ERROR
    tags                    Array(LowCardinality(String)) DEFAULT [],
    retrieval_documents     Nullable(String) CODEC(ZSTD(3)),          -- JSON array for RETRIEVER spans
    raw_blob_key            Nullable(String),       -- S3/MinIO object key for raw OTLP batch
    created_at              DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at              DateTime64(3, 'UTC') DEFAULT now64(3),
    event_ts                DateTime64(3, 'UTC'),
    is_deleted              UInt8 DEFAULT 0,

    INDEX idx_span_id id TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_span_trace_id trace_id TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_span_parent parent_span_id TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_span_model model_name TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_span_tags tags TYPE bloom_filter(0.01) GRANULARITY 1
)
ENGINE = ReplacingMergeTree(event_ts, is_deleted)
PARTITION BY toYYYYMM(start_time)
PRIMARY KEY (project_id, toDate(start_time), trace_id)
ORDER BY (project_id, toDate(start_time), trace_id, id);

-- -----------------------------------------------------------------------------
-- 3. Scores Table (API, Online/Offline Evals, Human Annotations)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS scores (
    project_id          String,
    id                  String,
    timestamp           DateTime64(3, 'UTC'),
    trace_id            String,
    span_id             Nullable(String),
    name                LowCardinality(String),
    data_type           LowCardinality(String),     -- NUMERIC | CATEGORICAL | BOOLEAN
    value               Float64 DEFAULT 0,          -- Numeric value (1/0 for BOOLEAN)
    string_value        Nullable(String),           -- Label for CATEGORICAL or 'true'/'false'
    source              LowCardinality(String),     -- API | EVAL | ANNOTATION
    evaluator_id        Nullable(String),
    config_id           Nullable(String),
    queue_id            Nullable(String),
    author_user_id      Nullable(String),
    comment             Nullable(String) CODEC(ZSTD(3)),
    metadata            Map(LowCardinality(String), String),
    created_at          DateTime64(3, 'UTC') DEFAULT now64(3),
    updated_at          DateTime64(3, 'UTC') DEFAULT now64(3),
    event_ts            DateTime64(3, 'UTC'),
    is_deleted          UInt8 DEFAULT 0,

    INDEX idx_score_id id TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_score_trace_span (project_id, trace_id, span_id) TYPE bloom_filter(0.001) GRANULARITY 1
)
ENGINE = ReplacingMergeTree(event_ts, is_deleted)
PARTITION BY toYYYYMM(timestamp)
PRIMARY KEY (project_id, toDate(timestamp), name)
ORDER BY (project_id, toDate(timestamp), name, id);

-- -----------------------------------------------------------------------------
-- 4. Experiment Run Items (Links Offline Experiments -> Dataset Items -> Traces)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS experiment_run_items (
    project_id          String,
    id                  String,
    dataset_id          String,
    experiment_id       String,
    dataset_item_id     String,
    repetition_number   UInt16 DEFAULT 1,           -- 1..k for pass@k / pass^k
    trace_id            String,
    span_id             Nullable(String),
    status              LowCardinality(String) DEFAULT 'COMPLETED', -- COMPLETED | ERROR
    error_message       Nullable(String),
    latency_ms          Float64 DEFAULT 0,
    total_cost_usd      Decimal64(12) DEFAULT 0,
    created_at          DateTime64(3, 'UTC') DEFAULT now64(3),
    event_ts            DateTime64(3, 'UTC'),
    is_deleted          UInt8 DEFAULT 0,

    INDEX idx_exp_item_trace trace_id TYPE bloom_filter(0.001) GRANULARITY 1
)
ENGINE = ReplacingMergeTree(event_ts, is_deleted)
PARTITION BY toYYYYMM(created_at)
PRIMARY KEY (project_id, dataset_id, experiment_id)
ORDER BY (project_id, dataset_id, experiment_id, dataset_item_id, repetition_number, id);

-- -----------------------------------------------------------------------------
-- 5. Daily Usage & Cost Rollup (Analytics Dashboard Fast Path)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS daily_usage_cost (
    project_id          String,
    day                 Date,
    model_name          LowCardinality(String),
    span_type           LowCardinality(String),
    span_count          UInt64,
    error_count         UInt64,
    prompt_tokens       UInt64,
    completion_tokens   UInt64,
    total_tokens        UInt64,
    total_cost_usd      Decimal64(12),
    total_latency_ms    Float64
)
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(day)
ORDER BY (project_id, day, model_name, span_type);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_usage_cost
TO daily_usage_cost AS
SELECT
    project_id,
    toDate(start_time) AS day,
    ifNull(model_name, 'unknown') AS model_name,
    span_type,
    toUInt64(1) AS span_count,
    toUInt64(if(status = 'ERROR', 1, 0)) AS error_count,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    total_cost_usd,
    latency_ms AS total_latency_ms
FROM spans
WHERE is_deleted = 0;

-- -----------------------------------------------------------------------------
-- 6. Hourly Usage & Cost Rollup (Real-Time Analytics Fast Path per Spec 06)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS hourly_usage_cost (
    project_id          String,
    hour                DateTime('UTC'),
    model_name          LowCardinality(String),
    span_type           LowCardinality(String),
    span_count          UInt64,
    error_count         UInt64,
    prompt_tokens       UInt64,
    completion_tokens   UInt64,
    total_tokens        UInt64,
    total_cost_usd      Decimal64(12),
    total_latency_ms    Float64
)
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (project_id, hour, model_name, span_type);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_hourly_usage_cost
TO hourly_usage_cost AS
SELECT
    project_id,
    toStartOfHour(start_time) AS hour,
    ifNull(model_name, 'unknown') AS model_name,
    span_type,
    toUInt64(1) AS span_count,
    toUInt64(if(status = 'ERROR', 1, 0)) AS error_count,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    total_cost_usd,
    latency_ms AS total_latency_ms
FROM spans
WHERE is_deleted = 0;
