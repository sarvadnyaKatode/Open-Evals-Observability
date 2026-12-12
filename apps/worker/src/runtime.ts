import {
  createClickHouseClient,
  createPostgresPool,
  createRedisClient,
  insertScores,
  insertSpans,
  insertTraces,
  loadStorageEnv,
  MinioBlobStore,
  ModelPricingCache,
  SEED_PROJECT_ID,
  SEED_SECRET_KEY,
  type Score,
  type Span,
  type Trace,
} from "@rea-oea/shared";
import { OnlineEvalRunner, PostgresClickHouseEvalStore } from "./evals/online-runner.js";
import {
  BullMqIngestionDispatcher,
  IngestionProcessor,
  startIngestionWorkers,
} from "./queues/ingestion-queue.js";
import { createOtlpIngestionServer, type SdkBatchEvent } from "./server.js";
import {
  CachedModelPricingProvider,
  type ApiKeyAuthenticator,
  ClickHouseHttpSink,
  CompositeApiKeyAuthenticator,
  MinioBlobStoreAdapter,
  PostgresApiKeyAuthenticator,
  PostgresDeadLetterSink,
  StaticApiKeyAuthenticator,
} from "./storage/adapters.js";

function parseRedisConnection(redisUrl: string): { host: string; port: number; password?: string } {
  const url = new URL(redisUrl);
  return {
    host: url.hostname || "localhost",
    port: url.port ? Number(url.port) : 6379,
    password: url.password ? decodeURIComponent(url.password) : undefined,
  };
}

function normalizeSdkBatchToClickHouse(
  projectId: string,
  events: SdkBatchEvent[],
): { traces: Trace[]; spans: Span[]; scores: Score[] } {
  const traces: Trace[] = [];
  const spans: Span[] = [];
  const scores: Score[] = [];
  const now = new Date().toISOString();

  for (const evt of events) {
    const b = evt.body;
    if (evt.type === "trace-create") {
      const id = String(b["id"] ?? evt.id).padEnd(32, "0").slice(0, 32);
      traces.push({
        project_id: projectId,
        id,
        timestamp: String(b["timestamp"] ?? evt.timestamp ?? now),
        end_time: typeof b["endTime"] === "string" ? b["endTime"] : null,
        latency_ms: 0,
        name: String(b["name"] ?? "sdk.trace"),
        session_id: typeof b["sessionId"] === "string" ? b["sessionId"] : null,
        user_id: typeof b["userId"] === "string" ? b["userId"] : null,
        environment: String(b["environment"] ?? "default"),
        release: typeof b["release"] === "string" ? b["release"] : null,
        version: typeof b["version"] === "string" ? b["version"] : null,
        status: "OK",
        status_message: null,
        tags: Array.isArray(b["tags"]) ? b["tags"].map(String) : [],
        metadata: {},
        input: b["input"] !== undefined ? JSON.stringify(b["input"]) : null,
        output: b["output"] !== undefined ? JSON.stringify(b["output"]) : null,
        total_tokens: 0,
        total_cost_usd: "0.000000000000",
        is_public: 0,
        bookmarked: 0,
        created_at: now,
        updated_at: now,
        event_ts: now,
        is_deleted: 0,
      });
    } else if (evt.type === "score-create") {
      scores.push({
        project_id: projectId,
        id: String(b["id"] ?? evt.id),
        timestamp: evt.timestamp || now,
        trace_id: String(b["traceId"] ?? "0".repeat(32)),
        span_id: typeof b["observationId"] === "string" ? b["observationId"] : null,
        name: String(b["name"] ?? "score"),
        data_type: (b["dataType"] as Score["data_type"]) ?? "NUMERIC",
        value: typeof b["value"] === "number" ? b["value"] : 0,
        string_value: typeof b["value"] === "string" ? b["value"] : null,
        source: (b["source"] as Score["source"]) ?? "API",
        evaluator_id: null,
        config_id: null,
        queue_id: typeof b["queueId"] === "string" ? b["queueId"] : null,
        author_user_id: null,
        comment: typeof b["comment"] === "string" ? b["comment"] : null,
        metadata: {},
        created_at: now,
        updated_at: now,
        event_ts: now,
        is_deleted: 0,
      });
    } else if (
      evt.type === "span-create" ||
      evt.type === "generation-create" ||
      evt.type === "tool-create" ||
      evt.type === "agent-create" ||
      evt.type === "chain-create" ||
      evt.type === "retriever-create" ||
      evt.type === "guardrail-create"
    ) {
      const spanType: Span["span_type"] =
        evt.type === "generation-create"
          ? "LLM"
          : evt.type === "tool-create"
            ? "TOOL"
            : evt.type === "agent-create"
              ? "AGENT"
              : evt.type === "chain-create"
                ? "CHAIN"
                : evt.type === "retriever-create"
                  ? "RETRIEVER"
                  : evt.type === "guardrail-create"
                    ? "GUARDRAIL"
                    : "UNKNOWN";
      spans.push({
        project_id: projectId,
        id: String(b["id"] ?? evt.id).padEnd(16, "0").slice(0, 16),
        trace_id: String(b["traceId"] ?? "0".repeat(32)),
        parent_span_id:
          typeof b["parentObservationId"] === "string" ? b["parentObservationId"] : null,
        name: String(b["name"] ?? evt.type),
        span_type: spanType,
        start_time: String(b["startTime"] ?? evt.timestamp ?? now),
        end_time: typeof b["endTime"] === "string" ? b["endTime"] : null,
        completion_start_time:
          typeof b["completionStartTime"] === "string" ? b["completionStartTime"] : null,
        latency_ms: 0,
        status: b["level"] === "ERROR" ? "ERROR" : "OK",
        status_message: typeof b["statusMessage"] === "string" ? b["statusMessage"] : null,
        model_name: typeof b["model"] === "string" ? b["model"] : null,
        model_provider: null,
        model_parameters: b["modelParameters"] ? JSON.stringify(b["modelParameters"]) : null,
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        usage_details: {},
        cost_details: {},
        total_cost_usd: "0.000000000000",
        input: b["input"] !== undefined ? JSON.stringify(b["input"]) : null,
        output: b["output"] !== undefined ? JSON.stringify(b["output"]) : null,
        attributes: "{}",
        events: "[]",
        prompt_name: typeof b["promptName"] === "string" ? b["promptName"] : null,
        prompt_version: typeof b["promptVersion"] === "number" ? b["promptVersion"] : null,
        level: (b["level"] as Span["level"]) ?? "DEFAULT",
        tags: [],
        retrieval_documents: null,
        raw_blob_key: null,
        created_at: now,
        updated_at: now,
        event_ts: now,
        is_deleted: 0,
      });
    }
  }

  return { traces, spans, scores };
}

