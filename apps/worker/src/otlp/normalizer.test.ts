import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeOtlpTraceRequest } from "./normalizer.js";
import { decodeOtlpTraceProtobuf, encodeOtlpTraceProtobuf } from "./protobuf.js";
import { otlpExportTraceRequestSchema } from "./types.js";
import {
  InMemoryIngestionDispatcher,
  IngestionProcessor,
  PRIMARY_INGESTION_QUEUE,
  SECONDARY_INGESTION_QUEUE,
} from "../queues/ingestion-queue.js";
import {
  DEFAULT_MODEL_PRICING_RATES,
  InMemoryBlobStore,
  InMemoryOlapSink,
  StaticModelPricingProvider,
} from "../storage/adapters.js";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../../../..");
const SAMPLE_OTLP = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "docs/contracts/otlp-trace.sample.json"), "utf8"),
);
const EXPECTED_NORMALIZED = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "docs/contracts/normalized-span.expected.json"), "utf8"),
);

describe("OTLP Normalization — Golden Contract Fixture", () => {
  it("normalizes docs/contracts/otlp-trace.sample.json to match normalized-span.expected.json", () => {
    const parsed = otlpExportTraceRequestSchema.parse(SAMPLE_OTLP);
    const result = normalizeOtlpTraceRequest(parsed, {
      projectId: EXPECTED_NORMALIZED.project_id,
      pricingRates: DEFAULT_MODEL_PRICING_RATES,
    });

    expect(result.traces).toHaveLength(1);
    expect(result.traces[0]).toMatchObject(EXPECTED_NORMALIZED.trace);
    expect(result.spans).toHaveLength(EXPECTED_NORMALIZED.spans.length);
    for (let i = 0; i < EXPECTED_NORMALIZED.spans.length; i++) {
      expect(result.spans[i]).toMatchObject(EXPECTED_NORMALIZED.spans[i]);
    }
  });

  it("decodes application/x-protobuf wire format back to identical normalized traces & spans", () => {
    const parsed = otlpExportTraceRequestSchema.parse(SAMPLE_OTLP);
    const wireBytes = encodeOtlpTraceProtobuf(parsed);
    const decoded = decodeOtlpTraceProtobuf(wireBytes);

    const result = normalizeOtlpTraceRequest(decoded, {
      projectId: EXPECTED_NORMALIZED.project_id,
      pricingRates: DEFAULT_MODEL_PRICING_RATES,
    });

    expect(result.traces[0]).toMatchObject(EXPECTED_NORMALIZED.trace);
    expect(result.spans).toHaveLength(4);
    expect(result.spans[3]).toMatchObject(EXPECTED_NORMALIZED.spans[3]);
  });

  it("routes standard vs high-throughput batches (ADR-003) and hydrates both JSON & protobuf blobs", async () => {
    const blobStore = new InMemoryBlobStore();
    const dispatcher = new InMemoryIngestionDispatcher();
    const olapSink = new InMemoryOlapSink();
    const pricingProvider = new StaticModelPricingProvider(DEFAULT_MODEL_PRICING_RATES);

    const jsonBytes = Buffer.from(JSON.stringify(SAMPLE_OTLP), "utf8");
    const pbBytes = encodeOtlpTraceProtobuf(otlpExportTraceRequestSchema.parse(SAMPLE_OTLP));

    await blobStore.put("raw/proj_seed_default/batch-1.json", jsonBytes, "application/json");
    await blobStore.put("raw/proj_high_vol/batch-2.pb", pbBytes, "application/x-protobuf");

    const q1 = await dispatcher.enqueue({
      batchId: "batch-1",
      projectId: "proj_seed_default",
      rawBlobKey: "raw/proj_seed_default/batch-1.json",
      contentType: "application/json",
      receivedAt: new Date().toISOString(),
      highThroughput: false,
    });
    const q2 = await dispatcher.enqueue({
      batchId: "batch-2",
      projectId: "proj_high_vol",
      rawBlobKey: "raw/proj_high_vol/batch-2.pb",
      contentType: "application/x-protobuf",
      receivedAt: new Date().toISOString(),
      highThroughput: true,
    });

    expect(q1.queueName).toBe(PRIMARY_INGESTION_QUEUE);
    expect(q2.queueName).toBe(SECONDARY_INGESTION_QUEUE);

    const processor = new IngestionProcessor({ blobStore, olapSink, pricingProvider });
    for (const job of dispatcher.jobs) {
      await processor.process(job.payload);
    }

    expect(olapSink.traces).toHaveLength(2);
    expect(olapSink.spans).toHaveLength(8);
    expect(olapSink.traces[0]).toMatchObject(EXPECTED_NORMALIZED.trace);
    expect(olapSink.traces[1]?.project_id).toBe("proj_high_vol");
  });
});
