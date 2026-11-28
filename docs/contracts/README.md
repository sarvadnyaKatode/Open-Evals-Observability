# Executable Contracts & Golden Fixtures (`docs/contracts/`)

> **Rule:** Prose specs explain *why*; files in this directory define the exact, machine-checkable *what*. Populate these during **Phase 1** and validate against them in **Phase 2** integration tests.

## Expected Contract Files (Populated in Phase 1)

| File | Consumer Modules | Purpose |
| :--- | :--- | :--- |
| `postgres.sql` | M1, M4, M5 | Exact OLTP DDL (orgs, projects, API keys, prompts, datasets, eval configs, annotation queues) |
| `clickhouse.sql` | M1, M2, M3, M4 | Exact OLAP DDL (`traces`, `spans`, `scores` with `ReplacingMergeTree` / rollups) |
| `otlp-trace.sample.json` | M2, M6 | Realistic multi-span OTLP HTTP/JSON payload (RAG + tool call + LLM spans) |
| `normalized-span.expected.json` | M1, M2, M3 | Exact normalized internal `Trace` & `Span` records expected from `otlp-trace.sample.json` |
| `api-surface.md` *(optional)* | M3, M4, M5, M6 | Shared Zod/JSON request & response examples for key REST/tRPC endpoints |
