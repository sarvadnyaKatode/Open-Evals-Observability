import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { listModelPricingForProject } from "@rea-oea/shared";
import { getWebPgPool } from "@/lib/db-clients";

export const dynamic = "force-dynamic";

interface PricingRow {
  id: string;
  model_name: string;
  match_pattern: string;
  input_cost_per_token: number | string;
  output_cost_per_token: number | string;
  cache_read_cost_per_token?: number | string | null;
  currency?: string;
}

function loadPricingSeed(): PricingRow[] {
  const candidates = [
    resolve(process.cwd(), "docs/fixtures/model-pricing.seed.json"),
    resolve(process.cwd(), "../../docs/fixtures/model-pricing.seed.json"),
  ];
  const filePath = candidates.find((c) => existsSync(c));
  if (!filePath) return [];
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as
    | PricingRow[]
    | { model_pricing?: PricingRow[] };
  return Array.isArray(parsed) ? parsed : (parsed.model_pricing ?? []);
}

async function loadModelPricing(projectId: string): Promise<{ rows: PricingRow[]; dataSource: "postgres" | "fixture" }> {
  const pool = getWebPgPool();
  if (pool) {
    try {
      const dbRows = await listModelPricingForProject(pool, projectId);
      if (dbRows.length > 0) {
        return { rows: dbRows, dataSource: "postgres" };
      }
    } catch {
      // Fallback to seed fixture when Postgres is offline
    }
  }
  return { rows: loadPricingSeed(), dataSource: "fixture" };
}

export default async function ModelsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { rows, dataSource } = await loadModelPricing(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Model Pricing Registry</h1>
        <p className="text-xs text-slate-400">
          Regex-matched token pricing rules used by the ingestion worker for fixed-point USD cost calculation (source: {dataSource}).
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-slate-400">
            <tr>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">Match Pattern</th>
              <th className="px-4 py-3 text-right">Input / 1M Tokens</th>
              <th className="px-4 py-3 text-right">Output / 1M Tokens</th>
              <th className="px-4 py-3 text-right">Cache Read / 1M</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row) => (
              <tr key={row.id ?? row.model_name} className="hover:bg-slate-800/40">
                <td className="px-4 py-3 font-mono font-medium text-indigo-300">
                  {row.model_name}
                </td>
                <td className="px-4 py-3 font-mono text-slate-400">{row.match_pattern}</td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">
                  ${(Number(row.input_cost_per_token) * 1_000_000).toFixed(3)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">
                  ${(Number(row.output_cost_per_token) * 1_000_000).toFixed(3)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-400">
                  {row.cache_read_cost_per_token != null
                    ? `$${(Number(row.cache_read_cost_per_token) * 1_000_000).toFixed(3)}`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
