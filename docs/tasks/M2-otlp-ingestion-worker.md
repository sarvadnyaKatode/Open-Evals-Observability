# Task Packet M2: OTLP Ingestion Endpoint & Async Worker (`apps/worker`)

**Status:** `Pending`  
**Prerequisites:** `M1` Verified

---

## Read Only These Files First
- `AGENTS.md`
- `docs/specs/01-telemetry-ingestion.md`
- `docs/specs/03-async-queue-pipeline.md`
- `docs/contracts/otlp-trace.sample.json`
- `docs/contracts/normalized-span.expected.json`

## In Scope
- Implement `/api/public/otel/v1/traces` accepting OTLP HTTP/JSON and HTTP/protobuf payloads authenticated via `pk-rea-*` / `sk-rea-*`.
- Offload raw payloads to MinIO/S3 and enqueue lightweight job references in Redis/BullMQ.
- Implement BullMQ worker that hydrates payloads, normalizes `gen_ai.*` and OpenInference attributes into internal span types (`LLM`, `TOOL`, `CHAIN`, `RETRIEVER`, `AGENT`, `GUARDRAIL`), computes token USD costs, and batch-upserts into ClickHouse.
- Reconstruct `session_id`, `user_id`, `trace_id`, and `parent_span_id` relationships cleanly.

## Out of Scope
- Do **not** build frontend UI components or online LLM-as-a-Judge workers (covered in M3 and M4).

## Acceptance Gate
- Integration test posts `docs/contracts/otlp-trace.sample.json` to `/api/public/otel/v1/traces` and asserts the persisted ClickHouse rows match `docs/contracts/normalized-span.expected.json`.
- Both JSON and protobuf OTLP payloads pass integration tests.
- `pnpm typecheck && pnpm lint && pnpm test` pass.
