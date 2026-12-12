-- =============================================================================
-- REA OEA — PostgreSQL 16 OLTP Contract DDL
-- Source of Truth for Module 1 (packages/shared)
-- Clean-room schema covering multi-tenancy, model pricing, prompts,
-- datasets, experiments, online/offline evaluators, and annotation queues.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Multi-Tenant Hierarchy & Authentication
-- -----------------------------------------------------------------------------

CREATE TABLE organizations (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    slug            TEXT NOT NULL UNIQUE,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
    id              TEXT PRIMARY KEY,
    email           TEXT NOT NULL UNIQUE,
    name            TEXT,
    password_hash   TEXT,
    avatar_url      TEXT,
    is_admin        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE organization_memberships (
    id              TEXT PRIMARY KEY,
    org_id          TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, user_id)
);

CREATE TABLE projects (
    id              TEXT PRIMARY KEY,
    org_id          TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    slug            TEXT NOT NULL,
    retention_days  INTEGER,
    high_throughput BOOLEAN NOT NULL DEFAULT FALSE, -- ADR-003 secondary BullMQ queue routing
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ,
    UNIQUE (org_id, slug)
);

CREATE INDEX idx_projects_org_id ON projects(org_id);

CREATE TABLE api_keys (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name                TEXT NOT NULL DEFAULT 'Default Key',
    public_key          TEXT NOT NULL UNIQUE CHECK (public_key LIKE 'pk-rea-%'),
    secret_key_sha256   TEXT NOT NULL UNIQUE,
    display_secret_key  TEXT NOT NULL,
    scopes              TEXT[] NOT NULL DEFAULT ARRAY['ingest', 'read', 'eval'],
    last_used_at        TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ,
    revoked_at          TIMESTAMPTZ,
    created_by_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_api_keys_project_id ON api_keys(project_id);

-- -----------------------------------------------------------------------------
-- 2. LLM Provider Connections & Configurable Model Pricing
-- -----------------------------------------------------------------------------

CREATE TABLE llm_connections (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    provider            TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'ollama', 'azure_openai', 'google', 'custom')),
    name                TEXT NOT NULL,
    base_url            TEXT,
    encrypted_api_key   TEXT,
    display_api_key     TEXT,
    default_models      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    extra_headers_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name)
);

CREATE TABLE model_pricing (
    id                          TEXT PRIMARY KEY,
    project_id                  TEXT REFERENCES projects(id) ON DELETE CASCADE, -- NULL = global default
    model_name                  TEXT NOT NULL,
    match_pattern               TEXT NOT NULL, -- Regex matched against span.model_name
    provider                    TEXT,
    unit                        TEXT NOT NULL DEFAULT 'TOKENS' CHECK (unit IN ('TOKENS', 'CHARACTERS', 'SECONDS', 'REQUESTS')),
    input_cost_per_token        NUMERIC(18, 12) NOT NULL DEFAULT 0,
    output_cost_per_token       NUMERIC(18, 12) NOT NULL DEFAULT 0,
    cache_read_cost_per_token   NUMERIC(18, 12) NOT NULL DEFAULT 0,
    cache_write_cost_per_token  NUMERIC(18, 12) NOT NULL DEFAULT 0,
    priority                    INTEGER NOT NULL DEFAULT 100,
    effective_from              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_model_pricing_lookup ON model_pricing(project_id, priority, effective_from DESC);

-- -----------------------------------------------------------------------------
-- 3. Prompt Registry (Versioned Templates & Environment Labels)
-- -----------------------------------------------------------------------------

CREATE TABLE prompts (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    version         INTEGER NOT NULL CHECK (version >= 1),
    type            TEXT NOT NULL DEFAULT 'chat' CHECK (type IN ('text', 'chat')),
    template        JSONB NOT NULL, -- String for 'text', array of {role, content} for 'chat'
    config          JSONB NOT NULL DEFAULT '{}'::jsonb, -- model, temperature, tools, response_format
    labels          TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], -- e.g. 'production', 'staging'
    tags            TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    commit_message  TEXT,
    created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name, version)
);

CREATE INDEX idx_prompts_project_name ON prompts(project_id, name, version DESC);
CREATE INDEX idx_prompts_labels_gin ON prompts USING GIN (labels);
CREATE INDEX idx_prompts_tags_gin ON prompts USING GIN (tags);

-- -----------------------------------------------------------------------------
-- 4. Offline Evaluation: Datasets & Experiments
-- -----------------------------------------------------------------------------

CREATE TABLE datasets (
    id                      TEXT PRIMARY KEY,
    project_id              TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    description             TEXT,
    metadata                JSONB NOT NULL DEFAULT '{}'::jsonb,
    input_schema            JSONB,
    expected_output_schema  JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name)
);

