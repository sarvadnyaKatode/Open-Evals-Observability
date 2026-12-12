import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveRepoRoot } from "../db/migrate.js";
import {
  calculateSpanCost,
  formatNanoToDecimal12,
  matchModelPricing,
  parseDecimal12ToNano,
} from "../pricing/calculator.js";
import { loadValidatedFixtures } from "../seed.js";
import type { ModelPricing } from "../schemas/pricing.js";

describe("Model pricing & USD cost calculator", () => {
  it("matches normalized-span.expected.json cost for gpt-4o-mini", async () => {
    const fixtures = await loadValidatedFixtures();
    const repoRoot = resolveRepoRoot();
    const rawExpected = await readFile(
      path.join(repoRoot, "docs", "contracts", "normalized-span.expected.json"),
      "utf8",
    );
    const expected = JSON.parse(rawExpected) as {
      spans: Array<{
        model_name: string | null;
        prompt_tokens: number;
        completion_tokens: number;
        cost_details?: Record<string, string>;
        total_cost_usd: string;
      }>;
    };
    const llmSpan = expected.spans[3];
    expect(llmSpan).toBeDefined();

    const result = calculateSpanCost({
      projectId: "proj_seed_default",
      modelName: llmSpan?.model_name,
      promptTokens: llmSpan?.prompt_tokens,
      completionTokens: llmSpan?.completion_tokens,
      pricingRows: fixtures.modelPricing,
    });

    expect(result.matchedPricing?.model_name).toBe("gpt-4o-mini");
    expect(result.costDetails["input"]).toBe(llmSpan?.cost_details?.["input"]);
    expect(result.costDetails["output"]).toBe(llmSpan?.cost_details?.["output"]);
    expect(result.totalCostUsd).toBe(llmSpan?.total_cost_usd);
    expect(result.totalCostUsd).toBe("0.000084000000");
  });

  it("prefers project-specific pricing overrides over global defaults and respects priority", () => {
    const rows: ModelPricing[] = [
      {
        id: "global_default",
        project_id: null,
        model_name: "gpt-4o",
        match_pattern: "^gpt-4o$",
        provider: "openai",
        unit: "TOKENS",
        input_cost_per_token: "0.000002500000",
        output_cost_per_token: "0.000010000000",
        cache_read_cost_per_token: "0.000001250000",
        cache_write_cost_per_token: "0.000000000000",
        priority: 1,
        effective_from: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "project_override",
        project_id: "proj_custom",
        model_name: "gpt-4o-custom",
        match_pattern: "^gpt-4o$",
        provider: "openai",
        unit: "TOKENS",
        input_cost_per_token: "0.000001000000",
        output_cost_per_token: "0.000002000000",
        cache_read_cost_per_token: "0.000000500000",
        cache_write_cost_per_token: "0.000000000000",
        priority: 100,
        effective_from: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "other_project_override",
        project_id: "proj_other",
        model_name: "gpt-4o-other",
        match_pattern: "^gpt-4o$",
        provider: "openai",
        unit: "TOKENS",
        input_cost_per_token: "0.000099000000",
        output_cost_per_token: "0.000099000000",
        cache_read_cost_per_token: "0.000000000000",
        cache_write_cost_per_token: "0.000000000000",
        priority: 1,
        effective_from: "2026-01-01T00:00:00.000Z",
      },
    ];

    expect(matchModelPricing(rows, "gpt-4o", "proj_custom")?.id).toBe("project_override");
    expect(matchModelPricing(rows, "gpt-4o", "proj_unknown")?.id).toBe("global_default");
  });

  it("computes cache_read and cache_write costs with fixed-point precision", () => {
    expect(formatNanoToDecimal12(parseDecimal12ToNano("0.000000150000"))).toBe("0.000000150000");

    const rows: ModelPricing[] = [
      {
        id: "anthropic_test",
        project_id: null,
        model_name: "claude-3-7-sonnet",
        match_pattern: "^claude-3-7-sonnet",
        provider: "anthropic",
        unit: "TOKENS",
        input_cost_per_token: "0.000003000000",
        output_cost_per_token: "0.000015000000",
        cache_read_cost_per_token: "0.000000300000",
        cache_write_cost_per_token: "0.000003750000",
        priority: 10,
      },
    ];

    const cost = calculateSpanCost({
      projectId: "proj_1",
      modelName: "claude-3-7-sonnet-20250219",
      promptTokens: 1000,
      completionTokens: 200,
      usageDetails: {
        cache_read_input_tokens: 500,
        cache_creation_input_tokens: 100,
      },
      pricingRows: rows,
    });

    // 1000 * 3e-6 + 200 * 15e-6 + 500 * 0.3e-6 + 100 * 3.75e-6
    // = 0.003 + 0.003 + 0.00015 + 0.000375 = 0.006525
    expect(cost.totalCostUsd).toBe("0.006525000000");
    expect(cost.costDetails["cache_read"]).toBe("0.000150000000");
    expect(cost.costDetails["cache_write"]).toBe("0.000375000000");
  });
});
