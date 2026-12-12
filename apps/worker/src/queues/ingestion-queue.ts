import { Queue, Worker, type ConnectionOptions, type Job } from "bullmq";
import { z } from "zod";
import { normalizeOtlpTraceRequest } from "../otlp/normalizer.js";
import { decodeOtlpTraceProtobuf } from "../otlp/protobuf.js";
import {
  ingestionJobPayloadSchema,
  otlpExportTraceRequestSchema,
  type IngestionJobPayload,
  type NormalizedBatch,
} from "../otlp/types.js";
import type {
  BlobStore,
  DeadLetterSink,
  ModelPricingProvider,
  OlapSink,
} from "../storage/adapters.js";

export const PRIMARY_INGESTION_QUEUE = "trace-ingestion";
export const SECONDARY_INGESTION_QUEUE = "trace-ingestion-secondary";

export const queueConnectionSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().positive(),
  password: z.string().optional(),
});

export interface IngestionQueueDispatcher {
  enqueue(payload: IngestionJobPayload): Promise<{ queueName: string; jobId: string }>;
}

export class BullMqIngestionDispatcher implements IngestionQueueDispatcher {
  readonly primaryQueue: Queue<IngestionJobPayload>;
  readonly secondaryQueue: Queue<IngestionJobPayload>;

  constructor(connection: ConnectionOptions) {
    const defaultJobOptions = {
      attempts: 5,
      backoff: { type: "exponential" as const, delay: 1000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    };
    this.primaryQueue = new Queue<IngestionJobPayload>(PRIMARY_INGESTION_QUEUE, {
      connection,
      defaultJobOptions,
    });
    this.secondaryQueue = new Queue<IngestionJobPayload>(SECONDARY_INGESTION_QUEUE, {
      connection,
      defaultJobOptions,
    });
  }

  async enqueue(payload: IngestionJobPayload): Promise<{ queueName: string; jobId: string }> {
    const parsed = ingestionJobPayloadSchema.parse(payload);
    const target = parsed.highThroughput ? this.secondaryQueue : this.primaryQueue;
    const queueName = parsed.highThroughput ? SECONDARY_INGESTION_QUEUE : PRIMARY_INGESTION_QUEUE;
    const job = await target.add("otlp-trace-batch", parsed, {
      jobId: `${parsed.projectId}:${parsed.batchId}`,
    });
    return { queueName, jobId: job.id ?? parsed.batchId };
  }

  async close(): Promise<void> {
    await Promise.all([this.primaryQueue.close(), this.secondaryQueue.close()]);
  }
}

export class InMemoryIngestionDispatcher implements IngestionQueueDispatcher {
  readonly jobs: Array<{ queueName: string; payload: IngestionJobPayload }> = [];

  async enqueue(payload: IngestionJobPayload): Promise<{ queueName: string; jobId: string }> {
    const parsed = ingestionJobPayloadSchema.parse(payload);
    const queueName = parsed.highThroughput ? SECONDARY_INGESTION_QUEUE : PRIMARY_INGESTION_QUEUE;
    this.jobs.push({ queueName, payload: parsed });
    return { queueName, jobId: parsed.batchId };
  }
}

export interface IngestionProcessorDeps {
  blobStore: BlobStore;
  olapSink: OlapSink;
  pricingProvider: ModelPricingProvider;
  deadLetterSink?: DeadLetterSink;
  onBatchProcessed?: (batch: NormalizedBatch) => Promise<void>;
}

export class IngestionProcessor {
  constructor(private readonly deps: IngestionProcessorDeps) {}

  async process(rawPayload: IngestionJobPayload, retryCount = 0): Promise<NormalizedBatch> {
    const job = ingestionJobPayloadSchema.parse(rawPayload);
    try {
      const blob = await this.deps.blobStore.get(job.rawBlobKey);
      if (!blob) {
        throw new Error(`Raw OTLP blob not found at key: ${job.rawBlobKey}`);
      }

      const rawReq =
        job.contentType === "application/x-protobuf"
          ? decodeOtlpTraceProtobuf(blob.body)
          : JSON.parse(Buffer.from(blob.body).toString("utf8"));

      const parsedReq = otlpExportTraceRequestSchema.parse(rawReq);
      const pricingRates = await this.deps.pricingProvider.getPricingRates(job.projectId);
      const batch = normalizeOtlpTraceRequest(parsedReq, {
        projectId: job.projectId,
        rawBlobKey: job.rawBlobKey,
        pricingRates,
      });

      await this.deps.olapSink.writeBatch(batch);

      if (this.deps.onBatchProcessed) {
        await this.deps.onBatchProcessed(batch);
      }

      return batch;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (this.deps.deadLetterSink) {
        await this.deps.deadLetterSink.recordFailure({
          projectId: job.projectId,
          batchId: job.batchId,
          rawBlobKey: job.rawBlobKey,
          errorCode: "INGESTION_PROCESS_ERROR",
          errorMessage: message,
          retryCount,
        });
      }
      throw err;
    }
  }
}

export function startIngestionWorkers(
  connection: ConnectionOptions,
  processor: IngestionProcessor,
  options?: { primaryConcurrency?: number; secondaryConcurrency?: number },
): { primaryWorker: Worker<IngestionJobPayload>; secondaryWorker: Worker<IngestionJobPayload> } {
  const handleJob = async (job: Job<IngestionJobPayload>) => {
    await processor.process(job.data, job.attemptsMade);
  };

  const primaryWorker = new Worker<IngestionJobPayload>(PRIMARY_INGESTION_QUEUE, handleJob, {
    connection,
    concurrency: options?.primaryConcurrency ?? 8,
  });

  const secondaryWorker = new Worker<IngestionJobPayload>(SECONDARY_INGESTION_QUEUE, handleJob, {
    connection,
    concurrency: options?.secondaryConcurrency ?? 2,
  });

  return { primaryWorker, secondaryWorker };
}