CREATE TABLE dataset_items (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    dataset_id          TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    input               JSONB NOT NULL,
    expected_output     JSONB,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_trace_id     TEXT,
    source_span_id      TEXT,
    valid_from          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_to            TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_dataset_items_dataset ON dataset_items(project_id, dataset_id, status);

CREATE TABLE experiments (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    dataset_id      TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    description     TEXT,
    repetitions     INTEGER NOT NULL DEFAULT 1 CHECK (repetitions >= 1), -- supports pass@k / pass^k
    status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, dataset_id, name)
);

CREATE INDEX idx_experiments_dataset ON experiments(project_id, dataset_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Online & Offline Evaluators + Sampling Rules
-- -----------------------------------------------------------------------------

CREATE TABLE evaluators (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    description         TEXT,
    kind                TEXT NOT NULL CHECK (kind IN ('LLM_JUDGE', 'CODE', 'REGEX', 'JSON_SCHEMA')),
    score_name          TEXT NOT NULL,
    score_data_type     TEXT NOT NULL CHECK (score_data_type IN ('NUMERIC', 'CATEGORICAL', 'BOOLEAN')),
    config              JSONB NOT NULL, -- LLM rubric/model/connectionId OR sandboxed code/regex/schema
    is_archived         BOOLEAN NOT NULL DEFAULT FALSE,
    created_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name)
);

CREATE TABLE eval_rules (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    evaluator_id    TEXT NOT NULL REFERENCES evaluators(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED')),
    target_object   TEXT NOT NULL DEFAULT 'TRACE' CHECK (target_object IN ('TRACE', 'SPAN')),
    filter_json     JSONB NOT NULL DEFAULT '[]'::jsonb, -- tag, latency_ms, status=ERROR, model_name, etc.
    sampling_rate   NUMERIC(5, 4) NOT NULL DEFAULT 0.0500 CHECK (sampling_rate >= 0 AND sampling_rate <= 1),
    delay_ms        INTEGER NOT NULL DEFAULT 5000,
    rate_limit_rpm  INTEGER NOT NULL DEFAULT 60,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_eval_rules_active ON eval_rules(project_id, status);

CREATE TABLE eval_executions (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    eval_rule_id        TEXT REFERENCES eval_rules(id) ON DELETE SET NULL,
    evaluator_id        TEXT NOT NULL REFERENCES evaluators(id) ON DELETE CASCADE,
    target_trace_id     TEXT NOT NULL,
    target_span_id      TEXT,
    status              TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
    output_score_id     TEXT,
    error_message       TEXT,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_eval_executions_lookup ON eval_executions(project_id, target_trace_id, status);

-- -----------------------------------------------------------------------------
-- 6. Human Annotation Queues & Score Configs
-- -----------------------------------------------------------------------------

CREATE TABLE score_configs (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    data_type       TEXT NOT NULL CHECK (data_type IN ('NUMERIC', 'CATEGORICAL', 'BOOLEAN')),
    min_value       DOUBLE PRECISION,
    max_value       DOUBLE PRECISION,
    categories      JSONB, -- Array of {label, value} for CATEGORICAL
    description     TEXT,
    is_archived     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name)
);

CREATE TABLE annotation_queues (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    description         TEXT,
    score_config_ids    TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, name)
);

CREATE TABLE annotation_queue_items (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    queue_id            TEXT NOT NULL REFERENCES annotation_queues(id) ON DELETE CASCADE,
    object_type         TEXT NOT NULL CHECK (object_type IN ('TRACE', 'SPAN')),
    object_id           TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'SKIPPED')),
    locked_by_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
    locked_at           TIMESTAMPTZ,
    annotated_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (queue_id, object_type, object_id)
);

CREATE INDEX idx_annotation_queue_items_pending ON annotation_queue_items(project_id, queue_id, status, created_at);

-- -----------------------------------------------------------------------------
-- 7. Multi-Modal Blob References (MinIO / S3)
-- -----------------------------------------------------------------------------

CREATE TABLE media_objects (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sha256_hash     CHAR(64) NOT NULL,
    bucket_name     TEXT NOT NULL,
    object_key      TEXT NOT NULL,
    content_type    TEXT NOT NULL,
    content_length  BIGINT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, sha256_hash)
);

-- -----------------------------------------------------------------------------
-- 8. Ingestion Dead-Letter / Error Log (Per Spec 03)
-- -----------------------------------------------------------------------------

CREATE TABLE ingestion_errors (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    batch_id        TEXT NOT NULL,
    raw_blob_key    TEXT,
    error_code      TEXT NOT NULL,
    error_message   TEXT NOT NULL,
    retry_count     INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ingestion_errors_project ON ingestion_errors(project_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 9. Prompt Audit Events (Per Spec 05 §7)
-- -----------------------------------------------------------------------------

CREATE TABLE prompt_events (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    prompt_id       TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
    prompt_name     TEXT NOT NULL,
    version         INTEGER NOT NULL,
    action          TEXT NOT NULL CHECK (action IN ('CREATED', 'LABEL_UPDATED', 'DELETED')),
    labels_before   TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    labels_after    TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    user_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_prompt_events_lookup ON prompt_events(project_id, prompt_name, created_at DESC);
