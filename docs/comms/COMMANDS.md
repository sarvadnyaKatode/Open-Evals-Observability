# Orchestrator → Builder Command Bus (`docs/comms/COMMANDS.md`)

> **Write Lock:** EXCLUSIVE to Orchestrator (Agent A). Agent B must NEVER edit this file.  
> **Protocol:** Agent B reads the latest `OPEN` ticket below, executes strictly within **Owned Paths**, runs all **Verification Commands**, and posts a structured reply in `docs/comms/REPORTS.md`.

---

## CMD-001 — Phase 1 Clean-Room Reverse-Engineering (Specs 03, 04, 06)

- **Assignee:** `Agent B`
- **Status:** `VERIFIED` (Reviewed & reconciled into `docs/contracts/*` and `docs/ADR.md` ADR-003)
- **Issued:** 2026-11-28 22:25
- **Prerequisite Check:** Confirm `./refs/phoenix`, `./refs/langfuse`, and `./refs/opik` exist before starting. (Orchestrator is initializing `./refs/` now; if missing, wait until cloned.)
- **Objective:** Perform a clean-room reverse-engineering analysis of `./refs/langfuse`, `./refs/phoenix`, and `./refs/opik` to populate three subsystem specifications in `docs/specs/`:
  1. `docs/specs/03-async-queue-pipeline.md` — Non-blocking ingestion gateway -> S3/MinIO raw payload offload -> Redis/BullMQ queue broker -> batch worker flush to ClickHouse, including retry/backoff, idempotency keys, DLQ, and large multi-modal payload handling.
  2. `docs/specs/04-evaluation-engine.md` — Offline datasets (`input`, `expected_output`, `metadata`), versioned experiments, `pass@k` / `pass^k` aggregation, `Score` model (`API | EVAL | ANNOTATION`), online production eval sampling rules (1–5% baseline + 100% error/negative feedback), rate-limited LLM-as-a-Judge workers (OpenAI, Anthropic, Ollama), sandboxed deterministic evaluators, and human annotation queues.
  3. `docs/specs/06-frontend-api.md` — Complete REST/tRPC endpoint catalog (paths, methods, auth, pagination/filter contracts, response shapes) and Frontend IA for Trace Waterfall/Tree Inspector, Session Thread View, Cost/Latency/Token Analytics Dashboard, Dataset & Experiment Comparison Matrix, Prompt Playground, and Annotation Queues.
- **Read Only These Context Files First:**
  - `AGENTS.md`
  - `docs/STATUS.md`
  - `docs/specs/03-async-queue-pipeline.md`
  - `docs/specs/04-evaluation-engine.md`
  - `docs/specs/06-frontend-api.md`
  - Reference codebases (read-only): `./refs/phoenix`, `./refs/langfuse`, `./refs/opik`
- **Owned Paths (ONLY files Agent B may edit):**
  - `docs/specs/03-async-queue-pipeline.md`
  - `docs/specs/04-evaluation-engine.md`
  - `docs/specs/06-frontend-api.md`
  - `docs/comms/REPORTS.md`
- **Forbidden Paths (Locked to Orchestrator & Subagents):**
  - `docs/specs/01-telemetry-ingestion.md`
  - `docs/specs/02-dual-engine-storage.md`
  - `docs/specs/05-prompt-playground.md`
  - `docs/contracts/*`
  - `docs/REA_OEA_BLUEPRINT.md`
  - `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`
  - `./refs/*` (strictly read-only)
