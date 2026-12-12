import { createHash } from "node:crypto";
import {
  listModelPricingForProject,
  ModelPricingCache,
  parseAuthorizationHeader,
  type MinioBlobStore,
  type PostgresPool,
} from "@rea-oea/shared";
import type { ModelPricingRate, NormalizedBatch } from "../otlp/types.js";

export interface AuthContext {
  projectId: string;
  highThroughput: boolean;
}

export interface ApiKeyAuthenticator {
  authenticate(authHeader: string | undefined): Promise<AuthContext | null>;
}

export interface BlobStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
}

export interface OlapSink {
  writeBatch(batch: NormalizedBatch): Promise<void>;
}

export interface DeadLetterSink {
  recordFailure(entry: {
    projectId: string;
    batchId: string;
    rawBlobKey: string;
    errorCode: string;
    errorMessage: string;
    retryCount: number;
  }): Promise<void>;
}

export interface ModelPricingProvider {
  getPricingRates(projectId: string): Promise<ModelPricingRate[]>;
}

export function sha256Hex(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function extractSecretFromAuthHeader(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (trimmed.toLowerCase().startsWith("bearer ")) {
    const token = trimmed.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  if (trimmed.toLowerCase().startsWith("basic ")) {
    const encoded = trimmed.slice(6).trim();
    try {
      const decoded = Buffer.from(encoded, "base64").toString("utf8");
      const sep = decoded.indexOf(":");
      if (sep === -1) return null;
      const secret = decoded.slice(sep + 1).trim();
      return secret.length > 0 ? secret : null;
    } catch {
      return null;
    }
  }
  return null;
}

export class StaticApiKeyAuthenticator implements ApiKeyAuthenticator {
  private readonly byHash = new Map<string, AuthContext>();

  constructor(entries: Array<{ secretKey: string; projectId: string; highThroughput?: boolean }>) {
    for (const entry of entries) {
      this.byHash.set(sha256Hex(entry.secretKey), {
        projectId: entry.projectId,
        highThroughput: entry.highThroughput ?? false,
      });
    }
  }

  async authenticate(authHeader: string | undefined): Promise<AuthContext | null> {
    const secret = extractSecretFromAuthHeader(authHeader);
    if (!secret) return null;
    return this.byHash.get(sha256Hex(secret)) ?? null;
  }
}

/**
 * Authenticates Bearer/Basic `sk-rea-*` tokens against PostgreSQL `api_keys` + `projects`,
 * caching verified hashes for 60s to avoid per-batch OLTP pressure.
 */
export class PostgresApiKeyAuthenticator implements ApiKeyAuthenticator {
  private readonly cache = new Map<string, { ctx: AuthContext; expiresAt: number }>();

  constructor(
    private readonly pool: PostgresPool,
    private readonly ttlMs = 60_000,
  ) {}

  async authenticate(authHeader: string | undefined): Promise<AuthContext | null> {
    const parsed = parseAuthorizationHeader(authHeader);
    const secret = parsed?.secretKey ?? extractSecretFromAuthHeader(authHeader);
    if (!secret) return null;

    const hash = sha256Hex(secret);
    const now = Date.now();
    const cached = this.cache.get(hash);
    if (cached && now < cached.expiresAt) {
      return cached.ctx;
    }

    const res = await this.pool.query<{ project_id: string; high_throughput: boolean }>(
      `SELECT ak.project_id, p.high_throughput
       FROM api_keys ak
       JOIN projects p ON p.id = ak.project_id
       WHERE ak.secret_key_sha256 = $1
         AND ak.revoked_at IS NULL
         AND p.deleted_at IS NULL
         AND (ak.expires_at IS NULL OR ak.expires_at > NOW())
       LIMIT 1`,
      [hash],
    );
    const row = res.rows[0];
    if (!row) return null;

    const ctx: AuthContext = {
      projectId: row.project_id,
      highThroughput: Boolean(row.high_throughput),
    };
    this.cache.set(hash, { ctx, expiresAt: now + this.ttlMs });
    return ctx;
  }
}

export class CompositeApiKeyAuthenticator implements ApiKeyAuthenticator {
  constructor(private readonly authenticators: ApiKeyAuthenticator[]) {}

  async authenticate(authHeader: string | undefined): Promise<AuthContext | null> {
    for (const auth of this.authenticators) {
      try {
        const hit = await auth.authenticate(authHeader);
        if (hit) return hit;
      } catch {
        continue;
      }
    }
    return null;
  }
}

export class InMemoryBlobStore implements BlobStore {
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(key, { body: Uint8Array.from(body), contentType });
  }

  async get(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    return this.objects.get(key) ?? null;
  }
}

export class MinioBlobStoreAdapter implements BlobStore {
  constructor(private readonly store: MinioBlobStore) {}

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.store.putObject(key, body, contentType);
  }

  async get(key: string): Promise<{ body: Uint8Array; contentType: string } | null> {
    try {
      const buf = await this.store.getObjectBuffer(key);
      return {
        body: new Uint8Array(buf),
        contentType: key.endsWith(".pb") ? "application/x-protobuf" : "application/json",
      };
    } catch {
      return null;
    }
  }
}

