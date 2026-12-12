import {
  createClickHouseClient,
  createPostgresPool,
  createRedisClient,
  MinioBlobStore,
  PromptVersionCache,
  type ClickHouseClient,
  type PostgresPool,
  type Redis,
} from "@rea-oea/shared";

let pgPool: PostgresPool | null = null;
let chClient: ClickHouseClient | null = null;
let redisClient: Redis | null = null;
let minioStore: MinioBlobStore | null = null;
let promptCache: PromptVersionCache | null = null;

export function getWebPgPool(): PostgresPool | null {
  if (!process.env.DATABASE_URL) return null;
  if (!pgPool) {
    pgPool = createPostgresPool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 1500,
    });
  }
  return pgPool;
}

export function getWebClickHouseClient(): ClickHouseClient | null {
  if (!process.env.CLICKHOUSE_URL) return null;
  if (!chClient) {
    chClient = createClickHouseClient({
      url: process.env.CLICKHOUSE_URL,
      database: process.env.CLICKHOUSE_DB ?? "rea_oea",
      username: process.env.CLICKHOUSE_USER ?? "rea_oea",
      password: process.env.CLICKHOUSE_PASSWORD ?? "rea_oea_local",
    });
  }
  return chClient;
}

export function getWebRedisClient(): Redis | null {
  if (!process.env.REDIS_URL) return null;
  if (!redisClient) {
    redisClient = createRedisClient({
      url: process.env.REDIS_URL,
      lazyConnect: true,
      connectTimeout: 1000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  }
  return redisClient;
}

export function getWebMinioStore(): MinioBlobStore | null {
  if (!process.env.MINIO_ENDPOINT) return null;
  if (!minioStore) {
    minioStore = new MinioBlobStore({
      endpoint: process.env.MINIO_ENDPOINT,
      accessKeyId: process.env.MINIO_ROOT_USER ?? "rea_oea",
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? "rea_oea_local",
      bucket: process.env.MINIO_BUCKET ?? "rea-oea-blobs",
    });
  }
  return minioStore;
}

export function getWebPromptCache(): PromptVersionCache {
  if (!promptCache) {
    promptCache = new PromptVersionCache({ redis: getWebRedisClient() });
  }
  return promptCache;
}

export type BackendProbeStatus = "connected" | "unconfigured" | "unreachable";

export interface LiveBackendsReport {
  postgres: BackendProbeStatus;
  clickhouse: BackendProbeStatus;
  redis: BackendProbeStatus;
  minio: BackendProbeStatus;
}

export async function probeLiveBackends(): Promise<LiveBackendsReport> {
  const probePg = async (): Promise<BackendProbeStatus> => {
    const pool = getWebPgPool();
    if (!pool) return "unconfigured";
    try {
      await pool.query("SELECT 1");
      return "connected";
    } catch {
      return "unreachable";
    }
  };

  const probeCh = async (): Promise<BackendProbeStatus> => {
    const ch = getWebClickHouseClient();
    if (!ch) return "unconfigured";
    try {
      const ok = await ch.ping();
      return ok.success ? "connected" : "unreachable";
    } catch {
      return "unreachable";
    }
  };

  const probeRedis = async (): Promise<BackendProbeStatus> => {
    const redis = getWebRedisClient();
    if (!redis) return "unconfigured";
    try {
      const pong = await redis.ping();
      return pong === "PONG" ? "connected" : "unreachable";
    } catch {
      return "unreachable";
    }
  };

  const probeMinio = async (): Promise<BackendProbeStatus> => {
    const minio = getWebMinioStore();
    if (!minio) return "unconfigured";
    try {
      await minio.ensureBucket();
      return "connected";
    } catch {
      return "unreachable";
    }
  };

  const [postgres, clickhouse, redis, minio] = await Promise.all([
    probePg(),
    probeCh(),
    probeRedis(),
    probeMinio(),
  ]);

  return { postgres, clickhouse, redis, minio };
}
