# Phase 1: Repository Reverse-Engineering Prompt (Sliced Progressive-Disclosure Output)

> **Prerequisite:** Clone the open-source reference repositories into `./refs/` before running this prompt:
> ```bash
> mkdir -p refs
> git clone --depth 1 https://github.com/Arize-ai/phoenix.git refs/phoenix
> git clone --depth 1 https://github.com/langfuse/langfuse.git refs/langfuse
> git clone --depth 1 https://github.com/comet-ml/opik.git refs/opik
> ```
>
> **Tip for Best Quality:** You can run this prompt in a single long-context session, or run one subsystem at a time (writing `docs/specs/01-*.md` through `06-*.md` sequentially) to avoid output truncation.

---

## Prompt

You are a principal distributed-systems architect performing a clean-room reverse-engineering analysis of open-source LLM observability and evaluation platforms (specifically the reference repositories in `./refs/`).

Inspect the codebase in `./refs/` and produce a **modular, progressive-disclosure specification** so downstream coding agents can load only the slice they need. Do NOT copy-paste source files verbatim; extract architectural contracts, data structures, and protocol mappings only.

### Required Output Files

1. **Master Index (`./docs/REA_OEA_BLUEPRINT.md`)** — Keep under ~200 lines:
   - High-level system architecture diagram (Mermaid), cross-cutting invariants (ID formats, timestamp precision, tenant isolation, naming conventions), and links to the 6 subsystem specs and executable contracts below.

2. **6 Sliced Subsystem Specs (`./docs/specs/`):**
   - `docs/specs/01-telemetry-ingestion.md` — **Telemetry & Ingestion Protocol (OpenTelemetry / OpenInference / GenAI):** OTLP gRPC & HTTP/protobuf/JSON parsing; exact attribute mapping from `gen_ai.*` and OpenInference (`llm.model_name`, `input.value`, `output.value`, token counts, tool calls, retrieval documents) into internal span types (`LLM`, `TOOL`, `CHAIN`, `RETRIEVER`, `AGENT`, `GUARDRAIL`); reconstruction of multi-turn sessions and nested trees via `session.id`, `user.id`, `trace_id`, `parent_id`.
   - `docs/specs/02-dual-engine-storage.md` — **Dual-Engine Storage Architecture:** Separation of OLTP metadata (users, orgs, projects, API keys, prompt versions, datasets, evaluator configs) from high-throughput OLAP telemetry (traces, spans/observations, scores, usage/cost aggregations); PostgreSQL vs ClickHouse (deduplicating merge engines for async span updates) plus a lightweight local SQLite + DuckDB profile.
   - `docs/specs/03-async-queue-pipeline.md` — **Asynchronous Ingestion & Queue Pipeline:** Non-blocking ingestion path: API gateway -> raw payload blob storage (S3/MinIO) -> queue broker (Redis/BullMQ) -> batch worker flush to OLAP, including retry/DLQ and backpressure contracts.
   - `docs/specs/04-evaluation-engine.md` — **Evaluation Engine (Offline Experiments + Online Production Evals):** Datasets (`input`, `expected_output`, `metadata`), versioned experiments, `pass@k` / `pass^k`, numeric/categorical/boolean `Score` attachment to `trace_id`/`span_id`; online production eval triggers (sampling rules: 1–5% baseline + 100% error/negative-feedback), rate-limited LLM-as-a-Judge workers, sandboxed deterministic evaluators, and human annotation queues.
   - `docs/specs/05-prompt-playground.md` — **Prompt Management & Playground Loop:** Versioned prompt templates, environment labels (`production`, `staging`), `{{var}}` interpolation, SDK client-side TTL caching with background revalidation, and loading any production span into the Prompt Playground for replay.
   - `docs/specs/06-frontend-api.md` — **Frontend Information Architecture & API Surface:** Complete REST/tRPC endpoint catalog (request/response shapes) and UI views for parity with Arize Phoenix, Langfuse, and LangSmith: Trace Waterfall/Tree Inspector, Session Thread View, Cost/Latency/Token Analytics Dashboard, Dataset & Experiment Comparison Matrix, and Annotation Queues.

3. **Executable Contracts & Golden Fixtures (`./docs/contracts/`):**
   - `docs/contracts/postgres.sql` — Exact PostgreSQL OLTP DDL.
   - `docs/contracts/clickhouse.sql` — Exact ClickHouse OLAP DDL (with `ReplacingMergeTree` / deduplicating engines and materialized rollups).
   - `docs/contracts/otlp-trace.sample.json` — Realistic multi-span OTLP HTTP/JSON trace payload (RAG + tool call + LLM spans using `gen_ai.*` and OpenInference attributes).
   - `docs/contracts/normalized-span.expected.json` — Exact normalized internal span/trace objects expected from parsing `otlp-trace.sample.json`.

When finished, update `docs/STATUS.md` and append a summary entry to `docs/HANDOFF.md`.
