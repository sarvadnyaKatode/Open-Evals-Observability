import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveRepoRoot } from "../db/migrate.js";
import { loadValidatedFixtures } from "../seed.js";
import {
  evalRuleSchema,
  publicKeySchema,
  spanSchema,
  traceIdSchema,
  traceSchema,
} from "../schemas/index.js";

describe("Zod contract schemas", () => {
  it("validates docs/contracts/normalized-span.expected.json", async () => {
    const repoRoot = resolveRepoRoot();
    const raw = await readFile(
      path.join(repoRoot, "docs", "contracts", "normalized-span.expected.json"),
      "utf8",
    );
    const fixture = JSON.parse(raw) as { trace: unknown; spans: unknown[] };

    const parsedTrace = traceSchema.parse(fixture.trace);
    expect(parsedTrace.project_id).toBe("proj_seed_default");
    expect(parsedTrace.total_tokens).toBe(455);
    expect(parsedTrace.total_cost_usd).toBe("0.000084000000");

    const parsedSpans = fixture.spans.map((s) => spanSchema.parse(s));
    expect(parsedSpans).toHaveLength(4);
    expect(parsedSpans[3]?.span_type).toBe("LLM");
    expect(parsedSpans[3]?.prompt_name).toBe("support-answer-synthesizer");
    expect(parsedSpans[3]?.prompt_version).toBe(3);
  });

  it("validates all 5 seed fixtures in docs/fixtures/", async () => {
    const fixtures = await loadValidatedFixtures();
    expect(fixtures.modelPricing.length).toBe(8);
    expect(fixtures.prompts.length).toBe(3);
    expect(fixtures.datasetItems.length).toBe(15);
    expect(fixtures.evaluators.length).toBe(3);
    expect(fixtures.evalRules.length).toBe(2);
    expect(fixtures.traces.length).toBe(3);
    expect(fixtures.spans.length).toBeGreaterThanOrEqual(12);
    expect(fixtures.scores.length).toBe(6);
  });

  it("rejects malformed boundary inputs", () => {
    expect(() => traceIdSchema.parse("not-hex")).toThrow();
    expect(() => traceIdSchema.parse("4BF92F3577B34DA6A3CE929D0E0E4736")).toThrow();
    expect(() => publicKeySchema.parse("sk-rea-12345678")).toThrow();
    expect(() =>
      evalRuleSchema.parse({
        id: "rule_bad",
        project_id: "proj_1",
        evaluator_id: "eval_1",
        name: "Invalid sampling",
        sampling_rate: 1.5,
      }),
    ).toThrow();
  });
});
