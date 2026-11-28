# Spec 04: Evaluation Engine (Offline Experiments + Online Production Evals)

**Status:** `Pending Phase 1`  
**Primary References:** `./refs/phoenix`, `./refs/langfuse`, `./refs/opik`  
**Related Contracts:** `docs/contracts/postgres.sql`, `docs/contracts/clickhouse.sql`

---

## Sections to Populate in Phase 1
1. **Offline Datasets & Experiments:** Dataset item schema (`input`, `expected_output`, `metadata`), versioned experiment runs, linking runs to `trace_id`/`span_id`, and metric aggregation (`pass@k`, `pass^k`, pass-rate deltas).
2. **Score Data Model:** Numeric, categorical, and boolean `Score` records with source (`API | EVAL | ANNOTATION`).
3. **Online Production Eval Triggers:** Rule-based sampling filters (tag, latency, error, negative feedback, random %), rate-limited LLM-as-a-Judge workers (OpenAI, Anthropic, Ollama), and sandboxed deterministic code/regex/JSON evaluators.
4. **Human Annotation Queues:** Queue assignment, keyboard-driven labeling workflow, and exporting labeled examples for LLM-judge few-shot calibration.
