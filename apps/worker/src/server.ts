import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createGunzip } from "node:zlib";
import { z } from "zod";
import type { IngestionQueueDispatcher } from "./queues/ingestion-queue.js";
import type { ApiKeyAuthenticator, BlobStore } from "./storage/adapters.js";

export const sdkBatchEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  timestamp: z.string().min(1),
  body: z.record(z.string(), z.unknown()),
});

export type SdkBatchEvent = z.infer<typeof sdkBatchEventSchema>;

const sdkBatchRequestSchema = z.object({
  batch: z.array(z.unknown()),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export interface OtlpServerDeps {
  authenticator: ApiKeyAuthenticator;
  blobStore: BlobStore;
  dispatcher: IngestionQueueDispatcher;
  sdkBatchHandler?: (projectId: string, events: SdkBatchEvent[]) => Promise<void>;
  maxBodyBytes?: number;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

/**
 * Reads a request body with a hard cap on bytes. When the body is gzipped,
 * the cap applies to the DECOMPRESSED size as well (streamed through zlib
 * with a running byte count) so a small compressed payload cannot expand
 * into an unbounded allocation (gzip-bomb DoS). Exceeding either cap throws
 * Error("PAYLOAD_TOO_LARGE").
 */
async function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const encoding = req.headers["content-encoding"]?.toLowerCase();

  if (encoding === "gzip") {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let compressedTotal = 0;
    let decompressedTotal = 0;
    const decompressedPromise = (async (): Promise<Buffer> => {
      for await (const chunk of gunzip) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        decompressedTotal += buf.length;
        if (decompressedTotal > maxBytes) {
          throw new Error("PAYLOAD_TOO_LARGE");
        }
        chunks.push(buf);
      }
      return Buffer.concat(chunks);
    })();
    // Avoid an unhandled rejection if the write side fails first.
    decompressedPromise.catch(() => undefined);
    try {
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        compressedTotal += buf.length;
        if (compressedTotal > maxBytes) {
          gunzip.destroy();
          throw new Error("PAYLOAD_TOO_LARGE");
        }
        gunzip.write(buf);
      }
      gunzip.end();
    } catch (err) {
      gunzip.destroy();
      throw err;
    }
    return decompressedPromise;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function buildBlobKey(projectId: string, batchId: string, ext: "json" | "pb"): string {
  const day = new Date().toISOString().slice(0, 10);
  return `raw/${projectId}/${day}/${batchId}.${ext}`;
}

export function createOtlpRequestHandler(deps: OtlpServerDeps) {
  const maxBodyBytes = deps.maxBodyBytes ?? 10 * 1024 * 1024; // 10 MB

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && (url.pathname === "/health" || url.pathname === "/api/public/health")) {
        sendJson(res, 200, { status: "ok", service: "rea-oea-worker" });
        return;
      }

      if (
        req.method === "POST" &&
        (url.pathname === "/api/public/otel/v1/traces" || url.pathname === "/api/public/otlp/v1/traces")
      ) {
        const auth = await deps.authenticator.authenticate(req.headers.authorization);
        if (!auth) {
          sendJson(res, 401, { error: "Unauthorized: invalid or missing API key" });
          return;
        }

        const rawContentType = ((req.headers["content-type"] ?? "application/json").split(";")[0] ?? "")
          .trim()
          .toLowerCase();

        if (rawContentType !== "application/json" && rawContentType !== "application/x-protobuf") {
          sendJson(res, 415, { error: `Unsupported Content-Type: ${rawContentType}` });
          return;
        }

        let body: Buffer;
        try {
          body = await readBody(req, maxBodyBytes);
        } catch (err) {
          if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
            sendJson(res, 413, { error: "Payload exceeds maximum allowed size" });
            return;
          }
          sendJson(res, 400, { error: "Failed to read request body" });
          return;
        }

        if (body.length === 0) {
          sendJson(res, 400, { error: "Empty OTLP trace payload" });
          return;
        }

        const batchId = randomUUID();
        const ext = rawContentType === "application/x-protobuf" ? "pb" : "json";
        const rawBlobKey = buildBlobKey(auth.projectId, batchId, ext);

        await deps.blobStore.put(rawBlobKey, body, rawContentType);

        const enqueued = await deps.dispatcher.enqueue({
          batchId,
          projectId: auth.projectId,
          rawBlobKey,
          contentType: rawContentType,
          receivedAt: new Date().toISOString(),
          highThroughput: auth.highThroughput,
        });

        sendJson(res, 200, {
          partialSuccess: {},
          batchId,
          queue: enqueued.queueName,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/public/ingestion") {
        const auth = await deps.authenticator.authenticate(req.headers.authorization);
        if (!auth) {
          sendJson(res, 401, { error: "Unauthorized: invalid or missing API key" });
          return;
        }

        const body = await readBody(req, maxBodyBytes);
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(body.toString("utf8"));
        } catch {
          sendJson(res, 400, { error: "Invalid JSON body" });
          return;
        }

        const envelope = sdkBatchRequestSchema.safeParse(parsedJson);
        if (!envelope.success) {
          sendJson(res, 400, { error: "Invalid SDK batch envelope", details: envelope.error.issues });
          return;
        }

        const validEvents: SdkBatchEvent[] = [];
        const successes: Array<{ id: string; status: number }> = [];
        const errors: Array<{ id: string; status: number; message: string }> = [];

        for (let i = 0; i < envelope.data.batch.length; i++) {
          const item = envelope.data.batch[i];
          const resItem = sdkBatchEventSchema.safeParse(item);
          if (resItem.success) {
            validEvents.push(resItem.data);
            successes.push({ id: resItem.data.id, status: 201 });
          } else {
            const fallbackId =
              typeof item === "object" && item !== null && "id" in item
                ? String((item as Record<string, unknown>).id)
                : `index_${i}`;
            errors.push({
              id: fallbackId,
              status: 400,
              message: resItem.error.issues.map((iss) => iss.message).join("; "),
            });
          }
        }

        if (validEvents.length > 0 && deps.sdkBatchHandler) {
          await deps.sdkBatchHandler(auth.projectId, validEvents);
        }

        sendJson(res, 207, { successes, errors });
        return;
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 500, { error: message });
    }
  };
}

export function createOtlpIngestionServer(deps: OtlpServerDeps): Server {
  return createServer(createOtlpRequestHandler(deps));
}