export class InMemoryOlapSink implements OlapSink {
  readonly traces: NormalizedBatch["traces"] = [];
  readonly spans: NormalizedBatch["spans"] = [];

  async writeBatch(batch: NormalizedBatch): Promise<void> {
    this.traces.push(...batch.traces);
    this.spans.push(...batch.spans);
  }
}

export class ClickHouseHttpSink implements OlapSink {
  constructor(
    private readonly config: {
      url: string;
      database?: string;
      username?: string;
      password?: string;
    },
  ) {}

  async insertJsonEachRow(table: string, rows: unknown[]): Promise<void> {
    if (rows.length === 0) return;
    const ndjson = rows.map((r) => JSON.stringify(r)).join("\n");
    const db = this.config.database ?? "default";
    const endpoint = new URL(this.config.url);
    endpoint.searchParams.set("database", db);
    endpoint.searchParams.set("date_time_input_format", "best_effort");
    endpoint.searchParams.set("query", `INSERT INTO ${table} FORMAT JSONEachRow`);

    const headers: Record<string, string> = { "content-type": "application/x-ndjson" };
    if (this.config.username) {
      const token = Buffer.from(`${this.config.username}:${this.config.password ?? ""}`).toString(
        "base64",
      );
      headers.authorization = `Basic ${token}`;
    }

    const res = await fetch(endpoint, { method: "POST", headers, body: ndjson });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`ClickHouse insert into ${table} failed (${res.status}): ${text}`);
    }
  }

  async writeBatch(batch: NormalizedBatch): Promise<void> {
    await this.insertJsonEachRow("traces", batch.traces);
    await this.insertJsonEachRow("spans", batch.spans);
  }
}

export class PostgresDeadLetterSink implements DeadLetterSink {
  constructor(private readonly pool: PostgresPool) {}

  async recordFailure(entry: {
    projectId: string;
    batchId: string;
    rawBlobKey: string;
    errorCode: string;
    errorMessage: string;
    retryCount: number;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO ingestion_errors (
         id, project_id, batch_id, raw_blob_key, error_code, error_message, retry_count
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        `err_${entry.batchId}_${entry.retryCount}`,
        entry.projectId,
        entry.batchId,
        entry.rawBlobKey,
        entry.errorCode,
        entry.errorMessage,
        entry.retryCount,
      ],
    );
  }
}

export class StaticModelPricingProvider implements ModelPricingProvider {
  constructor(private readonly rates: ModelPricingRate[]) {}

  async getPricingRates(): Promise<ModelPricingRate[]> {
    return this.rates;
  }
}

/**
 * Loads `model_pricing` via ADR-004 3-layer SWR + Redis epoch cache with fallback to defaults.
 */
export class CachedModelPricingProvider implements ModelPricingProvider {
  constructor(
    private readonly pool: PostgresPool,
    private readonly cache: ModelPricingCache,
    private readonly fallbackRates: ModelPricingRate[] = DEFAULT_MODEL_PRICING_RATES,
  ) {}

  async getPricingRates(projectId: string): Promise<ModelPricingRate[]> {
    try {
      const res = await this.cache.getForProject(projectId, () =>
        listModelPricingForProject(this.pool, projectId),
      );
      const rows = res.value ?? [];
      if (rows.length === 0) return this.fallbackRates;
      return rows.map((row) => ({
        model_name: row.model_name,
        match_pattern: row.match_pattern,
        provider: row.provider ?? null,
        input_cost_per_token: Number(row.input_cost_per_token),
        output_cost_per_token: Number(row.output_cost_per_token),
        cache_read_cost_per_token: Number(row.cache_read_cost_per_token),
        cache_write_cost_per_token: Number(row.cache_write_cost_per_token),
        priority: row.priority,
      }));
    } catch {
      return this.fallbackRates;
    }
  }
}

export const DEFAULT_MODEL_PRICING_RATES: ModelPricingRate[] = [
  {
    model_name: "gpt-4o-mini",
    match_pattern: "^gpt-4o-mini",
    provider: "openai",
    input_cost_per_token: 0.00000015,
    output_cost_per_token: 0.0000006,
    cache_read_cost_per_token: 0.000000075,
    priority: 10,
  },
  {
    model_name: "gpt-4o",
    match_pattern: "^gpt-4o(?!-mini)",
    provider: "openai",
    input_cost_per_token: 0.0000025,
    output_cost_per_token: 0.00001,
    cache_read_cost_per_token: 0.00000125,
    priority: 20,
  },
  {
    model_name: "claude-3-5-sonnet",
    match_pattern: "^claude-3-5-sonnet",
    provider: "anthropic",
    input_cost_per_token: 0.000003,
    output_cost_per_token: 0.000015,
    cache_read_cost_per_token: 0.0000003,
    priority: 20,
  },
  {
    model_name: "gemini-2.5-flash",
    match_pattern: "^gemini-2\\.5-flash",
    provider: "google",
    input_cost_per_token: 0.00000015,
    output_cost_per_token: 0.0000006,
    priority: 20,
  },
];
