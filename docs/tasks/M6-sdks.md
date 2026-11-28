# Task Packet M6: Lightweight SDKs (`packages/sdk-ts` & `packages/sdk-python`)

**Status:** `Pending`  
**Prerequisites:** `M2`, `M4`, `M5` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/01-telemetry-ingestion.md`
- `docs/specs/04-evaluation-engine.md`
- `docs/specs/05-prompt-playground.md`

## In Scope
- **`packages/sdk-ts`:** `trace()` wrapper built on standard OpenTelemetry JS exporter targeting `/api/public/otel/v1/traces`, plus `reaOea.score()`, `reaOea.getPrompt()` (with local TTL cache + background revalidation), and dataset experiment runner helper.
- **`packages/sdk-python`:** `@observe()` decorator built on standard OpenTelemetry Python exporter, plus `rea_oea.score()`, `rea_oea.get_prompt()` (local TTL cache + stale-while-revalidate), and CLI/SDK experiment runner.
- End-to-end example scripts for both SDKs.

## Out of Scope
- Do **not** modify backend storage schemas unless logged in `docs/ADR.md`.

## Acceptance Gate
- Both TS and Python SDK e2e tests emit real spans to local `/api/public/otel/v1/traces`, attach a score via `score()`, and fetch a cached prompt via `get_prompt()`.
- `pnpm typecheck && pnpm lint && pnpm test` and `pytest` (for `packages/sdk-python`) pass.
