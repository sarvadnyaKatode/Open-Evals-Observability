import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPostgresPool, type PostgresPool } from "./postgres.js";
import { createClickHouseClient, type ClickHouseClient } from "./clickhouse.js";

export function resolveRepoRoot(startDir?: string): string {
  let current = startDir ?? path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(current, "docs", "contracts", "postgres.sql"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error("Unable to locate repository root containing docs/contracts/postgres.sql");
}

export function splitSqlStatements(sql: string): string[] {
  const withoutLineComments = sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

  return withoutLineComments
    .split(";")
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

/**
 * Applies `docs/contracts/postgres.sql` idempotently.
 */
export async function applyPostgresMigrations(
  pool: PostgresPool,
  sqlFilePath?: string,
): Promise<void> {
  const repoRoot = resolveRepoRoot();
  const targetPath = sqlFilePath ?? path.join(repoRoot, "docs", "contracts", "postgres.sql");
  const rawSql = await readFile(targetPath, "utf8");
  const idempotentSql = rawSql
    .replaceAll(/CREATE TABLE (?!IF NOT EXISTS)/g, "CREATE TABLE IF NOT EXISTS ")
    .replaceAll(/CREATE INDEX (?!IF NOT EXISTS)/g, "CREATE INDEX IF NOT EXISTS ");

  await pool.query(idempotentSql);
}

/**
 * Applies `docs/contracts/clickhouse.sql` idempotently statement-by-statement.
 */
export async function applyClickHouseMigrations(
  client: ClickHouseClient,
  sqlFilePath?: string,
): Promise<void> {
  const repoRoot = resolveRepoRoot();
  const targetPath = sqlFilePath ?? path.join(repoRoot, "docs", "contracts", "clickhouse.sql");
  const rawSql = await readFile(targetPath, "utf8");
  const statements = splitSqlStatements(rawSql);

  for (const query of statements) {
    await client.command({ query });
  }
}

async function main(): Promise<void> {
  const pool = createPostgresPool();
  const ch = createClickHouseClient();
  try {
    await applyPostgresMigrations(pool);
    await applyClickHouseMigrations(ch);
    console.log("[rea-oea/shared] PostgreSQL and ClickHouse migrations applied cleanly.");
  } finally {
    await Promise.all([pool.end(), ch.close()]);
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err: unknown) => {
    console.error("[rea-oea/shared] Migration failed:", err);
    process.exitCode = 1;
  });
}
