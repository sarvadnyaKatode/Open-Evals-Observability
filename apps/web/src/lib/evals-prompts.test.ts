import { describe, expect, it } from "vitest";
import {
  addDatasetItems,
  completeAnnotationItem,
  createScore,
  listAnnotationQueue,
  listDatasets,
  listEvaluatorsAndRules,
  triggerExperimentRun,
} from "./evals-repo";
import {
  compilePromptTemplate,
  createPromptVersion,
  executePlaygroundReplay,
  extractPlaygroundStateFromSpan,
  getPromptByName,
  promotePromptLabel,
} from "./prompts-repo";
import { listSpans } from "./telemetry-repo";

describe("M4 Evals & Datasets integration", () => {
  it("supports dataset upload, experiment trigger with pass@k/pass^k, score creation, and annotation queue", () => {
    const initial = listDatasets("proj_seed_default");
    expect(initial[0]?.item_count).toBeGreaterThanOrEqual(15);

    const updated = addDatasetItems("proj_seed_default", "dataset_support_rag_v1", [
      {
        input: { question: "Test question?" },
        expected_output: { answer: "Test answer." },
      },
    ]);
    expect(updated.item_count).toBeGreaterThanOrEqual(16);

    const run = triggerExperimentRun("proj_seed_default", {
      datasetId: "dataset_support_rag_v1",
      name: "Vitest M4 Run",
      repetitions: 2,
    });
    expect(run.items.length).toBeGreaterThan(0);
    expect(run.pass_at_k).toBeGreaterThanOrEqual(run.pass_rate);
    expect(run.pass_power_k).toBeLessThanOrEqual(run.pass_rate);

    const score = createScore("proj_seed_default", {
      trace_id: "4bf92f3577b34da6a3ce929d0e0e4736",
      name: "helpfulness",
      value: 0.95,
      source: "API",
    });
    expect(score.name).toBe("helpfulness");

    const { evaluators, evalRules } = listEvaluatorsAndRules("proj_seed_default");
    expect(evaluators.length).toBe(3);
    expect(evalRules.length).toBe(2);

    const queue = listAnnotationQueue("proj_seed_default");
    expect(queue.length).toBe(3);
    const done = completeAnnotationItem("proj_seed_default", queue[0]!.id, {
      score: 1,
      label: "pass",
      comment: "Verified accurate",
    });
    expect(done?.status).toBe("COMPLETED");
  });
});

describe("M5 Prompt Registry & Trace-to-Playground integration", () => {
  it("supports prompt versioning, label promotion, mustache rendering, and span replay", async () => {
    const prod = getPromptByName("proj_seed_default", "support-answer-synthesizer", {
      label: "production",
    });
    expect(prod?.prompt.version).toBe(3);
    expect(prod?.etag).toBeTruthy();

    const v4 = createPromptVersion("proj_seed_default", {
      name: "support-answer-synthesizer",
      template: [
        { role: "system", content: "Use {{context}} and cite {{policy_id}}." },
        { role: "user", content: "Q: {{question}}" },
      ],
      labels: ["staging"],
    });
    expect(v4.version).toBeGreaterThanOrEqual(4);

    const promoted = promotePromptLabel("support-answer-synthesizer", v4.version, "production");
    expect(promoted?.labels).toContain("production");

    const compiled = compilePromptTemplate(v4.template, {
      context: "14-day refund policy",
      policy_id: "POL-14",
      question: "Refund window?",
    });
    expect(Array.isArray(compiled)).toBe(true);
    if (Array.isArray(compiled)) {
      expect(compiled[0]?.content).toContain("14-day refund policy");
      expect(compiled[1]?.content).toContain("Refund window?");
    }

    const { spans } = await listSpans("proj_seed_default", "LLM");
    expect(spans.length).toBeGreaterThan(0);
    const pgState = extractPlaygroundStateFromSpan(spans[0]!);
    expect(pgState.messages.length).toBeGreaterThan(0);

    const replay = await executePlaygroundReplay(pgState);
    expect(replay.output.length).toBeGreaterThan(0);
    expect(replay.model).toBe(pgState.model);
  });
});
