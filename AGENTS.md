# AGENTS.md — REA OEA Multi-Agent Engineering Harness

This file is the **single source of truth** for every AI coding agent (Claude Code, Cursor, Windsurf, Gemini CLI, Codex) working in this repository. Tool-specific files (`CLAUDE.md`, `GEMINI.md`, `.cursor/rules/00-harness.mdc`, `.windsurfrules`) all defer to this document.

---

## 1. Project Overview

**REA OEA** (Reverse-Engineered Open Evals & Observability) is a self-hostable, OpenTelemetry-native AI & Agent Observability and Evaluation platform inspired by Arize AX/Phoenix, Langfuse, and LangSmith.

### Target Monorepo & Tech Stack
- **Monorepo:** Turborepo + `pnpm` (`apps/web`, `apps/worker`, `packages/shared`, `packages/sdk-python`, `packages/sdk-ts`)
- **Frontend & API (`apps/web`):** Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Table, Recharts/ECharts
- **Ingestion & Worker (`apps/worker`):** Node.js/TypeScript OTLP HTTP/JSON & protobuf receiver + BullMQ background workers
- **Storage:** PostgreSQL (Prisma/Drizzle) for OLTP metadata + ClickHouse for OLAP telemetry (`traces`, `spans`, `scores`) + Redis + MinIO (S3-compatible) for large multi-modal payloads
- **Local Deployment:** Single `docker-compose.yml` booting the entire stack with zero external cloud dependencies

---

## 2. Progressive Disclosure — Mandatory Session Start Protocol

Do **not** load the entire `docs/` tree into context. Load only what your current task needs, in this exact order:
1. Read `AGENTS.md` (this file) and any package-local `AGENTS.md` inside the directory you are editing.
2. Read `docs/STATUS.md` and `docs/REPO_MAP.md` to orient yourself without exploratory `find`/`grep` loops.
3. Read the **latest 2 entries** in `docs/HANDOFF.md`.
4. Open **only your active task packet** in `docs/tasks/M*.md`, plus the specific `docs/specs/0*.md` and `docs/contracts/*` files linked inside that packet.

---

## 3. Clean-Room & Contract-First Rules

1. **Clean-Room Boundary (`./refs/`):**
   - `./refs/` contains cloned open-source reference repositories (`arize-ai/phoenix`, `langfuse/langfuse`, `comet-ml/opik`) and is **strictly read-only** and git-ignored.
   - **Never copy-paste source files verbatim** from `./refs/`. Extract architectural contracts, schemas, and protocol mappings into `docs/specs/` and `docs/contracts/`, then write fresh implementations in `apps/` and `packages/`.
2. **Executable Contracts Before Implementation:**
   - `docs/REA_OEA_BLUEPRINT.md` is the master index; `docs/specs/01–06*.md` hold subsystem specs; `docs/contracts/` holds machine-checkable DDLs and golden JSON fixtures.
   - Never silently diverge from a schema, field name, OTLP mapping, or API contract. If implementation requires a change, record an ADR in `docs/ADR.md` first, then update the corresponding `docs/specs/` and `docs/contracts/` files.
3. **Strict Task Boundaries:**
   - Stay inside the files and scope listed in your active `docs/tasks/M*.md` packet. Do not refactor unrelated modules.

---

## 4. Engineering Standards & Verification Gates

- **Strict TypeScript:** Enable `strict: true`; avoid `any`.
- **Boundary Validation:** Use **Zod** schemas on all OTLP ingestion payloads, REST/tRPC endpoints, and worker job payloads.
- **Work One Module at a Time:** Follow the order in `docs/STATUS.md` (`M0` → `M6`). Do not start a downstream module until its prerequisites are marked `Verified`.
- **Verification Gate (Required Before Marking Any Module Complete):**
  - Run `pnpm typecheck` and `pnpm lint`
  - Run the exact acceptance commands listed in your active `docs/tasks/M*.md` packet
  - Verify golden fixtures in `docs/contracts/` pass contract tests where applicable

---

## 5. Mandatory Session End / Handoff Protocol

Before finishing your turn or handing off to another agent:
1. Update `docs/STATUS.md` with the module's new status and verification result.
2. Update `docs/REPO_MAP.md` if you added or moved top-level directories, packages, or key entrypoints.
3. Append one concise entry to the bottom of `docs/HANDOFF.md` using its template (Scope, Completed, Files Changed, Verification Run, Blockers, Exact Next Step).
4. Leave the working tree clean of temporary debug files and never commit `./refs/` or `.env` secrets.
