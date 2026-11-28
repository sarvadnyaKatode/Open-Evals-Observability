# Task Packet M3: Trace Waterfall & Session Thread UI (`apps/web`)

**Status:** `Pending`  
**Prerequisites:** `M2` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/06-frontend-api.md`
- `docs/contracts/normalized-span.expected.json`

## In Scope
- Implement API routes / tRPC procedures for querying paginated traces, trace detail trees, session threads, and cost/latency/token analytics from ClickHouse.
- Build Trace List table (TanStack Table) with filtering by status, model, latency, cost, tags, and search.
- Build Split-Pane Trace Detail view: collapsible span tree + flamegraph timeline on the left; structured Input/Output/Metadata/Attributes/Scores inspector on the right.
- Build Session View stitching multi-turn traces chronologically by `session_id`.
- Build Cost/Latency/Token Analytics Dashboard (Recharts/ECharts).

## Out of Scope
- Do **not** implement Dataset/Experiment runner, LLM-as-a-Judge, Prompt Playground, or SDKs (covered in M4–M6).

## Acceptance Gate
- Seeded traces from `pnpm db:seed` render accurately across Trace List, Split-Pane Waterfall, Session View, and Analytics Dashboard.
- API integration tests and `pnpm typecheck && pnpm lint && pnpm build` pass.
