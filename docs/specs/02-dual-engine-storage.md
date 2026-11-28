# Spec 02: Dual-Engine Storage Architecture

**Status:** `Pending Phase 1`  
**Primary References:** `./refs/langfuse`, `./refs/phoenix`, `./refs/opik`  
**Related Contracts:** `docs/contracts/postgres.sql`, `docs/contracts/clickhouse.sql`

---

## Sections to Populate in Phase 1
1. **OLTP vs OLAP Boundary:** Which entities live in PostgreSQL (multi-tenant orgs, projects, API keys, prompt versions, datasets, evaluator configs, model pricing) vs ClickHouse (traces, spans, scores, usage/cost rollups).
2. **PostgreSQL Schema Summary:** Key tables, indexes, foreign keys, and multi-tenant isolation rules (exact DDL in `docs/contracts/postgres.sql`).
3. **ClickHouse Schema Summary:** Partitioning, `ORDER BY` keys, `ReplacingMergeTree` deduplication semantics for async span upserts, and materialized views for analytics (exact DDL in `docs/contracts/clickhouse.sql`).
4. **Local Lightweight Profile:** Single-node SQLite + DuckDB compatibility notes and feature parity boundaries.
