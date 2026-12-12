import { describe, expect, it } from "vitest";
import {
  getAnalytics,
  getSessionDetail,
  getTraceDetail,
  listSessions,
  listSpans,
  listTraces,
} from "./telemetry-repo";

describe("apps/web telemetry repository (M3)", () => {
  it("lists seeded traces and supports status, tag, and search filters", async () => {
    const all = await listTraces("proj_seed_default");
    expect(all.traces).toHaveLength(3);
    expect(all.dataSource).toBe("fixture");

    const errorsOnly = await listTraces("proj_seed_default", { status: "ERROR" });
    expect(errorsOnly.traces).toHaveLength(1);
    expect(errorsOnly.traces[0]?.name).toBe("support_agent.invoice_followup");

    const securityTag = await listTraces("proj_seed_default", { tag: "security" });
    expect(securityTag.traces).toHaveLength(1);
    expect(securityTag.traces[0]?.name).toBe("support_agent.api_key_rotation");
  });

  it("reconstructs a nested span tree with flamegraph offsets and attached scores", async () => {
    const detail = await getTraceDetail("proj_seed_default", "4bf92f3577b34da6a3ce929d0e0e4736");
    expect(detail).not.toBeNull();
    expect(detail?.spans).toHaveLength(6);
    expect(detail?.tree).toHaveLength(1);

    const root = detail?.tree[0];
    expect(root?.span.span_type).toBe("AGENT");
    expect(root?.depth).toBe(0);
    expect(root?.children).toHaveLength(1);
    expect(root?.children[0]?.span.span_type).toBe("CHAIN");
    expect(root?.children[0]?.children).toHaveLength(4);

    const llmNode = root?.children[0]?.children.find((c) => c.span.span_type === "LLM");
    expect(llmNode?.span.model_name).toBe("gpt-4o-mini");
    expect(llmNode?.scores).toHaveLength(1);
    expect(llmNode?.scores[0]?.name).toBe("faithfulness");
    expect(llmNode?.widthPct).toBeGreaterThan(50);
  });

  it("stitches multi-turn traces chronologically by session_id and computes analytics KPIs", async () => {
    const { sessions } = await listSessions("proj_seed_default");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.trace_count).toBe(3);

    const sessionDetail = await getSessionDetail("proj_seed_default", "sess_20261128_001");
    expect(sessionDetail?.session.traces.map((t) => t.name)).toEqual([
      "support_agent.refund_question",
      "support_agent.invoice_followup",
      "support_agent.api_key_rotation",
    ]);

    const { spans: llmSpans } = await listSpans("proj_seed_default", "LLM");
    expect(llmSpans).toHaveLength(3);

    const analytics = await getAnalytics("proj_seed_default");
    expect(analytics.totalTraces).toBe(3);
    expect(analytics.totalSpans).toBe(18);
    expect(analytics.errorCount).toBe(1);
    expect(analytics.totalTokens).toBe(1275);
    expect(analytics.byModel[0]?.model_name).toBe("gpt-4o-mini");
  });
});
