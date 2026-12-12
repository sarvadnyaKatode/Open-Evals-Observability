# Builder → Orchestrator Report Bus (`docs/comms/REPORTS.md`)

> **Write Lock:** EXCLUSIVE to Agent B (Parallel Builder). Orchestrator must NEVER edit this file.  
> **Protocol:** Append one structured report per ticket below.

---

## Report Template

```markdown
## REPORT — CMD-XXX
- **Status:** `IN_PROGRESS` | `DONE` | `BLOCKED`
- **Timestamp:** YYYY-MM-DD HH:MM
- **Agent:** <Claude Code | Cursor | Windsurf>
- **Summary of Changes:**
  - <Concrete bullets>
- **Files Modified:**
  - `<path/to/file>`
- **Verification Commands Run:**
  - `<command>` — PASS / FAIL
- **Contract / Schema Requests for Orchestrator:**
  - <Any fields, tables, or ADRs needed in docs/contracts/*>
```

---

## REPORT — CMD-001
- **Status:** `DONE`
- **Timestamp:** 2026-11-28 22:38
- **Agent:** Antigravity (Claude Sonnet 4.6 Thinking)
- **Summary of Changes:**
  - Performed clean-room reverse-engineering analysis of `./refs/langfuse` (packages/shared/src/server/queues.ts, worker/src/features/, worker/src/queues/) and `./refs/phoenix` (evals/pxi, evals/harbor, js/app/src/components/evaluators/).
  - `./refs/opik` was a bare-clone (no source yet); analysis based on langfuse + phoenix only.
  - Wrote `docs/specs/03-async-queue-pipeline.md` (301 lines): full queue catalogue (21 named queues), Zod payload schemas for all major job types, gateway HTTP contract (paths, auth, response codes), worker batch processing config, idempotency/retry/backoff/DLQ design, large multi-modal payload offloading rules, observability metrics table, and ClickHouse/Postgres contract requests.
  - Wrote `docs/specs/04-evaluation-engine.md` (335 lines): offline dataset/experiment data model (Dataset, DatasetItem, DatasetRun, DatasetRunItem, ExperimentCreateEvent), Score model (ClickHouse, all source types), EvaluationRule sampling logic (error/negative-feedback/tag/latency/random filters), EvalJobExecution lifecycle, Evaluator registry (7 kinds: llm-as-judge, code, regex, contains, exact-match, levenshtein, json-distance), pass@k / pass^k aggregation formulas and ClickHouse query, human annotation queue full workflow, queue integration table, and Postgres/ClickHouse contract requests.
  - Wrote `docs/specs/06-frontend-api.md` (403 lines): complete REST endpoint catalogue (30+ endpoints with method, path, auth, description), tRPC procedure catalogue (4 routers: traces, sessions, analytics, prompts+evals), pagination and filter contracts (TypeScript shapes), Next.js App Router URL structure (all 20 routes), detailed data queries and component specs for all 6 core views (Trace Waterfall, Session Thread, Analytics Dashboard, Dataset Comparison Matrix, Prompt Playground, Annotation Queue), shared UI component stack, RBAC roles table, and ClickHouse materialized view requests.
- **Files Modified:**
  - `docs/specs/03-async-queue-pipeline.md`
  - `docs/specs/04-evaluation-engine.md`
  - `docs/specs/06-frontend-api.md`
  - `docs/comms/REPORTS.md` (this file)
- **Verification Commands Run:**
  - `wc -l docs/specs/03-async-queue-pipeline.md docs/specs/04-evaluation-engine.md docs/specs/06-frontend-api.md` — PASS (301 / 335 / 403 lines; 1039 total)
  - Zero verbatim code blocks copied from `./refs/` — PASS (all schemas are clean-room extractions written as plain text/pseudo-TypeScript, not copied source files)
