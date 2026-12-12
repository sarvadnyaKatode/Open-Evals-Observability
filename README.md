# REA OEA — Open Evals & Observability

**REA OEA** is a self-hostable, OpenTelemetry-native AI & Agent Observability and Evaluation platform built as a `pnpm` + Turborepo TypeScript monorepo with a zero-dependency Python & TypeScript SDK suite.

It ingests OpenTelemetry (`OTLP/HTTP` JSON & protobuf) and OpenInference / `gen_ai.*` traces, normalizes hierarchical multi-step agent executions (`AGENT`, `CHAIN`, `RETRIEVER`, `TOOL`, `LLM`, `GUARDRAIL`), computes fixed-point token USD costs, runs offline & online evaluations (`pass@k` / `pass^k`, LLM-as-a-Judge, sandboxed code/schema checks, human annotation queues), and manages versioned prompts with Trace-to-Playground replay.

---

## Architecture

```mermaid
flowchart LR
  SDK["Python / TS SDKs & OTel"] -->|OTLP HTTP JSON/Protobuf| GW["apps/worker (:4318) /api/public/otel/v1/traces"]
  GW -->|1. Raw Blob Offload| MINIO["MinIO / S3 (rea-oea-blobs)"]
  GW -->|2. Enqueue Ref| REDIS["Redis + BullMQ (Primary & Secondary Queues)"]
  REDIS -->|3. Normalize, Cost, Online Eval| WORKER["apps/worker IngestionProcessor + OnlineEvalRunner"]
  WORKER -->|Batch Upsert| CH["ClickHouse OLAP (traces, spans, scores, rollups)"]
  WORKER -->|Auth, Pricing, Rules| PG["PostgreSQL 16 OLTP (tenants, prompts, datasets, evals)"]
  WEB["apps/web (:3000) Next.js App Router"] --> PG
  WEB --> CH
  WEB --> MINIO
```

### Key Architectural Guarantees
- **Multi-Tenant Isolation:** PostgreSQL and ClickHouse queries scope by `project_id` first; API keys use `pk-rea-*` / `sk-rea-*` with SHA-256 secret digests (`api_keys.secret_key_sha256`).
- **Async Deduplication:** ClickHouse uses `ReplacingMergeTree(event_ts, is_deleted)` and reads enforce `FINAL` + `is_deleted = 0`.
- **Queue Isolation:** Standard projects route through `trace-ingestion` and `projects.high_throughput = true` tenants route through `trace-ingestion-secondary`.
- **Epoch-Based SWR Caching:** Model pricing (`model-price-tiers`) and prompt registry lookups (`prompt-cache`) use a 3-layer cache (L1 in-process LRU → L2 Redis → L3 PostgreSQL) with stale-while-revalidate refresh and O(1) Redis epoch invalidation.
- **Exact USD Precision:** Token costs use `Decimal64(12)` / `NUMERIC(18, 12)` and `10^-12` fixed-point `BigInt` arithmetic.

---

## Monorepo Layout

```text
.
├── apps/
│   ├── web/                  # Next.js 16 App Router UI + Public REST APIs (:3000)
│   └── worker/               # OTLP HTTP/JSON & Protobuf receiver + BullMQ worker + Online Evals (:4318)
├── packages/
│   ├── shared/               # Zod schemas, Postgres/ClickHouse/Redis/MinIO clients, cost calc, seed runner
│   ├── sdk-ts/               # Zero-dependency isomorphic TypeScript SDK (@rea-oea/sdk-ts)
│   └── sdk-python/           # Zero-dependency Python SDK (rea_oea) with sync/async @observe()
├── docs/
│   ├── REA_OEA_BLUEPRINT.md  # Master architecture index & invariants
│   ├── ADR.md                # Architecture Decision Records
│   ├── specs/                # Subsystem specifications (01–06)
│   ├── contracts/            # Authoritative SQL DDLs (postgres.sql, clickhouse.sql) & golden fixtures
│   └── fixtures/             # Seed pack (model pricing, 3-turn session traces, 15-item dataset, evals, prompts)
├── scripts/
│   └── e2e-smoke.mjs         # Live HTTP smoke-check script for Web + Worker
└── docker-compose.yml        # PostgreSQL 16, ClickHouse 25.8, Redis 7, MinIO + bucket/schema init
```

---

## Quickstart

### Prerequisites
- Node.js `>= 22` and `pnpm` (`11.x`)
- Python `>= 3.10` (for `packages/sdk-python`)
- Docker Desktop / Docker Compose (for full PostgreSQL, ClickHouse, Redis, and MinIO backing; optional for offline fixture mode)

### 1. Install Dependencies & Configure Env
```bash
pnpm install
cp .env.example .env
```

