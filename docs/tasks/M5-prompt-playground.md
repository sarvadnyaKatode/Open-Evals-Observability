# Task Packet M5: Prompt Registry & Trace-to-Playground

**Status:** `Pending`  
**Prerequisites:** `M1` & `M3` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/05-prompt-playground.md`
- `docs/specs/06-frontend-api.md`
- `docs/contracts/postgres.sql`

## In Scope
- Versioned Prompt CRUD API & UI with immutable versions, environment labels (`production`, `staging`), and `{{var}}` variable interpolation.
- Public SDK fetch endpoint supporting label resolution and cache headers / ETag.
- **"Open in Playground"** button on any LLM span in Trace Detail view that pre-loads system/user messages, model settings, and tools for immediate side-by-side replay (OpenAI, Anthropic, local Ollama).

## Out of Scope
- Do **not** implement Python/TS SDK packages (covered in M6).

## Acceptance Gate
- Integration tests verify prompt versioning, label promotion, and `{{var}}` rendering.
- Trace-to-Playground loads a seeded span and executes a replay request cleanly.
- `pnpm typecheck && pnpm lint && pnpm test` pass.
