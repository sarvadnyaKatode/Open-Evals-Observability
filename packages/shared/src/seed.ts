import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { maskSecretKey, sha256Hex } from "./auth/api-keys.js";
import {
  applyClickHouseMigrations,
  applyPostgresMigrations,
  resolveRepoRoot,
} from "./db/migrate.js";
import { createPostgresPool, type PostgresPool } from "./db/postgres.js";
import {
  createClickHouseClient,
  insertScores,
  insertSpans,
  insertTraces,
  type ClickHouseClient,
} from "./db/clickhouse.js";
import { MinioBlobStore } from "./db/minio.js";
import {
  datasetItemSchema,
  evalRuleSchema,
  evaluatorSchema,
  promptSchema,
  type DatasetItem,
  type EvalRule,
  type Evaluator,
  type Prompt,
} from "./schemas/evals.js";
import { modelPricingSchema, type ModelPricing } from "./schemas/pricing.js";
import {
  scoreSchema,
  spanSchema,
  traceSchema,
  type Score,
  type Span,
  type Trace,
} from "./schemas/telemetry.js";

import {
  SEED_DATASET_ID,
  SEED_ORG_ID,
  SEED_PROJECT_ID,
  SEED_PUBLIC_KEY,
  SEED_SECRET_KEY,
  SEED_USER_ID,
} from "./schemas/common.js";

export {
  SEED_DATASET_ID,
  SEED_ORG_ID,
  SEED_PROJECT_ID,
  SEED_PUBLIC_KEY,
  SEED_SECRET_KEY,
  SEED_USER_ID,
};

export interface ValidatedSeedFixtures {
  modelPricing: ModelPricing[];
  prompts: Prompt[];
  datasetItems: DatasetItem[];
  evaluators: Evaluator[];
  evalRules: EvalRule[];
  traces: Trace[];
  spans: Span[];
  scores: Score[];
}

const modelPricingFileSchema = z.object({
  model_pricing: z.array(modelPricingSchema),
});

const promptsFileSchema = z.object({
  prompts: z.array(promptSchema),
});

const evaluatorsFileSchema = z.object({
  evaluators: z.array(evaluatorSchema),
  eval_rules: z.array(evalRuleSchema),
});

const sessionTracesFileSchema = z.object({
  traces: z.array(traceSchema),
  spans: z.array(spanSchema),
  scores: z.array(scoreSchema),
});

/**
 * Loads and Zod-validates all 5 seed fixtures from `docs/fixtures/`.
 */
export async function loadValidatedFixtures(fixturesDir?: string): Promise<ValidatedSeedFixtures> {
  const dir = fixturesDir ?? path.join(resolveRepoRoot(), "docs", "fixtures");

  const [pricingRaw, promptsRaw, datasetRaw, evaluatorsRaw, tracesRaw] = await Promise.all([
    readFile(path.join(dir, "model-pricing.seed.json"), "utf8"),
    readFile(path.join(dir, "prompts.seed.json"), "utf8"),
    readFile(path.join(dir, "eval-dataset.seed.jsonl"), "utf8"),
    readFile(path.join(dir, "evaluators.seed.json"), "utf8"),
    readFile(path.join(dir, "session-traces.seed.json"), "utf8"),
  ]);

  const { model_pricing: modelPricing } = modelPricingFileSchema.parse(JSON.parse(pricingRaw));
  const { prompts } = promptsFileSchema.parse(JSON.parse(promptsRaw));
  const { evaluators, eval_rules: evalRules } = evaluatorsFileSchema.parse(
    JSON.parse(evaluatorsRaw),
  );
  const { traces, spans, scores } = sessionTracesFileSchema.parse(JSON.parse(tracesRaw));

  const datasetItems = datasetRaw
    .trim()
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => datasetItemSchema.parse(JSON.parse(line)));

  return {
    modelPricing,
    prompts,
    datasetItems,
    evaluators,
    evalRules,
    traces,
    spans,
    scores,
  };
}

