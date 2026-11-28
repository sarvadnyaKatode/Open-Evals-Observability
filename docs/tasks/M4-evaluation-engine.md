# Task Packet M4: Evaluation Engine (Offline, Online & Annotation Queues)

**Status:** `Pending`  
**Prerequisites:** `M2` & `M3` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/04-evaluation-engine.md`
- `docs/specs/06-frontend-api.md`
- `docs/contracts/postgres.sql`
- `docs/contracts/clickhouse.sql`

## In Scope
- **Offline Datasets & Experiments:** JSONL/CSV dataset upload, experiment run trigger endpoints, `Score` persistence (`API | EVAL | ANNOTATION`), and side-by-side Experiment Comparison Matrix UI with pass-rate deltas and `pass@k` / `pass^k` metrics.
- **Online Production Evals:** Rule-based sampler config (tag, latency, error, random %), BullMQ LLM-as-a-Judge worker (supporting OpenAI, Anthropic, and local Ollama), and sandboxed deterministic JSON/regex/code checks.
- **Human Annotation Queues:** Keyboard-driven triage UI for manual scoring and exporting labeled examples for judge few-shot calibration.

## Out of Scope
- Do **not** implement Prompt Registry / Playground or Python/TS SDK wrappers (covered in M5–M6).

## Acceptance Gate
- Integration tests cover dataset upload -> experiment run -> score attachment -> comparison aggregation (`pass@k` / `pass^k`).
- Deterministic evaluator and mocked LLM-as-a-Judge worker tests pass.
- `pnpm typecheck && pnpm lint && pnpm test` pass.
