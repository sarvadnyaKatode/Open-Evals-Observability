import { Redis, type RedisOptions } from "ioredis";
import { loadStorageEnv } from "./env.js";

export type { Redis, RedisOptions };

export interface CreateRedisConfig extends RedisOptions {
  url?: string;
}

export function createRedisClient(config: CreateRedisConfig = {}): Redis {
  const env = loadStorageEnv();
  const { url, ...rest } = config;
  return new Redis(url ?? env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    ...rest,
  });
}
