import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createOtlpRequestHandler } from "./server.js";
import { InMemoryIngestionDispatcher } from "./queues/ingestion-queue.js";
import {
  InMemoryBlobStore,
  StaticApiKeyAuthenticator,
} from "./storage/adapters.js";

function mockExchange(body: Buffer, headers: Record<string, string>) {
  const req = Readable.from([body]) as unknown as IncomingMessage;
  req.method = "POST";
  req.url = "/api/public/otel/v1/traces";
  req.headers = headers;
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
  return { req, res, status: () => statusCode, raw: () => rawResponse };
}

describe("OTLP HTTP server hardening", () => {
  const deps = {
    authenticator: new StaticApiKeyAuthenticator([
      { secretKey: "sk-rea-test-secret-000001", projectId: "proj_seed_default" },
    ]),
    blobStore: new InMemoryBlobStore(),
    dispatcher: new InMemoryIngestionDispatcher(),
    maxBodyBytes: 1024,
  };
  const authHeaders = {
    "content-type": "application/json",
    authorization: "Bearer sk-rea-test-secret-000001",
  };

  it("rejects a gzip bomb whose decompressed size exceeds the cap (413)", async () => {
    const handler = createOtlpRequestHandler(deps);
    // ~100KB of highly compressible JSON gzips to well under the 1KB cap,
    // but decompresses far beyond it.
    const bomb = gzipSync(Buffer.from(JSON.stringify({ resourceSpans: "x".repeat(100_000) })));
    expect(bomb.length).toBeLessThan(1024);
    const { req, res, status } = mockExchange(bomb, {
      ...authHeaders,
      "content-encoding": "gzip",
    });
    await handler(req, res);
    expect(status()).toBe(413);
  });

  it("accepts a small gzipped payload within the cap (200)", async () => {
    const handler = createOtlpRequestHandler(deps);
    const payload = gzipSync(Buffer.from(JSON.stringify({ resourceSpans: [] })));
    const { req, res, status } = mockExchange(payload, {
      ...authHeaders,
      "content-encoding": "gzip",
    });
    await handler(req, res);
    expect(status()).toBe(200);
  });

  it("rejects unauthenticated OTLP posts (401)", async () => {
    const handler = createOtlpRequestHandler(deps);
    const { req, res, status } = mockExchange(
      Buffer.from(JSON.stringify({ resourceSpans: [] })),
      { "content-type": "application/json" },
    );
    await handler(req, res);
    expect(status()).toBe(401);
  });
});