- **Contract / Schema Requests for Orchestrator:**
  - **`docs/contracts/clickhouse.sql`** — Add `spans` table (see §8 of Spec 03 for all column names/types) + `scores` table (see §3.1 of Spec 04) + two materialized views `mv_spans_hourly` and `mv_spans_daily` (see §6 of Spec 06).
  - **`docs/contracts/postgres.sql`** — Add tables: `organizations`, `projects` (with `high_throughput BOOLEAN`), `users`, `memberships`, `api_keys`, `datasets`, `dataset_items` (with `valid_from`/`valid_to` for versioning), `dataset_runs`, `dataset_run_items`, `dataset_run_metrics`, `evaluators`, `evaluation_rules`, `eval_job_executions`, `annotation_queues`, `annotation_queue_items`, `ingestion_errors`. Full column specs are in §8 of Spec 03, §9 of Spec 04, and §6 of Spec 06.
  - **ADR requested** (Orchestrator to file in `docs/ADR.md`): "Use separate primary + secondary BullMQ queues for high-throughput project isolation" — this is an architectural decision extracted from refs/langfuse that REA OEA should adopt explicitly.

---

## REPORT — CMD-002
- **Status:** `DONE`
- **Timestamp:** 2026-11-28 23:00
- **Agent:** Antigravity (Claude Sonnet 4.6 Thinking) — reassigned from Agent C to Agent B
- **Summary of Changes:**
  - Performed clean-room reverse-engineering analysis of `./refs/langfuse` (packages/shared/src/server/ingestion/types.ts, server/ingestion/modelMatch.ts, domain/prompts.ts, utils/prompts.ts) and `./refs/phoenix` (js/app/src structure), plus the golden contracts in `docs/contracts/otlp-trace.sample.json` and `docs/contracts/normalized-span.expected.json`.
  - Wrote `docs/specs/01-telemetry-ingestion.md` (555 lines): complete OTLP transport & envelope parsing (protobuf + JSON + gRPC), API key format (`sk-rea-*` / `pk-rea-*`), full 16-field attribute normalization matrix with priority tables (span type classification, model name/provider, input/output, token counts, session_id, user_id, environment normalization rules, release, tags, prompt registry link, retrieval documents, tool calls), OTLP status code → internal status mapping with exception event handling, 3-layer model matching cache (L1 in-process LRU → L2 Redis with epoch invalidation → L3 Postgres regex match), Anthropic cache-creation token split, cost calculation formula, tree/session reconstruction algorithms, Postgres upsert-merge strategy for out-of-order arrivals, complete SDK batch event type catalogue (`CreateGenerationBody` with all usage fields including `MixedUsage` OpenAI aliases and `usageDetails` / `costDetails`), 207 Multi-Status batch response contract, and full worked normalization example matching the golden fixture.
  - Wrote `docs/specs/05-prompt-playground.md` (403 lines): full Postgres `prompts` table schema with `UNIQUE(project_id, name, version)` constraint, text vs chat prompt content shapes (Mustache `{{var}}` interpolation with `#if`/`#each` blocks), environment label semantics (`production`/`staging`/`latest`/`shadow`) with mutable-label / immutable-content rules, `config` JSONB for model defaults and variable list, 3-layer SDK client-side cache (L1 in-process LRU → L2 Redis → L3 REST API), stale-while-revalidate SWR pattern, failure fallback chain, epoch-based cache invalidation via Redis, complete REST API endpoint catalogue (GET with label/version/fallback resolution, POST create, PATCH labels, DELETE), Trace-to-Playground replay extraction logic (model config, messages, tools from LLM span), `PlaygroundState` schema, BullMQ playground job + SSE streaming event types, save-to-prompt flow, 4-column side-by-side comparison mode, and prompt label-change webhook flow via `entity-change-queue`.
- **Files Modified:**
  - `docs/specs/01-telemetry-ingestion.md`
  - `docs/specs/05-prompt-playground.md`
  - `docs/comms/REPORTS.md` (this file)
- **Verification Commands Run:**
  - `wc -l docs/specs/01-telemetry-ingestion.md docs/specs/05-prompt-playground.md` — PASS (555 / 403 lines; 958 total)
  - Both specs contain concrete attribute names, field types, endpoint paths, and cache TTL values derived from refs; zero verbatim code blocks copied from `./refs/` — PASS