export async function seedPostgres(
  pool: PostgresPool,
  fixtures: ValidatedSeedFixtures,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO organizations (id, name, slug, metadata)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
      [SEED_ORG_ID, "REA OEA Default Organization", "default", JSON.stringify({ seeded: true })],
    );

    await client.query(
      `INSERT INTO users (id, email, name, is_admin)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
      [SEED_USER_ID, "admin@rea-oea.local", "REA OEA Admin", true],
    );

    await client.query(
      `INSERT INTO organization_memberships (id, org_id, user_id, role)
       VALUES ($1, $2, $3, 'OWNER')
       ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      ["mem_seed_owner", SEED_ORG_ID, SEED_USER_ID],
    );

    await client.query(
      `INSERT INTO projects (id, org_id, name, slug, retention_days, high_throughput, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
      [
        SEED_PROJECT_ID,
        SEED_ORG_ID,
        "Support RAG Agent",
        "support-rag-agent",
        90,
        false,
        JSON.stringify({ seeded: true }),
      ],
    );

    await client.query(
      `INSERT INTO api_keys (id, project_id, name, public_key, secret_key_sha256, display_secret_key, scopes, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         public_key = EXCLUDED.public_key,
         secret_key_sha256 = EXCLUDED.secret_key_sha256,
         display_secret_key = EXCLUDED.display_secret_key`,
      [
        "key_seed_default",
        SEED_PROJECT_ID,
        "Default Seed Key",
        SEED_PUBLIC_KEY,
        sha256Hex(SEED_SECRET_KEY),
        maskSecretKey(SEED_SECRET_KEY),
        ["ingest", "read", "eval"],
        SEED_USER_ID,
      ],
    );

    for (const row of fixtures.modelPricing) {
      await client.query(
        `INSERT INTO model_pricing (
           id, project_id, model_name, match_pattern, provider, unit,
           input_cost_per_token, output_cost_per_token, cache_read_cost_per_token, cache_write_cost_per_token,
           priority, effective_from
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO UPDATE SET
           match_pattern = EXCLUDED.match_pattern,
           input_cost_per_token = EXCLUDED.input_cost_per_token,
           output_cost_per_token = EXCLUDED.output_cost_per_token,
           cache_read_cost_per_token = EXCLUDED.cache_read_cost_per_token,
           cache_write_cost_per_token = EXCLUDED.cache_write_cost_per_token,
           priority = EXCLUDED.priority,
           updated_at = NOW()`,
        [
          row.id,
          row.project_id ?? null,
          row.model_name,
          row.match_pattern,
          row.provider ?? null,
          row.unit,
          row.input_cost_per_token,
          row.output_cost_per_token,
          row.cache_read_cost_per_token,
          row.cache_write_cost_per_token,
          row.priority,
          row.effective_from ?? new Date().toISOString(),
        ],
      );
    }

    for (const prompt of fixtures.prompts) {
      await client.query(
        `INSERT INTO prompts (
           id, project_id, name, version, type, template, config, labels, tags, commit_message, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11)
         ON CONFLICT (project_id, name, version) DO UPDATE SET
           labels = EXCLUDED.labels,
           tags = EXCLUDED.tags,
           config = EXCLUDED.config,
           updated_at = NOW()`,
        [
          prompt.id,
          prompt.project_id,
          prompt.name,
          prompt.version,
          prompt.type,
          JSON.stringify(prompt.template),
          JSON.stringify(prompt.config),
          prompt.labels,
          prompt.tags,
          prompt.commit_message ?? null,
          prompt.created_by ?? null,
        ],
      );
    }

    await client.query(
      `INSERT INTO datasets (id, project_id, name, description, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (project_id, name) DO UPDATE SET
         description = EXCLUDED.description,
         updated_at = NOW()`,
      [
        SEED_DATASET_ID,
        SEED_PROJECT_ID,
        "support-rag-eval-v1",
        "15-item support RAG ground-truth evaluation dataset",
        JSON.stringify({ domain: "customer_support", seeded: true }),
      ],
    );

    for (const item of fixtures.datasetItems) {
      await client.query(
        `INSERT INTO dataset_items (
           id, project_id, dataset_id, status, input, expected_output, metadata,
           source_trace_id, source_span_id, valid_from, valid_to
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           input = EXCLUDED.input,
           expected_output = EXCLUDED.expected_output,
           metadata = EXCLUDED.metadata,
           updated_at = NOW()`,
        [
          item.id,
          item.project_id,
          item.dataset_id,
          item.status,
          JSON.stringify(item.input),
          item.expected_output !== undefined && item.expected_output !== null
            ? JSON.stringify(item.expected_output)
            : null,
          JSON.stringify(item.metadata),
          item.source_trace_id ?? null,
          item.source_span_id ?? null,
          item.valid_from ?? new Date().toISOString(),
          item.valid_to ?? null,
        ],
      );
    }

    for (const evaluator of fixtures.evaluators) {
      await client.query(
        `INSERT INTO evaluators (
           id, project_id, name, description, kind, score_name, score_data_type, config, is_archived, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
         ON CONFLICT (id) DO UPDATE SET
           description = EXCLUDED.description,
           config = EXCLUDED.config,
           is_archived = EXCLUDED.is_archived,
           updated_at = NOW()`,
        [
          evaluator.id,
          evaluator.project_id,
          evaluator.name,
          evaluator.description ?? null,
          evaluator.kind,
          evaluator.score_name,
          evaluator.score_data_type,
          JSON.stringify(evaluator.config),
          evaluator.is_archived,
          evaluator.created_by ?? null,
        ],
      );
    }

    for (const rule of fixtures.evalRules) {
      await client.query(
        `INSERT INTO eval_rules (
           id, project_id, evaluator_id, name, status, target_object, filter_json,
           sampling_rate, delay_ms, rate_limit_rpm
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           filter_json = EXCLUDED.filter_json,
           sampling_rate = EXCLUDED.sampling_rate,
           updated_at = NOW()`,
        [
          rule.id,
          rule.project_id,
          rule.evaluator_id,
          rule.name,
          rule.status,
          rule.target_object,
          JSON.stringify(rule.filter_json),
          rule.sampling_rate,
          rule.delay_ms,
          rule.rate_limit_rpm,
        ],
      );
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function seedClickHouse(
  client: ClickHouseClient,
  fixtures: ValidatedSeedFixtures,
): Promise<void> {
  await insertTraces(client, fixtures.traces);
  await insertSpans(client, fixtures.spans);
  await insertScores(client, fixtures.scores);
}

export async function seedDatabase(options: { skipMigrate?: boolean } = {}): Promise<ValidatedSeedFixtures> {
  const fixtures = await loadValidatedFixtures();
  const pool = createPostgresPool();
  const ch = createClickHouseClient();
  const minio = new MinioBlobStore();

  try {
    if (!options.skipMigrate) {
      await applyPostgresMigrations(pool);
      await applyClickHouseMigrations(ch);
    }
    await seedPostgres(pool, fixtures);
    await seedClickHouse(ch, fixtures);
    await minio.ensureBucket().catch(() => undefined);
    return fixtures;
  } finally {
    await Promise.all([pool.end(), ch.close(), minio.close()]);
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  if (dryRun) {
    const fixtures = await loadValidatedFixtures();
    console.log(
      `[rea-oea/shared] Seed dry-run validated: ${fixtures.modelPricing.length} pricing rules, ${fixtures.prompts.length} prompts, ${fixtures.datasetItems.length} dataset items, ${fixtures.evaluators.length} evaluators, ${fixtures.evalRules.length} eval rules, ${fixtures.traces.length} traces, ${fixtures.spans.length} spans, ${fixtures.scores.length} scores.`,
    );
    return;
  }

  const fixtures = await seedDatabase();
  console.log(
    `[rea-oea/shared] Seeded PostgreSQL & ClickHouse idempotently (${fixtures.traces.length} traces, ${fixtures.spans.length} spans, ${fixtures.scores.length} scores, ${fixtures.datasetItems.length} dataset items).`,
  );
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err: unknown) => {
    console.error("[rea-oea/shared] Seed failed:", err);
    process.exitCode = 1;
  });
}