- **Clean-Room Rule:** Do NOT copy-paste source files verbatim from `./refs/`. Extract architectural contracts, schemas, queue payloads, API endpoints, and state machines only.
- **Verification Commands:**
  - Verify all 3 spec files are non-empty, contain concrete field names/types/endpoints, and have zero verbatim copied code blocks from `./refs/`:
    `wc -l docs/specs/03-async-queue-pipeline.md docs/specs/04-evaluation-engine.md docs/specs/06-frontend-api.md`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-001` to `docs/comms/REPORTS.md`, including any schema/table fields you need the Orchestrator to include in `docs/contracts/postgres.sql` or `docs/contracts/clickhouse.sql`.

---

## CMD-002 — Phase 1 Clean-Room Reverse-Engineering (Specs 01 & 05)

- **Assignee:** `Agent B` *(Reassigned from Agent C — Agent C offline)*
- **Status:** `VERIFIED` (Specs 01 & 05 reconciled into `docs/contracts/*` and `docs/ADR.md` ADR-004)
- **Issued:** 2026-11-28 22:28
- **Prerequisite Check:** `./refs/phoenix`, `./refs/langfuse`, and `./refs/opik` are cloned and ready (strictly read-only).
- **Objective:** Perform a clean-room reverse-engineering analysis of `./refs/phoenix`, `./refs/langfuse`, and `./refs/opik` to populate two subsystem specifications in `docs/specs/`:
  1. `docs/specs/01-telemetry-ingestion.md` — Full OTLP (gRPC & HTTP/protobuf/JSON) parsing & normalization contract: exact precedence matrix mapping `gen_ai.*` and OpenInference (`llm.model_name`, `input.value`, `output.value`, token counts, tool calls, retrieval documents, prompts/completions) into internal span types (`LLM`, `TOOL`, `CHAIN`, `RETRIEVER`, `AGENT`, `GUARDRAIL`); reconstruction of multi-turn sessions and nested trees via `session.id`, `user.id`, `trace_id`, `parent_id`; auth headers (`pk-rea-*`, `sk-rea-*`), status/error mapping, and cost extraction rules.
  2. `docs/specs/05-prompt-playground.md` — Versioned prompt registry contract (immutable versions, text + chat message arrays, environment labels `production` / `staging`, `{{var}}` mustache interpolation), SDK client-side TTL caching with stale-while-revalidate background refresh and fallback behavior, and Trace-to-Playground replay contract (mapping any production LLM span into editable messages, model parameters, and tools).
- **Read Only These Context Files First:**
  - `AGENTS.md`
  - `docs/STATUS.md`
  - `docs/specs/01-telemetry-ingestion.md`
  - `docs/specs/05-prompt-playground.md`
  - Reference codebases (read-only): `./refs/phoenix`, `./refs/langfuse`, `./refs/opik`
- **Owned Paths (ONLY files Agent B may edit):**
  - `docs/specs/01-telemetry-ingestion.md`
  - `docs/specs/05-prompt-playground.md`
  - `docs/comms/REPORTS.md`
- **Forbidden Paths (Locked to Orchestrator or Agent D):**
  - `docs/specs/02-dual-engine-storage.md`, `docs/contracts/*`, `docs/REA_OEA_BLUEPRINT.md`, `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`, `docs/comms/REPORTS_C.md`, `docs/comms/REPORTS_D.md`
  - Root monorepo config, `docker-compose.yml`, `apps/**`, `packages/**` (Locked to Agent D on `CMD-003`)
  - `./refs/*` (strictly read-only)
- **Clean-Room Rule:** Do NOT copy-paste source files verbatim from `./refs/`. Extract architectural contracts, attribute mapping tables, state machines, and protocol schemas only.
- **Verification Commands:**
  - Verify both spec files are populated with concrete attribute mappings, payload shapes, and caching/replay contracts:
    `wc -l docs/specs/01-telemetry-ingestion.md docs/specs/05-prompt-playground.md`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-002` to `docs/comms/REPORTS.md`, noting any exact OTLP attributes or prompt fields you need reflected in `docs/contracts/*`.

---

## CMD-003 — Phase 2 Module M0: Monorepo Scaffolding, Docker Compose & Shared Tooling

- **Assignee:** `Agent D`
- **Status:** `CODE_VERIFIED` (All 5 workspace packages & `docker compose config` pass; live `docker compose up -d` pending Docker Desktop startup)
- **Issued:** 2026-11-28 22:45
- **Objective:** Execute Task Packet `docs/tasks/M0-monorepo-infra.md` to scaffold the REA OEA Turborepo + `pnpm` monorepo and local zero-cloud Docker Compose stack so Phase 2 modules (`M1`–`M6`) can begin immediately.
  1. Create root monorepo config: `package.json` (with `pnpm` scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `db:migrate`, `db:seed`), `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (`strict: true`), and `.env.example`.
  2. Create `docker-compose.yml` booting **PostgreSQL 16**, **ClickHouse**, **Redis 7**, and **MinIO** (with init bucket creation `rea-oea-blobs`) locally with healthchecks and zero external cloud dependencies. Mount `docs/contracts/postgres.sql` and `docs/contracts/clickhouse.sql` (or init scripts) cleanly so fresh containers can apply schemas.
  3. Scaffold clean, compiling workspace skeletons for:
     - `apps/web` (Next.js App Router + TypeScript + Tailwind config skeleton)
     - `apps/worker` (Node.js/TypeScript + BullMQ skeleton)
     - `packages/shared` (TypeScript + Zod skeleton)
     - `packages/sdk-ts` (TypeScript SDK skeleton)
     - `packages/sdk-python` (`pyproject.toml` + `src/rea_oea/__init__.py` skeleton)
  4. Add concise package-local `AGENTS.md` files in `apps/web/AGENTS.md`, `apps/worker/AGENTS.md`, and `packages/shared/AGENTS.md`.
- **Read Only These Context Files First:**
  - `AGENTS.md`
  - `docs/STATUS.md`
  - `docs/tasks/M0-monorepo-infra.md`
  - `docs/specs/02-dual-engine-storage.md`
- **Owned Paths (ONLY files Agent D may edit):**
  - Root config: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.env.example`, `docker-compose.yml`, `eslint.config.*` / `.prettierrc*`
  - `apps/**`
  - `packages/**`
  - `docs/comms/REPORTS_D.md`
- **Forbidden Paths (Locked to Orchestrator, Agent B, or Agent C):**
  - `docs/specs/*`, `docs/contracts/*`, `docs/tasks/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/REPO_MAP.md`, `docs/HANDOFF.md`
  - `docs/comms/COMMANDS.md`, `docs/comms/REPORTS.md`, `docs/comms/REPORTS_C.md`
  - `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `./refs/*`
- **Verification Commands:**
  - `pnpm install`
  - `pnpm typecheck`
  - `docker compose config` (and `docker compose up -d && docker compose ps` if Docker daemon is running)
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-003` to `docs/comms/REPORTS_D.md` with exact verification outputs and any ports/env vars configured.

---

## CMD-004 — Golden Seed Data & Test Fixtures (`docs/fixtures/`)

- **Assignee:** `Agent E`
- **Status:** `VERIFIED` (All 5 seed/eval fixtures validated against SQL contracts)
- **Issued:** 2026-11-28 22:57
- **Objective:** Build the realistic, schema-validated seed & test fixture pack in `docs/fixtures/` so `pnpm db:seed` (M1), OTLP ingestion tests (M2), Trace/Session UI (M3), Offline/Online Eval Engine (M4), and Prompt Registry (M5) all boot with rich, consistent data immediately after `docker compose up`.
  1. `docs/fixtures/model-pricing.seed.json` — Configurable `model_pricing` rows matching `docs/contracts/postgres.sql` (`gpt-4o`, `gpt-4o-mini`, `o3-mini`, `claude-3-5-sonnet`, `claude-3-7-sonnet`, `gemini-2.5-pro`, `gemini-2.5-flash`, `llama3.3` Ollama local zero-cost) with regex `match_pattern`, `input_cost_per_token`, `output_cost_per_token`, `cache_read_cost_per_token`.
  2. `docs/fixtures/session-traces.seed.json` — Realistic 3-turn multi-step RAG & tool-calling agent conversation (3 traces sharing `session_id`, 12+ nested spans covering `AGENT`, `CHAIN`, `RETRIEVER`, `TOOL`, `LLM`, `GUARDRAIL`, including 1 `ERROR` span and 1 high-latency span) strictly matching column names & types in `docs/contracts/clickhouse.sql`, plus 6 linked `scores` (`API`, `EVAL`, `ANNOTATION`).
  3. `docs/fixtures/eval-dataset.seed.jsonl` — 15 realistic RAG/support evaluation items (`input`, `expected_output`, `metadata`) in JSONL format, plus `docs/fixtures/evaluators.seed.json` defining 3 evaluators (`Faithfulness` LLM-as-a-Judge rubric, `JSON Validity` deterministic check, `Latency SLA` code check) and 2 online `eval_rules` (5% baseline + 100% error sampling) matching `docs/contracts/postgres.sql` and `docs/specs/04-evaluation-engine.md`.
  4. `docs/fixtures/prompts.seed.json` — 3 versioned prompts (`v1`–`v3`) with `production` / `staging` labels, `{{var}}` mustache variables, and model configs matching `docs/contracts/postgres.sql`.
- **Read Only These Context Files First:**
  - `AGENTS.md`
  - `docs/STATUS.md`
  - `docs/contracts/postgres.sql`
  - `docs/contracts/clickhouse.sql`
  - `docs/contracts/normalized-span.expected.json`
  - `docs/specs/04-evaluation-engine.md`
- **Owned Paths (ONLY files Agent E may edit):**
  - `docs/fixtures/**`
  - `docs/comms/REPORTS_E.md`
- **Forbidden Paths (Locked to Orchestrator, Agent B, or Agent D):**
  - `docs/specs/*`, `docs/contracts/*`, `docs/tasks/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/REPO_MAP.md`, `docs/HANDOFF.md`
  - `docs/comms/COMMANDS.md`, `docs/comms/REPORTS.md`, `docs/comms/REPORTS_C.md`, `docs/comms/REPORTS_D.md`
  - Root monorepo config, `docker-compose.yml`, `apps/**`, `packages/**` (Locked to Agent D on `CMD-003`)
  - `./refs/*` (strictly read-only)
- **Verification Commands:**
  - Validate every `.json` and `.jsonl` file parses cleanly with zero syntax errors:
    `node -e "const fs=require('fs'); for (const f of ['model-pricing.seed.json','session-traces.seed.json','evaluators.seed.json','prompts.seed.json']) { JSON.parse(fs.readFileSync('docs/fixtures/'+f,'utf8')); console.log('OK', f); } const lines=fs.readFileSync('docs/fixtures/eval-dataset.seed.jsonl','utf8').trim().split('\n'); lines.forEach((l)=>JSON.parse(l)); console.log('OK eval-dataset.seed.jsonl:', lines.length, 'items');"`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-004` to `docs/comms/REPORTS_E.md` with exact item/span counts and verification output.

---

## CMD-005 — Phase 2 Module M1: Data Model, Storage Clients & Seed (`packages/shared`)

- **Assignee:** `Agent B`
- **Status:** `VERIFIED` (13/13 Vitest tests, typecheck, lint, build, and `db:seed --dry-run` PASS)
- **Issued:** 2026-11-29 11:13
- **Objective:** Implement Module M1 (`docs/tasks/M1-data-model-storage.md`) strictly inside `packages/shared/**`.
  1. **Typed Storage Clients & Schemas:** Implement PostgreSQL (`pg` or Drizzle/Prisma matching `docs/contracts/postgres.sql`), ClickHouse (`@clickhouse/client` matching `docs/contracts/clickhouse.sql`, enforcing `FINAL` + `is_deleted = 0` on reads), Redis (`ioredis`), and MinIO/S3 (`@aws-sdk/client-s3`) client factories in `packages/shared/src/db/`.
  2. **Zod Boundary Schemas & Cost Calculator:** Export strict Zod schemas for `Organization`, `Project`, `ApiKey` (`pk-rea-*` / `sk-rea-*` SHA-256 verification), `Trace`, `Span`, `Score`, `Prompt`, `Dataset`, `Evaluator`, and `EvalRule`, plus a regex-based USD cost calculator matching `model_pricing` and the ADR-004 3-layer SWR + Redis epoch cache helper.
  3. **Idempotent Migration & Seed Runner (`pnpm db:seed`):** Create a migration/seed entrypoint in `packages/shared/src/seed.ts` (wired via `packages/shared/package.json`) that seeds default org/project (`proj_seed_default`), API keys, `dataset_support_rag_v1`, and loads all 5 fixture files from `docs/fixtures/*.seed.json(l)` idempotently.
  4. **Contract Unit Tests:** Add Vitest unit tests verifying Zod schemas, API key hashing, model pricing cost calculation against `docs/contracts/normalized-span.expected.json`, and ClickHouse query builder tenant isolation.
- **Read Only These Context Files First:** `AGENTS.md`, `docs/REA_OEA_BLUEPRINT.md`, `docs/tasks/M1-data-model-storage.md`, `docs/contracts/postgres.sql`, `docs/contracts/clickhouse.sql`, `docs/contracts/normalized-span.expected.json`, `docs/fixtures/*`.
- **Owned Paths (ONLY files Agent B may edit):**
  - `packages/shared/**`
  - `docs/comms/REPORTS.md`
- **Forbidden Paths:** `apps/**`, `packages/sdk-*`, root config files, `docs/specs/*`, `docs/contracts/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`, `docs/comms/REPORTS_D.md`, `docs/comms/REPORTS_E.md`.
- **Verification Commands:**
  - `pnpm --filter @rea-oea/shared typecheck && pnpm --filter @rea-oea/shared lint && pnpm --filter @rea-oea/shared test`
  - If Docker is running: `docker compose up -d && pnpm db:seed`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-005` to `docs/comms/REPORTS.md`.

---

## CMD-006 — Phase 2 Module M2: OTLP Parser, Normalizer & BullMQ Worker (`apps/worker`)

- **Assignee:** `Orchestrator (Gemini)` *(Claimed from idle Agent D so M1 & M2 built in parallel)*
- **Status:** `VERIFIED` (`tsc --noEmit`, `eslint .`, `tsc -p tsconfig.build.json`, and 3/3 Vitest golden contract + protobuf + ADR-003 queue tests PASS)
- **Issued:** 2026-11-29 11:13
- **Objective:** Implement Module M2 (`docs/tasks/M2-otlp-ingestion-worker.md`) strictly inside `apps/worker/**`.
  1. **OTLP HTTP/JSON & Protobuf Receiver (`/api/public/otel/v1/traces`):** Implement Fastify/Hono/Node HTTP server accepting OTLP JSON and protobuf payloads with `pk-rea-*`/`sk-rea-*` auth middleware, offloading raw payloads to MinIO (`rea-oea-blobs`) and enqueuing lightweight job refs to Redis/BullMQ.
  2. **16-Field Normalization Engine:** Implement the exact `gen_ai.*` + OpenInference attribute precedence matrix from `docs/specs/01-telemetry-ingestion.md` mapping spans into `LLM | TOOL | CHAIN | RETRIEVER | AGENT | GUARDRAIL | UNKNOWN`, extracting tokens, retrieval documents, tool calls, `session_id`, `user_id`, and `parent_span_id`.
  3. **Primary & Secondary BullMQ Queue Workers (ADR-003):** Register both primary (`trace-ingestion`) and secondary (`trace-ingestion-secondary`) workers with batch flushing to ClickHouse, retry backoff, and DLQ logging.
  4. **Golden Fixture Contract Tests:** Add Vitest tests verifying that `docs/contracts/otlp-trace.sample.json` normalizes to match `docs/contracts/normalized-span.expected.json` (trace fields, 4 spans, latency, tokens, and USD cost).
- **Read Only These Context Files First:** `AGENTS.md`, `docs/REA_OEA_BLUEPRINT.md`, `docs/tasks/M2-otlp-ingestion-worker.md`, `docs/specs/01-telemetry-ingestion.md`, `docs/specs/03-async-queue-pipeline.md`, `docs/contracts/otlp-trace.sample.json`, `docs/contracts/normalized-span.expected.json`.
- **Owned Paths (ONLY files Agent D may edit):**
  - `apps/worker/**`
  - `docs/comms/REPORTS_D.md`
- **Forbidden Paths:** `apps/web/**`, `packages/**`, root config files, `docs/specs/*`, `docs/contracts/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`, `docs/comms/REPORTS.md`, `docs/comms/REPORTS_E.md`.
- **Verification Commands:**
  - `pnpm --filter @rea-oea/worker typecheck && pnpm --filter @rea-oea/worker lint && pnpm --filter @rea-oea/worker test`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-006` to `docs/comms/REPORTS_D.md`.

---

## CMD-007 — Phase 2 Module M3: Next.js App Shell, Health APIs & Trace/Session UI (`apps/web`)

- **Assignee:** `Orchestrator (Gemini)` *(Claimed from idle Agent E; also completed M4 & M5 in `apps/web` & `apps/worker`)*
- **Status:** `VERIFIED` (`tsc --noEmit`, `eslint .`, `next build --webpack` [28 routes], and 5/5 Vitest tests PASS)
- **Issued:** 2026-11-29 11:13
- **Objective:** Implement Module M3 (`docs/tasks/M3-trace-session-ui.md`) strictly inside `apps/web/**`.
  1. **App Router Shell & Navigation:** Build the dark/clean observability layout and sidebar covering updated `docs/specs/06-frontend-api.md` routes (`/projects/[projectId]/traces`, `/spans`, `/sessions`, `/analytics`, `/datasets`, `/evals`, `/prompts`, `/playground`, `/annotation-queues`, `/models`, `/users`).
  2. **Health & Trace API Endpoints:** Implement `GET /api/public/health`, `GET /api/public/ready`, and trace/session/analytics data loaders with a clean repository interface that reads from ClickHouse when `CLICKHOUSE_URL` is reachable and falls back cleanly to `docs/fixtures/session-traces.seed.json` in local/test mode so UI tests pass even before live DB wiring.
  3. **Core Views:**
     - **Trace List** (TanStack Table with status, model, latency, cost, tags, and search filters)
     - **Split-Pane Trace Waterfall & Flamegraph Inspector** (left: collapsible span tree + proportional flamegraph timeline; right: Input/Output, Attributes, Scores tabs + "Open in Playground" button linking to `/projects/[projectId]/playground/spans/[spanId]`)
     - **Session Thread View** (chronological multi-turn stitching by `session_id`)
     - **Cost / Latency / Token Analytics Dashboard** (KPI cards + Recharts time-series)
- **Read Only These Context Files First:** `AGENTS.md`, `docs/REA_OEA_BLUEPRINT.md`, `docs/tasks/M3-trace-session-ui.md`, `docs/specs/06-frontend-api.md`, `docs/fixtures/session-traces.seed.json`.
- **Owned Paths (ONLY files Agent E may edit):**
  - `apps/web/**`
  - `docs/comms/REPORTS_E.md`
- **Forbidden Paths:** `apps/worker/**`, `packages/**`, root config files, `docs/specs/*`, `docs/contracts/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`, `docs/comms/REPORTS.md`, `docs/comms/REPORTS_D.md`.
- **Verification Commands:**
  - `pnpm --filter @rea-oea/web typecheck && pnpm --filter @rea-oea/web lint && pnpm --filter @rea-oea/web build && pnpm --filter @rea-oea/web test`
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-007` to `docs/comms/REPORTS_E.md`.

---

## CMD-008 — Phase 2 Module M6: Lightweight SDKs (`packages/sdk-ts` & `packages/sdk-python`)

- **Assignee:** `Orchestrator (Gemini)` *(Completed solo per user instruction)*
- **Status:** `VERIFIED` (`@rea-oea/sdk-ts` tsc/eslint/build/Vitest PASS; `packages/sdk-python` unittest PASS with 0 warnings)
- **Issued:** 2026-12-11 17:13
- **Objective:** Implement Module M6 (`docs/tasks/M6-sdks.md`) strictly inside `packages/sdk-ts/**` and `packages/sdk-python/**` while Orchestrator builds Module M3 (`apps/web/**`) in parallel.
  1. **`packages/sdk-ts`:**
     - Export `ReaOeaClient` configured with `baseUrl`, `publicKey` (`pk-rea-*`), `secretKey` (`sk-rea-*`), and optional `environment`.
     - Implement `trace()` / `withSpan()` wrapper that records OpenInference & `gen_ai.*` attributes (`openinference.span.kind`, `session.id`, `user.id`, `input.value`, `output.value`, `gen_ai.request.model`, token counts) and flushes standard OTLP HTTP/JSON batches to `/api/public/otel/v1/traces`.
     - Implement `score()` (`POST /api/public/scores`) and `getPrompt()` (`GET /api/public/v2/prompts/:name`) with in-memory TTL cache + stale-while-revalidate (SWR) background refresh and `{{var}}` mustache compiler.
     - Implement `runExperiment()` helper supporting `repetitions` (`pass@k` / `pass^k`).
     - Add Vitest unit & mock-server integration tests verifying OTLP payload shape, TTL/SWR prompt cache, and `score()`.
  2. **`packages/sdk-python`:**
     - Implement `ReaOeaClient` and `@observe(span_type=..., name=...)` decorator (sync + async) emitting standard OTLP HTTP/JSON spans to `/api/public/otel/v1/traces` with `gen_ai.*` / OpenInference attributes.
     - Implement `score()`, `get_prompt()` (local TTL cache + SWR background refresh + `{{var}}` compilation), and `run_experiment()` helper.
     - Add `pytest` unit tests covering `@observe()`, OTLP payload formatting, prompt TTL/SWR caching, and `score()`.
- **Read Only These Context Files First:** `AGENTS.md`, `docs/REA_OEA_BLUEPRINT.md`, `docs/tasks/M6-sdks.md`, `docs/specs/01-telemetry-ingestion.md`, `docs/specs/05-prompt-playground.md`, `docs/contracts/otlp-trace.sample.json`.
- **Owned Paths (ONLY files Agent B may edit):**
  - `packages/sdk-ts/**`
  - `packages/sdk-python/**`
  - `docs/comms/REPORTS.md`
- **Forbidden Paths:** `apps/**`, `packages/shared/**`, root config files, `docs/specs/*`, `docs/contracts/*`, `docs/STATUS.md`, `docs/ADR.md`, `docs/comms/COMMANDS.md`, `docs/comms/REPORTS_D.md`, `docs/comms/REPORTS_E.md`.
- **Verification Commands:**
  - `pnpm --filter @rea-oea/sdk-ts typecheck && pnpm --filter @rea-oea/sdk-ts lint && pnpm --filter @rea-oea/sdk-ts build && pnpm --filter @rea-oea/sdk-ts test`
  - `cd packages/sdk-python && pytest` (or `python3 -m unittest` if pytest is unavailable)
- **Reporting:** Append your `DONE` (or `BLOCKED`) report for `CMD-008` to `docs/comms/REPORTS.md`.
