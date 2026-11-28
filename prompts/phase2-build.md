# Phase 2: Full-Stack REA OEA Build Prompt

> **Prerequisite:** `./docs/REA_OEA_BLUEPRINT.md` must be generated and reviewed first. Read `AGENTS.md`, `docs/STATUS.md`, and `docs/HANDOFF.md` before starting each module.

---

## Prompt

Build **REA OEA**, a self-hostable, OpenTelemetry-native AI & Agent Observability and Evaluation platform inspired by Arize AX/Phoenix, Langfuse, and LangSmith. Follow `./docs/REA_OEA_BLUEPRINT.md` as the architectural source of truth.

### Tech Stack
- **Monorepo:** Turborepo + pnpm (`apps/web`, `apps/worker`, `packages/shared`, `packages/sdk-python`, `packages/sdk-ts`)
- **Frontend & API (`apps/web`):** Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Table, Recharts/ECharts
- **Ingestion & Worker (`apps/worker`):** Node.js/TypeScript OTLP HTTP/JSON & protobuf receiver + BullMQ background workers
- **Storage:** PostgreSQL (Prisma/Drizzle) for transactional entities + ClickHouse for traces, spans, and scores + Redis + MinIO (S3-compatible) for large multi-modal payloads
- **Deployment:** Single `docker-compose.yml` that boots the entire stack locally with zero external cloud dependencies

### Core Modules to Implement (Build in Order)

1. **Data Model & Storage Layer (`packages/shared`)**
   - Implement multi-tenant hierarchy: `Organization -> Project -> ApiKey (pk-rea-*, sk-rea-*)`.
   - Implement core telemetry entities: `Session`, `Trace`, `Span` (hierarchical via `parent_span_id`, storing model, latency, prompt/completion/total tokens, calculated USD cost from a configurable model-pricing table, input/output JSON, status, and attributes), and `Score` (linked to `trace_id` and optional `span_id`, source: `API | EVAL | ANNOTATION`).

2. **OTLP-Compatible Ingestion Endpoint (`/api/public/otel/v1/traces`)**
   - Accept standard OpenTelemetry spans from Python/JS OpenTelemetry SDKs, OpenInference instrumentors, and `gen_ai.*` semantic conventions.
   - Offload raw payloads to MinIO/S3, enqueue a lightweight reference in Redis, and process/upsert spans asynchronously into ClickHouse.

3. **Trace Waterfall & Agent Execution Inspector UI**
   - Build a split-pane Trace Detail view: interactive collapsible span tree + flamegraph timeline on the left; structured Input/Output/Metadata/Attributes/Scores inspector on the right.
   - Build a Session View that stitches multi-turn conversation traces chronologically by `session_id`.

4. **Evaluation Engine (Offline & Online)**
   - **Offline Datasets & Experiments:** Upload JSONL/CSV datasets, trigger experiment runs via CLI/SDK, and render side-by-side run comparison tables with pass-rate deltas and `pass@k` / `pass^k` metrics.
   - **Online Production Evals:** Configure rule-based samplers (filter by tag, latency, error, or random %) that dispatch traces to LLM-as-a-Judge rubrics (supporting OpenAI, Anthropic, and local Ollama endpoints) or deterministic JSON/regex/code checks.
   - **Human Annotation Queues:** Keyboard-driven triage queue for manual labeling and few-shot calibration of LLM judges.

5. **Prompt Registry & Trace-to-Playground**
   - Versioned prompt CRUD with environment labels (`production`, `staging`) and variable interpolation (`{{var}}`).
   - One-click **"Open in Playground"** button on any span to edit system/user messages, switch models, and re-run immediately.

6. **Lightweight SDKs (`packages/sdk-python` & `packages/sdk-ts`)**
   - Provide an `@observe()` decorator / `trace()` wrapper built on standard OpenTelemetry exporters, plus `rea_oea.score()` and `rea_oea.get_prompt()` with local TTL caching.

### Engineering Standards
- Write strict TypeScript with Zod validation on all ingestion and API boundaries.
- Include seed scripts (`pnpm db:seed`) that generate realistic multi-step RAG and tool-calling agent traces, datasets, and eval scores so the UI is immediately testable after `docker compose up`.
- Start by scaffolding the monorepo, database schemas, and `docker-compose.yml`, then verify each module with integration tests before moving to the next.
