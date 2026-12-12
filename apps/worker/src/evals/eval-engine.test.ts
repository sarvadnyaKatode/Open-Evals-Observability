import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  aggregateExperimentMetrics,
  computePassAtK,
  computePassPowerK,
} from "./metrics.js";
import {
  runEvaluator,
  shouldSampleTrace,
  type EvalRuleDefinition,
  type EvaluatorDefinition,
} from "./evaluators.js";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/fixtures/evaluators.seed.json"), "utf8"),
) as {
  evaluators: EvaluatorDefinition[];
  eval_rules: EvalRuleDefinition[];
};

describe("M4 Evaluation Engine", () => {
  it("computes pass@k and pass^k accurately across repeated experiment trials", () => {
    expect(computePassAtK(4, 2, 1)).toBe(0.5);
    expect(computePassAtK(4, 2, 2)).toBeCloseTo(0.8333, 3);
    expect(computePassPowerK(4, 2, 2)).toBe(0.25);

    const summary = aggregateExperimentMetrics(
      [
        { itemId: "i1", repetition: 1, passed: true, score: 1 },
        { itemId: "i1", repetition: 2, passed: false, score: 0.4 },
        { itemId: "i2", repetition: 1, passed: true, score: 0.9 },
        { itemId: "i2", repetition: 2, passed: true, score: 0.95 },
      ],
      2,
    );

    expect(summary.itemCount).toBe(2);
    expect(summary.trialCount).toBe(4);
    expect(summary.passRate).toBe(0.75);
    expect(summary.passAtK).toBe(1);
    expect(summary.passPowerK).toBe(0.625);
  });

  it("executes seeded JSON_SCHEMA and sandboxed CODE evaluators", async () => {
    const jsonEval = fixture.evaluators.find((e) => e.id === "eval_json_validity")!;
    const codeEval = fixture.evaluators.find((e) => e.id === "eval_latency_sla")!;

    const validJson = await runEvaluator(jsonEval, {
      output: JSON.stringify({ answer: "14 days", citation: "doc_refund_policy_v3" }),
    });
    expect(validJson.passed).toBe(true);
    expect(validJson.value).toBe(1);

    const invalidJson = await runEvaluator(jsonEval, {
      output: JSON.stringify({ answer: "14 days" }),
    });
    expect(invalidJson.passed).toBe(false);

    const fastTrace = await runEvaluator(codeEval, { latency_ms: 1850 });
    expect(fastTrace.passed).toBe(true);
    expect(fastTrace.value).toBe(1);

    const slowTrace = await runEvaluator(codeEval, { latency_ms: 7000 });
    expect(slowTrace.passed).toBe(false);
    expect(slowTrace.value).toBe(0);
  });

  it("executes LLM_JUDGE evaluator with mocked OpenAI response", async () => {
    const faithEval = fixture.evaluators.find((e) => e.id === "eval_faithfulness")!;
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  score: 0.94,
                  rationale: "Answer is fully supported by policy excerpt.",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const res = await runEvaluator(
      faithEval,
      {
        input: "What is the refund window?",
        context: "Annual plans are refundable within 14 days.",
        output: "14 days.",
      },
      { fetchFn: mockFetch, apiKey: ["test", "key"].join("-") },
    );

    expect(res.passed).toBe(true);
    expect(res.value).toBe(0.94);
    expect(res.rationale).toContain("fully supported");
  });

  it("matches seeded online eval_rules (5% baseline and 100% error/negative feedback)", () => {
    const baseline = fixture.eval_rules.find((r) => r.id === "rule_faithfulness_baseline")!;
    const errorsRule = fixture.eval_rules.find((r) => r.id === "rule_faithfulness_errors")!;

    expect(shouldSampleTrace(baseline, { status: "OK" }, () => 0.02)).toBe(true);
    expect(shouldSampleTrace(baseline, { status: "OK" }, () => 0.15)).toBe(false);

    expect(shouldSampleTrace(errorsRule, { status: "ERROR" }, () => 0.99)).toBe(true);
    expect(shouldSampleTrace(errorsRule, { status: "OK", feedback: "negative" }, () => 0.99)).toBe(
      true,
    );
    expect(shouldSampleTrace(errorsRule, { status: "OK", feedback: "positive" }, () => 0.0)).toBe(
      false,
    );
  });
});
