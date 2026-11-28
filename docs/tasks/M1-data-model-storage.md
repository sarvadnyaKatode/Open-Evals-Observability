# Task Packet M1: Data Model & Storage Layer (`packages/shared`)

**Status:** `Pending`  
**Prerequisites:** `M0` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/02-dual-engine-storage.md`
- `docs/contracts/postgres.sql`
- `docs/contracts/clickhouse.sql`
- `docs/contracts/normalized-span.expected.json`

## In Scope
- Implement PostgreSQL OLTP schema & migrations (Prisma or Drizzle) covering multi-tenant hierarchy (`Organization -> Project -> ApiKey (pk-rea-*, sk-rea-*)`), model pricing table, prompts, datasets, evaluator configs, and annotation queues.
- Implement ClickHouse OLAP migration runner & typed query/insert clients for `traces`, `spans`, and `scores` (using deduplicating merge engines).
- Export shared Zod schemas and TypeScript types in `packages/shared` (including USD cost calculation from configurable model pricing).
- Create `pnpm db:seed` generating realistic multi-step RAG and tool-calling agent traces, datasets, and eval scores.

## Out of Scope
- Do **not** build the HTTP OTLP receiver, BullMQ workers, or Next.js UI pages.

## Acceptance Gate
- Postgres + ClickHouse migrations run cleanly from scratch.
- `pnpm db:seed` succeeds and is idempotent.
- Unit & integration tests validate schemas against `docs/contracts/normalized-span.expected.json`.
- `pnpm typecheck && pnpm lint && pnpm test` pass.
