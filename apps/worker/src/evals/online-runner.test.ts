import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Score } from "@rea-oea/shared";
import { OnlineEvalRunner, type OnlineEvalExecutionLog, type OnlineEvalStore } from "./online-runner.js";
import {
  InMemoryIngestionDispatcher,
  IngestionProcessor,
} from "../queues/ingestion-queue.js";
import { createOtlpRequestHandler, type SdkBatchEvent } from "../server.js";
import {
  DEFAULT_MODEL_PRICING_RATES,
  InMemoryBlobStore,
  InMemoryOlapSink,
  StaticApiKeyAuthenticator,
  StaticModelPricingProvider,
} from "../storage/adapters.js";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../../..");
const SAMPLE_OTLP = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "docs/contracts/otlp-trace.sample.json"), "utf8"),
);

describe("OnlineEvalRunner & SDK batch ingestion wiring", () => {
  it("samples ingested batches against eval_rules and writes EVAL scores", async () => {
    const writtenScores: Score[] = [];
    const loggedExecutions: OnlineEvalExecutionLog[] = [];

    const store: OnlineEvalStore = {
      async getActiveRulesWithEvaluators() {
        return [
          {
            rule: {
              id: "rule_latency",
              evaluator_id: "eval_latency_sla",
              status: "ACTIVE",
              sampling_rate: "1.0000",
              filter_json: [],
            },
            evaluator: {
              id: "eval_latency_sla",
              name: "Latency SLA",
              kind: "CODE",
              score_name: "latency_sla",
              score_data_type: "BOOLEAN",
              config: {
                source: "return { passed: Number(input.latency_ms) <= 3000, score: Number(input.latency_ms) <= 3000 ? 1 : 0 };",
              },
            },
          },
          {
            rule: {
              id: "rule_error_only",
              evaluator_id: "eval_json",
              status: "ACTIVE",
              sampling_rate: "1.0000",
              filter_json: [
                {
                  operator: "AND",
                  conditions: [{ field: "status", operator: "EQ", value: "ERROR" }],
                },
              ],
            },
            evaluator: {
              id: "eval_json",
              name: "JSON Check",
              kind: "JSON_SCHEMA",
              score_name: "json_valid",
              score_data_type: "BOOLEAN",
              config: { schema: { required: ["answer"] } },
            },
          },
        ];
      },
      async writeScores(scores) {
        writtenScores.push(...scores);
      },
      async recordExecution(entry) {
        loggedExecutions.push(entry);
      },
    };

    const runner = new OnlineEvalRunner(store, { randomFn: () => 0 });
    const blobStore = new InMemoryBlobStore();
    const olapSink = new InMemoryOlapSink();
    const pricingProvider = new StaticModelPricingProvider(DEFAULT_MODEL_PRICING_RATES);

    await blobStore.put(
      "raw/proj_seed_default/batch.json",
      Buffer.from(JSON.stringify(SAMPLE_OTLP), "utf8"),
      "application/json",
    );

    const processor = new IngestionProcessor({
      blobStore,
      olapSink,
      pricingProvider,
      onBatchProcessed: async (batch) => {
        await runner.evaluateBatch(batch);
      },
    });

    await processor.process({
      batchId: "batch-eval-1",
      projectId: "proj_seed_default",
      rawBlobKey: "raw/proj_seed_default/batch.json",
      contentType: "application/json",
      receivedAt: new Date().toISOString(),
      highThroughput: false,
    });

    expect(writtenScores).toHaveLength(1);
    expect(writtenScores[0]?.name).toBe("latency_sla");
    expect(writtenScores[0]?.value).toBe(1);
    expect(writtenScores[0]?.source).toBe("EVAL");
    expect(loggedExecutions).toHaveLength(1);
    expect(loggedExecutions[0]?.status).toBe("COMPLETED");
  });

  it("forwards valid SDK batch events on /api/public/ingestion to sdkBatchHandler", async () => {
    const received: Array<{ projectId: string; events: SdkBatchEvent[] }> = [];
    const handler = createOtlpRequestHandler({
      authenticator: new StaticApiKeyAuthenticator([
        { secretKey: "sk-rea-test-secret-000001", projectId: "proj_seed_default" },
      ]),
      blobStore: new InMemoryBlobStore(),
      dispatcher: new InMemoryIngestionDispatcher(),
      sdkBatchHandler: async (projectId, events) => {
        received.push({ projectId, events });
      },
    });

    const req = Readable.from([
      Buffer.from(
        JSON.stringify({
          batch: [
            {
              id: "evt_ok",
              type: "trace-create",
              timestamp: new Date().toISOString(),
              body: { id: "4bf92f3577b34da6a3ce929d0e0e4736", name: "sdk.run" },
            },
            { bad: true },
          ],
        }),
      ),
    ]) as unknown as IncomingMessage;
    req.method = "POST";
    req.url = "/api/public/ingestion";
    req.headers = {
      "content-type": "application/json",
      authorization: "Bearer sk-rea-test-secret-000001",
    };

    let statusCode = 0;
    let rawResponse = "";
    const res = {
      writeHead(code: number) {
        statusCode = code;
        return this;
      },
      end(chunk?: unknown) {
        if (chunk) rawResponse += String(chunk);
        return this;
      },
    } as unknown as ServerResponse;

    await handler(req, res);

    expect(statusCode).toBe(207);
    const body = JSON.parse(rawResponse) as {
      successes: Array<{ id: string }>;
      errors: Array<{ status: number }>;
    };
    expect(body.successes).toHaveLength(1);
    expect(body.errors).toHaveLength(1);
    expect(received).toHaveLength(1);
    expect(received[0]?.projectId).toBe("proj_seed_default");
    expect(received[0]?.events[0]?.id).toBe("evt_ok");
  });
});
