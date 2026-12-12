import { describe, expect, it } from "vitest";
import { ingestOtlpPayload } from "./otlp-ingest";
import {
  createProjectApiKey,
  getProjectSettings,
  resolveProjectFromAuthHeader,
  revokeProjectApiKey,
  updateProjectSettings,
} from "./settings-repo";
import { getTraceDetail, listTraces } from "./telemetry-repo";

describe("Live OTLP ingestion & Project Settings", () => {
  it("creates/revokes API keys, updates settings, and ingests live OTLP traces into telemetry views", async () => {
    const projectId = `proj_test_${Date.now()}`;
    const initial = getProjectSettings(projectId);
    expect(initial.api_keys.length).toBeGreaterThanOrEqual(1);

    const { record, secretKeyOnce } = createProjectApiKey(projectId, "CI Agent Key");
    expect(record.public_key).toMatch(/^pk-rea-/);
    expect(secretKeyOnce).toMatch(/^sk-rea-/);

    const basicHeader = `Basic ${Buffer.from(`${record.public_key}:${secretKeyOnce}`).toString("base64")}`;
    expect(resolveProjectFromAuthHeader(basicHeader)).toBe(projectId);

    const updated = updateProjectSettings(projectId, {
      name: "Agent Prod",
      retention_days: 90,
      high_throughput: true,
    });
    expect(updated.name).toBe("Agent Prod");
    expect(updated.retention_days).toBe(90);
    expect(updated.high_throughput).toBe(true);

    const nowMs = Date.now();
    const traceId = `aa${nowMs.toString(16).padStart(30, "0")}`;
    const ingested = ingestOtlpPayload(projectId, {
      resourceSpans: [
        {
          resource: {
            attributes: [{ key: "service.name", value: { stringValue: "test-agent" } }],
          },
          scopeSpans: [
            {
              spans: [
                {
                  traceId,
                  spanId: "1122334455667788",
                  name: "agent.run",
                  startTimeUnixNano: `${nowMs - 500}000000`,
                  endTimeUnixNano: `${nowMs}000000`,
                  attributes: [
                    { key: "openinference.span.kind", value: { stringValue: "AGENT" } },
                    { key: "gen_ai.request.model", value: { stringValue: "gpt-4o-mini" } },
                    { key: "gen_ai.usage.input_tokens", value: { intValue: "100" } },
                    { key: "gen_ai.usage.output_tokens", value: { intValue: "25" } },
                    { key: "input.value", value: { stringValue: "Hello agent" } },
                    { key: "output.value", value: { stringValue: "Hi human" } },
                  ],
                  status: { code: 1 },
                },
              ],
            },
          ],
        },
      ],
    });

    expect(ingested.acceptedTraces).toBe(1);
    expect(ingested.acceptedSpans).toBe(1);

    const listed = await listTraces(projectId);
    expect(listed.traces.some((t) => t.id === traceId)).toBe(true);

    const detail = await getTraceDetail(projectId, traceId);
    expect(detail?.spans.length).toBe(1);
    expect(detail?.trace.total_tokens).toBe(125);

    expect(revokeProjectApiKey(projectId, record.id)).toBe(true);
  });
});
