# Orchestrator → Builder Command Bus (`docs/comms/COMMANDS.md`)

> **Write Lock:** EXCLUSIVE to Orchestrator (Agent A). Agent B must NEVER edit this file.  
> **Protocol:** Agent B reads the latest `OPEN` ticket below, executes strictly within **Owned Paths**, runs all **Verification Commands**, and posts a structured reply in `docs/comms/REPORTS.md`.

---

## CMD-001 — Phase 1 Clean-Room Reverse-Engineering (Specs 03, 04, 06)

- **Status:** `OPEN`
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
