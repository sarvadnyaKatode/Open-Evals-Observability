# REA OEA — Project Status Board

> **Rule:** Any agent starting work must read this file first. Any agent finishing work must update the relevant row(s) and log details in `docs/HANDOFF.md`.

**Current Active Phase:** Phase 1 In Progress — Cloning `./refs/` & Parallel Clean-Room Reverse-Engineering (`CMD-001` dispatched to Agent B)

---

## Phase 0: Multi-Agent Harness & Reference Setup

| Task | Status | Notes |
| :--- | :--- | :--- |
| Multi-agent harness (`AGENTS.md`, shims, `docs/specs/`, `docs/contracts/`, `docs/tasks/`, `docs/comms/`) | `Verified` | Two-file agent bus (`COMMANDS.md` / `REPORTS.md`) active |
| Clone reference repos into `./refs/` (`phoenix`, `langfuse`, `opik`) | `In Progress` | `./refs/` is git-ignored and strictly read-only |

---

## Phase 1: Clean-Room Reverse-Engineering (Specs & Contracts)

| Deliverable | File | Owner | Status |
| :--- | :--- | :--- | :--- |
| Master Index & Invariants | `docs/REA_OEA_BLUEPRINT.md` | Orchestrator | `Pending` |
| Spec 01: Telemetry & Ingestion Protocol | `docs/specs/01-telemetry-ingestion.md` | Orchestrator (Subagent) | `Queued` |
| Spec 02: Dual-Engine Storage | `docs/specs/02-dual-engine-storage.md` | Orchestrator (Subagent) | `Queued` |
| Spec 03: Async Ingestion & Queue Pipeline | `docs/specs/03-async-queue-pipeline.md` | Agent B (`CMD-001`) | `Dispatched` |
| Spec 04: Evaluation Engine | `docs/specs/04-evaluation-engine.md` | Agent B (`CMD-001`) | `Dispatched` |
| Spec 05: Prompt Management & Playground | `docs/specs/05-prompt-playground.md` | Orchestrator (Subagent) | `Queued` |
| Spec 06: Frontend IA & API Surface | `docs/specs/06-frontend-api.md` | Agent B (`CMD-001`) | `Dispatched` |
| Executable Contracts & Golden Fixtures | `docs/contracts/*` | Orchestrator | `Queued` |

---

## Phase 2: Full-Stack Build Modules (One Task Packet at a Time)

| # | Module | Task Packet | Status | Dependencies |
| :-: | :--- | :--- | :--- | :--- |
| M0 | Monorepo, `docker-compose.yml` & Shared Tooling | `docs/tasks/M0-monorepo-infra.md` | `Pending` | Phase 1 Complete |
| M1 | Data Model & Storage Layer (`packages/shared`) | `docs/tasks/M1-data-model-storage.md` | `Pending` | M0 |
| M2 | OTLP Ingestion Endpoint & Async Worker (`apps/worker`) | `docs/tasks/M2-otlp-ingestion-worker.md` | `Pending` | M1 |
| M3 | Trace Waterfall & Session Thread UI (`apps/web`) | `docs/tasks/M3-trace-session-ui.md` | `Pending` | M2 |
| M4 | Evaluation Engine: Offline, Online & Annotation Queues | `docs/tasks/M4-evaluation-engine.md` | `Pending` | M2, M3 |
| M5 | Prompt Registry & Trace-to-Playground | `docs/tasks/M5-prompt-playground.md` | `Pending` | M1, M3 |
| M6 | Lightweight SDKs (`packages/sdk-python`, `packages/sdk-ts`) | `docs/tasks/M6-sdks.md` | `Pending` | M2, M4, M5 |
