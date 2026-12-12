import { describe, expect, it } from "vitest";
import { runEvaluator, type EvaluatorDefinition } from "./evaluators.js";

function def(
  partial: Partial<EvaluatorDefinition> & Pick<EvaluatorDefinition, "kind" | "config">,
): EvaluatorDefinition {
  return {
    id: "eval_hardening",
    name: "Hardening check",
    score_name: "hardening_score",
    score_data_type: "BOOLEAN",
    ...partial,
  };
}

describe("evaluator hardening regressions", () => {
  it("JSON_SCHEMA accepts integer/array/null/object property types", async () => {
    const evaluator = def({
      kind: "JSON_SCHEMA",
      config: {
        schema: {
          required: ["count", "tags", "note", "meta"],
          properties: {
            count: { type: "integer" },
            tags: { type: "array" },
            note: { type: "null" },
            meta: { type: "object" },
          },
        },
      },
    });

    const ok = await runEvaluator(evaluator, {
      output: JSON.stringify({ count: 3, tags: ["a"], note: null, meta: { x: 1 } }),
    });
    expect(ok.passed).toBe(true);

    const badInt = await runEvaluator(evaluator, {
      output: JSON.stringify({ count: 3.5, tags: [], note: null, meta: {} }),
    });
    expect(badInt.passed).toBe(false);
    expect(badInt.rationale).toContain("count");

    const badArray = await runEvaluator(evaluator, {
      output: JSON.stringify({ count: 1, tags: "nope", note: null, meta: {} }),
    });
    expect(badArray.passed).toBe(false);
  });

  it("REGEX returns an error result instead of throwing on an invalid pattern", async () => {
    const evaluator = def({
      kind: "REGEX",
      config: { pattern: "([", flags: "" },
    });
    const res = await runEvaluator(evaluator, { output: "anything" });
    expect(res.passed).toBe(false);
    expect(res.error).toContain("Invalid regex pattern");
  });

  it("CODE rejects sources containing escape-prone tokens", async () => {
    const evaluator = def({
      kind: "CODE",
      config: {
        source:
          "return { passed: true, score: 1, rationale: String(input.output.constructor) };",
      },
    });
    const res = await runEvaluator(evaluator, { output: "x" });
    expect(res.passed).toBe(false);
    expect(res.error).toContain("forbidden token");
  });

  it("CODE cannot mutate the caller's context through the sandbox input", async () => {
    const evaluator = def({
      kind: "CODE",
      config: {
        source:
          "input.output = 'pwned'; input.nested.value = 999; return { passed: input.output === 'original', score: 1 };",
      },
    });
    const ctx = { output: "original", nested: { value: 1 } };
    const res = await runEvaluator(evaluator, ctx);
    expect(ctx.output).toBe("original");
    expect(ctx.nested?.value).toBe(1);
    // Sandbox saw the frozen clone, so the mutation did not take effect there either.
    expect(res.passed).toBe(true);
  });
});
