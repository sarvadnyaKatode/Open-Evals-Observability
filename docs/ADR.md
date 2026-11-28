# Architecture Decision Records (ADR)

> **Rule:** `docs/specs/` and `docs/contracts/` are the architectural source of truth. Whenever implementation requires changing a schema, protocol mapping, queue contract, or API shape, record the decision here **first**, then update the corresponding spec and contract files.

---

## ADR-001: Multi-Agent Markdown Harness & Clean-Room Boundary
- **Date:** 2026-11-28
- **Status:** Accepted
- **Context:** Multiple AI coding agents (Claude Code, Cursor, Windsurf, Gemini CLI) will collaborate across Phase 1 (reverse-engineering) and Phase 2 (full-stack implementation). Relying on chat history causes context loss and architectural drift.
- **Decision:**
  - Use `AGENTS.md` as the single canonical instruction file, with `CLAUDE.md` and `GEMINI.md` symlinked to it and thin pointer shims for Cursor and Windsurf.
  - Track live module progress in `docs/STATUS.md` and session-to-session context in `docs/HANDOFF.md`.
  - Keep `./refs/` git-ignored and strictly read-only; extract clean-room contracts before writing any production code.
- **Consequences:** Every agent starts with identical constraints and can hand off cleanly between phases or modules.

---

## ADR-002: Progressive Disclosure & Contract-First Context Management
- **Date:** 2026-11-28
- **Status:** Accepted
- **Context:** A single monolithic blueprint file creates token bloat and increases cross-module drift across multi-agent sessions.
- **Decision:**
  - Keep `docs/REA_OEA_BLUEPRINT.md` as a concise master index (~200 lines max) and split the 6 subsystems into `docs/specs/01-*.md` through `06-*.md`.
  - Store machine-checkable DDLs and golden JSON fixtures in `docs/contracts/` so worker, storage, UI, and SDK agents validate against identical payloads.
  - Scope each Phase 2 session to a single task packet in `docs/tasks/M0–M6*.md` with explicit read-only context lists, out-of-scope boundaries, and acceptance gates.
  - Maintain a compact `docs/REPO_MAP.md` to avoid repetitive exploratory file searches.
- **Consequences:** Lower token usage per session, tighter scope boundaries, and zero schema drift between agents.

---

<!-- Template for new ADRs:
## ADR-XXX: <Short Title>
- **Date:** YYYY-MM-DD
- **Status:** Proposed | Accepted | Superseded
- **Context:** <Why the blueprint needed an adjustment or clarification>
- **Decision:** <Exact contract/schema/stack choice made>
- **Consequences:** <Files or downstream modules affected>
-->
