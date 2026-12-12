import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextResponse } from "next/server";
import { listModelPricingForProject, ModelPricingCache } from "@rea-oea/shared";
import { verifyPublicApiAuth } from "@/lib/auth";
import { getWebPgPool, getWebRedisClient } from "@/lib/db-clients";

function loadFallbackPricing() {
  const candidates = [
    resolve(process.cwd(), "docs/fixtures/model-pricing.seed.json"),
    resolve(process.cwd(), "../../docs/fixtures/model-pricing.seed.json"),
  ];
  const filePath = candidates.find((c) => existsSync(c));
  if (!filePath) return [];
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as { model_pricing?: unknown[] };
  return parsed.model_pricing ?? [];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await verifyPublicApiAuth(request, projectId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const pool = getWebPgPool();
  if (pool) {
    try {
      const models = await listModelPricingForProject(pool, auth.projectId);
      if (models.length > 0) {
        return NextResponse.json({ model_pricing: models, dataSource: "postgres" });
      }
    } catch {
      // Fallback
    }
  }

  return NextResponse.json({ model_pricing: loadFallbackPricing(), dataSource: "fixture" });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    model_name?: string;
    match_pattern?: string;
    provider?: string;
    input_cost_per_token?: string | number;
    output_cost_per_token?: string | number;
    cache_read_cost_per_token?: string | number;
    priority?: number;
  };

  const auth = await verifyPublicApiAuth(request, body.projectId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!body.model_name || !body.match_pattern) {
    return NextResponse.json(
      { error: "model_name and match_pattern are required" },
      { status: 400 },
    );
  }

  const pool = getWebPgPool();
  if (!pool) {
    return NextResponse.json(
      { error: "PostgreSQL is not configured (DATABASE_URL unset)" },
      { status: 503 },
    );
  }

  const id = `price_${randomUUID()}`;
  await pool.query(
    `INSERT INTO model_pricing (
       id, project_id, model_name, match_pattern, provider, unit,
       input_cost_per_token, output_cost_per_token, cache_read_cost_per_token, priority
     ) VALUES ($1, $2, $3, $4, $5, 'TOKENS', $6, $7, $8, $9)`,
    [
      id,
      auth.projectId,
      body.model_name,
      body.match_pattern,
      body.provider ?? null,
      String(body.input_cost_per_token ?? "0"),
      String(body.output_cost_per_token ?? "0"),
      String(body.cache_read_cost_per_token ?? "0"),
      body.priority ?? 10,
    ],
  );

  const cache = new ModelPricingCache({ redis: getWebRedisClient() });
  await cache.invalidateProject(auth.projectId).catch(() => undefined);

  return NextResponse.json({ id, project_id: auth.projectId, model_name: body.model_name }, { status: 201 });
}
