# Subsystem Specifications (`docs/specs/`)

Each file in this directory defines the clean-room architectural contract for one REA OEA subsystem, populated during **Phase 1** from `./refs/`.

Phase 2 agents should read **only** the spec file(s) referenced in their active `docs/tasks/M*.md` packet:

1. `01-telemetry-ingestion.md` — OTLP (gRPC & HTTP/protobuf/JSON), `gen_ai.*` & OpenInference attribute mapping, session/trace tree reconstruction.
2. `02-dual-engine-storage.md` — PostgreSQL (OLTP) + ClickHouse (OLAP) separation, merge-engine deduplication, local SQLite + DuckDB profile.
3. `03-async-queue-pipeline.md` — Non-blocking ingestion gateway -> S3/MinIO blob offload -> Redis/BullMQ -> batch OLAP flush.
4. `04-evaluation-engine.md` — Offline datasets/experiments (`pass@k`, `pass^k`), online production eval samplers, LLM-as-a-Judge workers, annotation queues.
5. `05-prompt-playground.md` — Versioned prompt templates, environment labels, SDK TTL caching, trace-to-playground replay.
6. `06-frontend-api.md` — REST/tRPC API surface and UI information architecture.