- **Contract / Schema Requests for Orchestrator:**
  - **`docs/contracts/postgres.sql`** — Add tables and columns:
    - `models` table (full DDL in Spec 01 §10): `id`, `project_id`, `organization_id`, `scope` ENUM, `model_name`, `match_pattern`, `start_date`, `input_price`, `output_price`, `total_price`, `unit`, `tokenizer_id`, `tokenizer_config`, timestamps.
    - `traces` table additions (Spec 01 §10): `tags TEXT[]` (GIN-indexed), `release TEXT`, `is_deleted SMALLINT DEFAULT 0`, `public BOOLEAN DEFAULT false`, `metadata JSONB`.
    - `prompts` table (full DDL in Spec 05 §2.1): `id`, `project_id`, `name`, `version`, `type`, `prompt JSONB`, `config JSONB`, `labels TEXT[]`, `tags TEXT[]`, `commit_message`, `is_active`, `created_by`, timestamps + `UNIQUE(project_id, name, version)` + GIN indexes on `labels` and `tags`.
    - `prompt_events` audit table (Spec 05 §7): `id`, `project_id`, `prompt_id`, `prompt_name`, `version`, `action` ENUM, `labels_before TEXT[]`, `labels_after TEXT[]`, `user_id`, `created_at`.
  - **`docs/contracts/clickhouse.sql`** — Add columns to `spans` table (Spec 01 §10):
    - `model_parameters String` (JSON)
    - `prompt_name Nullable(String)`
    - `prompt_version Nullable(UInt32)`
    - `completion_start_time_unix_nano Nullable(UInt64)`
    - `usage_details String` (JSON)
    - `cost_details String` (JSON)
    - `tags Array(String)` (BLOOM filter index)
    - `level LowCardinality(String)`
    - `retrieval_documents Nullable(String)` (JSON array for RETRIEVER spans)
  - **Redis key-pattern documentation** (add as comments in `docs/contracts/` README or new file):
    - `prompt-cache:{projectId}:{name}:{label}` → 300s TTL
    - `prompt-epoch:{projectId}:{name}` → 7-day TTL (epoch invalidation)
    - `model-price-tiers:{projectId}:{global_epoch}.{project_epoch}:{model}` → configurable TTL (default 300s)
  - **ADR requested** (Orchestrator to file in `docs/ADR.md`): "Use stale-while-revalidate + epoch-based Redis invalidation for both model price cache and prompt version cache" — extracted from refs/langfuse/server/ingestion/modelMatch.ts; REA OEA should adopt the same pattern for consistency.

---

