# REA OEA — Project Status Board

> **Rule:** Any agent starting work must read this file first. Any agent finishing work must update the relevant row(s) and log details in `docs/HANDOFF.md`.

**Current Active Phase:** Phase 2 COMPLETE — `M0`–`M6` ALL VERIFIED (27/27 tests, typecheck, lint, and production builds PASS across all 5 packages)

---

## Phase 0: Multi-Agent Harness & Reference Setup

| Task | Status | Notes |
| :--- | :--- | :--- |
| Multi-agent harness (`AGENTS.md`, shims, `docs/specs/`, `docs/contracts/`, `docs/tasks/`, `docs/comms/`) | `Verified` | Multi-agent bus (`COMMANDS.md`, `REPORTS.md`, `REPORTS_D.md`, `REPORTS_E.md`) active |
| Clone reference repos into `./refs/` (`phoenix`, `langfuse`, `opik`, `rea`) | `Verified` | All reference repos shallow-cloned into git-ignored `./refs/` |

---

## Phase 1: Clean-Room Reverse-Engineering (Specs, Contracts & Fixtures) — COMPLETE

| Deliverable | File | Owner | Status |
| :--- | :--- | :--- | :--- |
| Master Index & Invariants | `docs/REA_OEA_BLUEPRINT.md` | Orchestrator | `Verified` |
| Spec 01: Telemetry & Ingestion Protocol | `docs/specs/01-telemetry-ingestion.md` | Agent B (`CMD-002`) | `Verified` |
| Spec 02: Dual-Engine Storage | `docs/specs/02-dual-engine-storage.md` | Orchestrator | `Verified` |
| Spec 03: Async Ingestion & Queue Pipeline | `docs/specs/03-async-queue-pipeline.md` | Agent B (`CMD-001`) | `Verified` |
| Spec 04: Evaluation Engine | `docs/specs/04-evaluation-engine.md` | Agent B (`CMD-001`) | `Verified` |
| Spec 05: Prompt Management & Playground | `docs/specs/05-prompt-playground.md` | Agent B (`CMD-002`) | `Verified` |
| Spec 06: Frontend IA & API Surface | `docs/specs/06-frontend-api.md` | Agent B (`CMD-001`) | `Verified` |
| Executable Contracts & Golden Fixtures | `docs/contracts/*` | Orchestrator | `Verified` (reconciled with `CMD-001` & `CMD-002`) |
| Realistic Seed & Eval Fixture Pack | `docs/fixtures/*` | Agent E (`CMD-004`) | `Verified` |

---

## Phase 2: Full-Stack Build Modules — COMPLETE

| # | Module | Task Packet | Owner | Status | Dependencies |
| :-: | :--- | :--- | :--- | :--- | :--- |
| M0 | Monorepo, `docker-compose.yml` & Shared Tooling | `docs/tasks/M0-monorepo-infra.md` | Agent D (`CMD-003`) | `Code Verified` *(start Docker for live healthcheck)* | Phase 1 (`Verified`) |
| M1 | Data Model & Storage Layer (`packages/shared`) | `docs/tasks/M1-data-model-storage.md` | Agent B (`CMD-005`) | `Verified` | M0 |
| M2 | OTLP Ingestion Endpoint & Async Worker (`apps/worker`) | `docs/tasks/M2-otlp-ingestion-worker.md` | Orchestrator (`CMD-006`) | `Verified` | M0, Spec 01, Spec 03 |
| M3 | Trace Waterfall & Session Thread UI (`apps/web`) | `docs/tasks/M3-trace-session-ui.md` | Orchestrator (`CMD-007`) | `Verified` | M0, Spec 06, Fixtures |
| M4 | Evaluation Engine: Offline, Online & Annotation Queues | `docs/tasks/M4-evaluation-engine.md` | Orchestrator | `Verified` | M1, M2, M3 |
| M5 | Prompt Registry & Trace-to-Playground | `docs/tasks/M5-prompt-playground.md` | Orchestrator | `Verified` | M1, M3 |
| M6 | Lightweight SDKs (`packages/sdk-python`, `packages/sdk-ts`) | `docs/tasks/M6-sdks.md` | Orchestrator (`CMD-008`) | `Verified` | M1, M2 |

---

## Post-Phase-2 Hardening Pass (2026-12-12) — COMPLETE

Full-application test-and-fix pass (audit + dynamic repro + fixes + regression tests). All gates green: `pnpm typecheck` PASS (4 pkgs), `pnpm lint` PASS (4 pkgs), `pnpm test` PASS (42 JS tests: shared 13, worker 16, sdk-ts 3, web 10), Python `unittest` PASS (2/2), protobuf interop verified against real `opentelemetry-proto` bytes both directions, live web smoke verified (401/403/400 behaviors).

Key fixes: authenticated previously-open web routes (OTLP ingest, settings/api-keys, settings/project, playground, traces/analytics/sessions) with project-spoof 403s; stripped `secret_hash` from settings responses; file-store keys now actually verify; well-known seed/demo keys rejected in production (web + worker, `REA_ALLOW_SEED_KEY` opt-in); worker gzip-bomb decompression cap; SDK `flush()` requeues spans on failure (TS + Python) and splits `apiBaseUrl` (scores/prompts on web :3000 vs OTLP on worker :4318) with working example defaults; `JSON_SCHEMA` evaluator integer/array/null types fixed; `REGEX` invalid-pattern crash fixed; `CODE` evaluator hardened (deep-frozen JSON-cloned context, `codeGeneration` off, escape-token denylist — still trusted-definitions-only); LLM-judge/playground fetch timeouts (30s); datasets JSONL parse returns 400 with size/item caps; evals-repo strict project scoping for scores/annotation items; prompt responses `Cache-Control: private`; MinIO images pinned (no `:latest`).

Known remaining caveats: MinIO images are on quay.io (unpullable from some networks; tags now pinned); a concurrent RBAC layer (`apps/web/src/lib/rbac-repo.ts`, `authorizeRequest`) is being migrated route-by-route by another editor and delegates API-key auth to `verifyPublicApiAuth`; demo fixture behaviors (experiment simulator, fixture relabeling) intentionally left as-is and documented in HANDOFF.
