import { z } from "zod";

export const storageEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://rea_oea:rea_oea_local@localhost:5432/rea_oea"),
  CLICKHOUSE_URL: z.string().min(1).default("http://localhost:8123"),
  CLICKHOUSE_DB: z.string().min(1).default("rea_oea"),
  CLICKHOUSE_USER: z.string().min(1).default("rea_oea"),
  CLICKHOUSE_PASSWORD: z.string().default("rea_oea_local"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  MINIO_ENDPOINT: z.string().min(1).default("http://localhost:9000"),
  MINIO_ROOT_USER: z.string().min(1).default("rea_oea"),
  MINIO_ROOT_PASSWORD: z.string().min(1).default("rea_oea_local"),
  MINIO_BUCKET: z.string().min(1).default("rea-oea-blobs"),
});

export type StorageEnv = z.infer<typeof storageEnvSchema>;

export function loadStorageEnv(env: Record<string, string | undefined> = process.env): StorageEnv {
  return storageEnvSchema.parse({
    DATABASE_URL: env["DATABASE_URL"],
    CLICKHOUSE_URL: env["CLICKHOUSE_URL"],
    CLICKHOUSE_DB: env["CLICKHOUSE_DB"],
    CLICKHOUSE_USER: env["CLICKHOUSE_USER"],
    CLICKHOUSE_PASSWORD: env["CLICKHOUSE_PASSWORD"],
    REDIS_URL: env["REDIS_URL"],
    MINIO_ENDPOINT: env["MINIO_ENDPOINT"],
    MINIO_ROOT_USER: env["MINIO_ROOT_USER"],
    MINIO_ROOT_PASSWORD: env["MINIO_ROOT_PASSWORD"],
    MINIO_BUCKET: env["MINIO_BUCKET"],
  });
}