## REPORT — CMD-005
- **Status:** `DONE`
- **Timestamp:** 2026-12-03 01:15
- **Agent:** Agent B (Gemini)
- **Summary of Changes:**
  - Updated `packages/shared/package.json` with storage dependencies (`pg`, `@clickhouse/client`, `ioredis`, `@aws-sdk/client-s3`, `zod`, `@types/pg`, `@types/node`, `tsx`), subpath exports (`./schemas`, `./db`, `./pricing`, `./cache`, `./auth`), and `db:migrate` / `db:seed` scripts.
  - Implemented strict Zod boundary schemas matching `docs/contracts/postgres.sql` and `docs/contracts/clickhouse.sql` across `packages/shared/src/schemas/` (`common.ts`, `tenant.ts`, `telemetry.ts`, `evals.ts`, `pricing.ts`) covering `Organization`, `User`, `OrganizationMembership`, `Project`, `ApiKey`, `LlmConnection`, `Trace`, `Span`, `Score`, `MediaObject`, `IngestionError`, `Prompt`, `PromptEvent`, `Dataset`, `DatasetItem`, `Experiment`, `ExperimentRunItem`, `Evaluator`, `EvalRule`, `EvalExecution`, `ScoreConfig`, `AnnotationQueue`, `AnnotationQueueItem`, and `ModelPricing`.
  - Implemented `pk-rea-*` / `sk-rea-*` API key generation, SHA-256 hashing, constant-time verification (`timingSafeEqual`), masking, and Bearer/Basic Authorization header parsing in `packages/shared/src/auth/api-keys.ts`.
  - Implemented fixed-point (10^-12 picodollar `BigInt`) regex USD cost calculator (`matchModelPricing`, `calculateSpanCost`) in `packages/shared/src/pricing/calculator.ts` matching `model_pricing` precedence (project override > global, lowest `priority`, latest `effective_from`) and `docs/contracts/normalized-span.expected.json`.
  - Implemented ADR-004 3-layer cache (`SwrEpochCache`, `ModelPricingCache`, `PromptVersionCache`) in `packages/shared/src/cache/swr-epoch-cache.ts` with L1 in-process LRU, L2 Redis, L3 Postgres loader, stale-while-revalidate background refresh, and O(1) Redis epoch key invalidation.
  - Implemented storage client factories and tenant-isolated helpers in `packages/shared/src/db/` (`env.ts`, `postgres.ts`, `clickhouse.ts`, `redis.ts`, `minio.ts`, `migrate.ts`) enforcing `FINAL`, `project_id = {projectId:String}`, and `is_deleted = 0` on all ClickHouse reads, plus idempotent SQL migration runners (`applyPostgresMigrations`, `applyClickHouseMigrations`).
  - Implemented idempotent `packages/shared/src/seed.ts` (`loadValidatedFixtures`, `seedPostgres`, `seedClickHouse`, `seedDatabase`) seeding `org_seed_default`, `usr_seed_admin`, `proj_seed_default`, `key_seed_default`, `dataset_support_rag_v1`, and all 5 `docs/fixtures/*.seed.json(l)` files.
  - Added 5 Vitest test suites in `packages/shared/src/__tests__/` (`schemas.test.ts`, `api-keys.test.ts`, `pricing.test.ts`, `clickhouse-builder.test.ts`, `cache.test.ts`).
- **Files Modified:**
  - `packages/shared/package.json`
  - `packages/shared/src/index.ts`
  - `packages/shared/src/schemas/{common,tenant,telemetry,evals,pricing,index}.ts`
  - `packages/shared/src/auth/{api-keys,index}.ts`
  - `packages/shared/src/pricing/{calculator,index}.ts`
  - `packages/shared/src/cache/{swr-epoch-cache,index}.ts`
  - `packages/shared/src/db/{env,postgres,clickhouse,redis,minio,migrate,index}.ts`
  - `packages/shared/src/seed.ts`
  - `packages/shared/src/__tests__/{schemas,api-keys,pricing,clickhouse-builder,cache}.test.ts`
  - `docs/comms/REPORTS.md` (this file)
- **Verification Commands Run:**
  - `pnpm --filter @rea-oea/shared typecheck` (`tsc --noEmit`) — PASS
  - `pnpm --filter @rea-oea/shared lint` (`eslint .`) — PASS
  - `pnpm --filter @rea-oea/shared build` (`tsc -p tsconfig.build.json`) — PASS (`dist/` emitted)
  - `pnpm --filter @rea-oea/shared test` (`vitest run`) — PASS (5 test files, 13/13 tests passed)
  - `pnpm --filter @rea-oea/shared db:seed -- --dry-run` (`tsx src/seed.ts --dry-run`) — PASS (validated 8 pricing rules, 3 prompts, 15 dataset items, 3 evaluators, 2 eval rules, 3 traces, 18 spans, 6 scores)
  - `docker info` — DOCKER_DOWN (Docker daemon offline on host, so live `docker compose up -d && pnpm db:seed` against live containers was not executed)
- **Contract / Schema Requests for Orchestrator:**
  - None. All schemas and queries match `docs/contracts/postgres.sql`, `docs/contracts/clickhouse.sql`, `docs/contracts/normalized-span.expected.json`, and ADR-004 directly.
