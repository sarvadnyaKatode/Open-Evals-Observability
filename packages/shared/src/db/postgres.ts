import pg from "pg";
import { loadStorageEnv } from "./env.js";
import type { ApiKey, Project } from "../schemas/tenant.js";
import type { ModelPricing } from "../schemas/pricing.js";
import type { EvalRule, Prompt } from "../schemas/evals.js";
import { apiKeySchema, projectSchema } from "../schemas/tenant.js";
import { modelPricingSchema } from "../schemas/pricing.js";
import { evalRuleSchema, promptSchema } from "../schemas/evals.js";

const { Pool } = pg;

export type PostgresPool = pg.Pool;
export type PostgresClient = pg.PoolClient;

export interface PostgresPoolConfig {
  connectionString?: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

export function createPostgresPool(config: PostgresPoolConfig = {}): PostgresPool {
  const env = loadStorageEnv();
  return new Pool({
    connectionString: config.connectionString ?? env.DATABASE_URL,
    max: config.max ?? 20,
    idleTimeoutMillis: config.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: config.connectionTimeoutMillis ?? 5_000,
  });
}

export async function findProjectById(
  pool: PostgresPool,
  projectId: string,
): Promise<Project | null> {
  const result = await pool.query(
    `SELECT id, org_id, name, slug, retention_days, high_throughput, metadata, created_at, updated_at, deleted_at
     FROM projects
     WHERE id = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [projectId],
  );
  const row = result.rows[0];
  return row ? projectSchema.parse(row) : null;
}

export async function findApiKeyBySecretHash(
  pool: PostgresPool,
  secretKeySha256: string,
): Promise<ApiKey | null> {
  const result = await pool.query(
    `SELECT id, project_id, name, public_key, secret_key_sha256, display_secret_key,
            scopes, last_used_at, expires_at, revoked_at, created_by_user_id, created_at
     FROM api_keys
     WHERE secret_key_sha256 = $1
       AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > NOW())
     LIMIT 1`,
    [secretKeySha256],
  );
  const row = result.rows[0];
  return row ? apiKeySchema.parse(row) : null;
}

export async function listModelPricingForProject(
  pool: PostgresPool,
  projectId: string,
): Promise<ModelPricing[]> {
  const result = await pool.query(
    `SELECT id, project_id, model_name, match_pattern, provider, unit,
            input_cost_per_token::text AS input_cost_per_token,
            output_cost_per_token::text AS output_cost_per_token,
            cache_read_cost_per_token::text AS cache_read_cost_per_token,
            cache_write_cost_per_token::text AS cache_write_cost_per_token,
            priority, effective_from, created_at, updated_at
     FROM model_pricing
     WHERE project_id = $1 OR project_id IS NULL
     ORDER BY project_id NULLS LAST, priority ASC, effective_from DESC`,
    [projectId],
  );
  return result.rows.map((row) => modelPricingSchema.parse(row));
}

export async function getPromptByLabelOrVersion(
  pool: PostgresPool,
  projectId: string,
  name: string,
  options: { label?: string; version?: number } = {},
): Promise<Prompt | null> {
  if (options.version !== undefined) {
    const res = await pool.query(
      `SELECT id, project_id, name, version, type, template, config, labels, tags,
              commit_message, created_by, created_at, updated_at
       FROM prompts
       WHERE project_id = $1 AND name = $2 AND version = $3
       LIMIT 1`,
      [projectId, name, options.version],
    );
    const row = res.rows[0];
    return row ? promptSchema.parse(row) : null;
  }

  const label = options.label ?? "production";
  const res = await pool.query(
    `SELECT id, project_id, name, version, type, template, config, labels, tags,
            commit_message, created_by, created_at, updated_at
     FROM prompts
     WHERE project_id = $1 AND name = $2 AND $3 = ANY(labels)
     ORDER BY version DESC
     LIMIT 1`,
    [projectId, name, label],
  );
  const row = res.rows[0];
  return row ? promptSchema.parse(row) : null;
}

export async function listActiveEvalRulesForProject(
  pool: PostgresPool,
  projectId: string,
): Promise<EvalRule[]> {
  const res = await pool.query(
    `SELECT id, project_id, evaluator_id, name, status, target_object, filter_json,
            sampling_rate::text AS sampling_rate, delay_ms, rate_limit_rpm, created_at, updated_at
     FROM eval_rules
     WHERE project_id = $1 AND status = 'ACTIVE'
     ORDER BY created_at ASC`,
    [projectId],
  );
  return res.rows.map((row) => evalRuleSchema.parse(row));
}
