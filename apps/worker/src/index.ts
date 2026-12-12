import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BullMqIngestionDispatcher,
  PRIMARY_INGESTION_QUEUE,
  queueConnectionSchema,
} from "./queues/ingestion-queue.js";
import { startWorkerRuntime } from "./runtime.js";

export * from "./otlp/types.js";
export * from "./otlp/protobuf.js";
export * from "./otlp/normalizer.js";
export * from "./storage/adapters.js";
export * from "./queues/ingestion-queue.js";
export * from "./server.js";
export * from "./evals/metrics.js";
export * from "./evals/evaluators.js";
export * from "./evals/online-runner.js";
export * from "./runtime.js";

export const queueName = PRIMARY_INGESTION_QUEUE;

export function createIngestionQueue(connection: { host: string; port: number; password?: string }) {
  const parsed = queueConnectionSchema.parse(connection);
  return new BullMqIngestionDispatcher(parsed).primaryQueue;
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  startWorkerRuntime()
    .then((handle) => {
      const shutdown = () => {
        void handle.stop().finally(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err: unknown) => {
      console.error("[rea-oea/worker] Fatal startup error:", err);
      process.exitCode = 1;
    });
}
