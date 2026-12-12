# REA OEA — Master Architectural Blueprint (Index & Invariants)

**Status:** `Verified — Phase 1 Complete`  
**Clean-Room Reference Repositories (`./refs/`, git-ignored & read-only):**
- Arize Phoenix (`./refs/phoenix`) — OpenInference span semantics, trace tree rendering, experiments
- Langfuse (`./refs/langfuse`) — PostgreSQL + ClickHouse `ReplacingMergeTree`, BullMQ primary/secondary queues, prompt caching, LLM-as-a-Judge
- Comet Opik (`./refs/opik`) — High-throughput ingestion & online eval rules
- REA (`./refs/rea`, [morluto/rea](https://github.com/morluto/rea)) — Agentic reverse-engineering CLI/MCP toolkit (`npx rea-agents`) for evidence-backed JS/binary/runtime inspection when deeper target analysis is needed

---

## 1. System Architecture Overview

```mermaid
flowchart LR
  SDK["Python/TS SDKs & OTel/OpenInference"] -->|OTLP HTTP/JSON & Protobuf| GW["API Gateway (/api/public/otel/v1/traces)"]
  GW -->|1. Raw Blob Offload| MINIO["MinIO / S3 (rea-oea-blobs)"]
  GW -->|2. Enqueue Ref| REDIS["Redis + BullMQ (Primary & Secondary Queues)"]
  REDIS -->|3. Batch Hydrate & Normalize| WORKER["apps/worker (Ingest + Cost + Online Eval)"]
  WORKER -->|Batch Upsert| CH["ClickHouse OLAP (traces, spans, scores, rollups)"]
  WORKER -->|Lookup Keys/Pricing/Rules| PG["PostgreSQL 16 OLTP (tenants, prompts, datasets, evals)"]
  WEB["apps/web (Next.js App Router + tRPC)"] --> PG
  WEB --> CH
  WEB --> MINIO
```

---

## 2. Cross-Cutting Architectural Invariants

Every Phase 2 module (`M1`–`M6`) **must** obey these invariants:

1. **Strict Multi-Tenant Scoping:** Every PostgreSQL and ClickHouse query filters by `project_id` first. API keys use `pk-rea-<hex>` (public) and `sk-rea-<hex>` (secret, stored only as SHA-256 hash).
2. **Canonical ID & Timestamp Formats:**
   - `trace_id`: 32-char lowercase hex (OTel standard); `span_id`: 16-char lowercase hex.
   - Timestamps: UTC ISO-8601 / `DateTime64(3, 'UTC')` in ClickHouse, `TIMESTAMPTZ` in PostgreSQL.
   - Costs: `Decimal64(12)` in ClickHouse / `NUMERIC(18, 12)` in PostgreSQL (never float for USD totals).
3. **Async Deduplication (`ReplacingMergeTree`):** ClickHouse writes are append-only with `event_ts` and `is_deleted`. All ClickHouse reads use `FINAL` (or `argMax(..., event_ts)`) and filter `is_deleted = 0`.
4. **Queue Isolation (ADR-003):** Standard projects route to primary BullMQ queues; `projects.high_throughput = true` routes to secondary queues to prevent noisy-neighbor lag.
5. **Epoch-Based Cache Invalidation (ADR-004):** Both Prompt Registry (`prompt-cache:{projectId}:{name}:{label}`) and Model Pricing (`model-price-tiers:{projectId}:{globalEpoch}.{projectEpoch}:{model}`) use L1 in-process LRU + L2 Redis with stale-while-revalidate and Redis epoch keys.
6. **SQL Contract Precedence:** When prose in a spec differs slightly from `docs/contracts/postgres.sql` or `docs/contracts/clickhouse.sql`, the **SQL contract files are authoritative**.

---

## 3. Sliced Specifications, Executable Contracts & Seed Fixtures

| Artifact | Path | Purpose |
| :--- | :--- | :--- |
| Spec 01 | `docs/specs/01-telemetry-ingestion.md` | OTLP transport, 16-field `gen_ai.*`/OpenInference normalization matrix, cost calc |
| Spec 02 | `docs/specs/02-dual-engine-storage.md` | PostgreSQL OLTP vs ClickHouse OLAP boundary, merge semantics, SQLite+DuckDB profile |
| Spec 03 | `docs/specs/03-async-queue-pipeline.md` | BullMQ queue catalog, MinIO blob offload, batch flush, retry/DLQ |
| Spec 04 | `docs/specs/04-evaluation-engine.md` | Offline datasets/experiments (`pass@k`/`pass^k`), online eval rules, annotation queues |
| Spec 05 | `docs/specs/05-prompt-playground.md` | Versioned prompts, labels, SDK TTL/SWR caching, Trace-to-Playground replay |
| Spec 06 | `docs/specs/06-frontend-api.md` | REST & tRPC endpoint catalog, 20 Next.js routes, 6 core UI views |
| Contracts | `docs/contracts/postgres.sql`, `clickhouse.sql` | Authoritative executable DDLs |
| Golden OTLP | `docs/contracts/otlp-trace.sample.json`, `normalized-span.expected.json` | End-to-end ingestion & normalization contract test fixtures |
| Seed Pack | `docs/fixtures/*.seed.json(l)` | Model pricing, 3-turn session traces/scores, 15-item dataset, evaluators, prompts |