export interface WorkerRuntimeHandle {
  port: number;
  stop: () => Promise<void>;
}

export async function startWorkerRuntime(
  port = Number(process.env.WORKER_PORT ?? 4318),
): Promise<WorkerRuntimeHandle> {
  const env = loadStorageEnv();
  const pool = createPostgresPool({ connectionString: env.DATABASE_URL });
  const ch = createClickHouseClient({
    url: env.CLICKHOUSE_URL,
    database: env.CLICKHOUSE_DB,
    username: env.CLICKHOUSE_USER,
    password: env.CLICKHOUSE_PASSWORD,
  });
  const redis = createRedisClient({ url: env.REDIS_URL, lazyConnect: true });
  const minio = new MinioBlobStore({
    endpoint: env.MINIO_ENDPOINT,
    accessKeyId: env.MINIO_ROOT_USER,
    secretAccessKey: env.MINIO_ROOT_PASSWORD,
    bucket: env.MINIO_BUCKET,
  });

  await minio.ensureBucket().catch((err: unknown) => {
    console.warn("[rea-oea/worker] MinIO bucket check deferred:", err);
  });

  const redisConn = parseRedisConnection(env.REDIS_URL);
  const pricingCache = new ModelPricingCache({ redis });

  // The well-known seed secret must never authenticate in production unless
  // explicitly opted in — otherwise it is a permanent backdoor that survives
  // database key rotation/revocation.
  const seedKeyAllowed =
    process.env.NODE_ENV !== "production" || process.env.REA_ALLOW_SEED_KEY === "true";
  const authenticators: ApiKeyAuthenticator[] = [new PostgresApiKeyAuthenticator(pool)];
  if (seedKeyAllowed) {
    authenticators.push(
      new StaticApiKeyAuthenticator([{ secretKey: SEED_SECRET_KEY, projectId: SEED_PROJECT_ID }]),
    );
  } else {
    console.warn(
      "[rea-oea/worker] NODE_ENV=production: well-known seed API key is DISABLED (set REA_ALLOW_SEED_KEY=true to override).",
    );
  }
  const authenticator = new CompositeApiKeyAuthenticator(authenticators);

  const blobStore = new MinioBlobStoreAdapter(minio);
  const dispatcher = new BullMqIngestionDispatcher(redisConn);
  const olapSink = new ClickHouseHttpSink({
    url: env.CLICKHOUSE_URL,
    database: env.CLICKHOUSE_DB,
    username: env.CLICKHOUSE_USER,
    password: env.CLICKHOUSE_PASSWORD,
  });
  const pricingProvider = new CachedModelPricingProvider(pool, pricingCache);
  const deadLetterSink = new PostgresDeadLetterSink(pool);

  const evalStore = new PostgresClickHouseEvalStore(pool, ch);
  const onlineEvalRunner = new OnlineEvalRunner(evalStore);

  const processor = new IngestionProcessor({
    blobStore,
    olapSink,
    pricingProvider,
    deadLetterSink,
    onBatchProcessed: async (batch) => {
      try {
        await onlineEvalRunner.evaluateBatch(batch);
      } catch (err) {
        console.warn("[rea-oea/worker] Online eval hook failed (non-fatal):", err);
      }
    },
  });

  const { primaryWorker, secondaryWorker } = startIngestionWorkers(redisConn, processor);

  const server = createOtlpIngestionServer({
    authenticator,
    blobStore,
    dispatcher,
    sdkBatchHandler: async (projectId, events) => {
      const normalized = normalizeSdkBatchToClickHouse(projectId, events);
      await Promise.all([
        insertTraces(ch, normalized.traces),
        insertSpans(ch, normalized.spans),
        insertScores(ch, normalized.scores),
      ]);
    },
  });

  await new Promise<void>((resolve) => {
    server.listen(port, () => resolve());
  });

  console.log(`[rea-oea/worker] OTLP receiver listening on :${port} (primary + secondary BullMQ active)`);

  return {
    port,
    stop: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all([
        primaryWorker.close(),
        secondaryWorker.close(),
        dispatcher.close(),
        pool.end(),
        ch.close(),
        minio.close(),
      ]);
      redis.disconnect();
    },
  };
}