### 2. Full Local Stack (Docker + Seed)
```bash
# Boot PostgreSQL 16, ClickHouse 25.8, Redis 7, MinIO (rea-oea-blobs), and apply SQL contracts
docker compose up -d

# Seed default org, project (proj_seed_default), API keys, pricing, prompts, datasets, and traces
pnpm db:seed

# Start Web UI (:3000) and Worker (:4318)
pnpm dev
```

Open `http://localhost:3000` (default project: `proj_seed_default`).

### 3. Zero-Docker Local Mode
`apps/web` automatically falls back to `docs/fixtures/` and local `.rea-oea-data/` persistence when `CLICKHOUSE_URL` / `DATABASE_URL` are not running:
```bash
pnpm --filter @rea-oea/web dev
# In another terminal, run the HTTP smoke suite:
node scripts/e2e-smoke.mjs http://localhost:3000 http://localhost:4318
```

---

## SDK Usage

### TypeScript (`@rea-oea/sdk-ts`)
```ts
import { ReaOeaClient } from "@rea-oea/sdk-ts";

const client = new ReaOeaClient({
  baseUrl: "http://localhost:4318",     // OTLP worker origin
  apiBaseUrl: "http://localhost:3000",  // Web REST API origin (scores, prompts)
  publicKey: "pk-rea-seed00000000000000000001",
  secretKey: "sk-rea-seed0000000000000000000000000001",
  serviceName: "support-rag-agent",
  environment: "production",
});

await client.withSpan(
  { name: "support_agent.run", spanType: "AGENT", sessionId: "sess_001", userId: "usr_42" },
  async (span) => {
    const prompt = await client.getPrompt("support-answer-synthesizer", { label: "production" });
    const compiled = prompt.compile({ question: "Refund window?", context: "14 days", policy_id: "POL-14" });
    span.setUsage({ inputTokens: 180, outputTokens: 42 });
    span.setOutput({ answer: "14 days", compiled });
  },
);

await client.flush();
```

### Python (`packages/sdk-python`)
```python
from rea_oea import ReaOeaClient, observe

client = ReaOeaClient(
    base_url="http://localhost:4318",
    api_base_url="http://localhost:3000",
    public_key="pk-rea-seed00000000000000000001",
    secret_key="sk-rea-seed0000000000000000000000000001",
    service_name="support-rag-agent",
)

@observe(client, span_type="LLM", name="openai.chat.completions", model="gpt-4o-mini")
def synthesize_answer(question: str) -> str:
    return "Annual plans qualify for a full refund within 14 days."

synthesize_answer("What is the refund window?")
client.flush()
```

---

## Web UI & API Surface

### Core Web Views (`/projects/[projectId]/...`)
- **Observability:** `traces`, `traces/[traceId]` (split-pane waterfall + flamegraph), `spans`, `sessions`, `sessions/[sessionId]` (multi-turn thread), `analytics`
- **Evaluation:** `datasets` (JSONL upload + experiment comparison matrix with `pass@k` / `pass^k`), `evals` (LLM-as-a-Judge & deterministic rules), `annotation-queues` (keyboard triage `1`/`2`/`3`/`s` + JSONL calibration export)
- **Prompts:** `prompts` (immutable versions + label promotion), `playground`, `playground/spans/[spanId]` (Trace-to-Playground replay with OpenAI, Anthropic, and Ollama)
- **Configuration:** `setup` (OTLP quickstart), `settings` (API keys & RBAC), `models` (regex token pricing), `users`

### Key Endpoints
- `POST /api/public/otel/v1/traces` (and `/api/public/otlp/v1/traces`) — OTLP HTTP JSON & protobuf ingestion (`worker :4318` or `web :3000`)
- `POST /api/public/ingestion` — SDK batch ingestion (`207 Multi-Status`)
- `GET /api/public/health`, `GET /api/public/ready` — Liveness & backend readiness (`postgres`, `clickhouse`, `redis`, `minio`)
- `GET /api/public/traces`, `GET /api/public/traces/[traceId]`, `GET /api/public/sessions`, `GET /api/public/analytics`
- `GET|POST /api/public/datasets`, `GET|POST /api/public/experiments`, `GET|POST /api/public/scores`
- `GET|POST|PATCH /api/public/annotation-queues`
- `GET|POST /api/public/v2/prompts`, `GET|PATCH /api/public/v2/prompts/[name]` (ETag + `stale-while-revalidate`)
- `POST /api/public/playground/run`, `GET|POST /api/public/models`

---

## Verification

Run typechecks, linters, builds, and tests across all 5 packages:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm test

# Python SDK tests
cd packages/sdk-python && python3 -m unittest discover -s tests -v
```
