import { describe, expect, it } from "vitest";
import {
  buildSelectExperimentRunItemsQuery,
  buildSelectScoresQuery,
  buildSelectSpansQuery,
  buildSelectTracesQuery,
} from "../db/clickhouse.js";

describe("ClickHouse query builder tenant isolation", () => {
  it("always injects FINAL, project_id first in WHERE, and is_deleted = 0", () => {
    const tracesQ = buildSelectTracesQuery({
      projectId: "proj_tenant_a",
      sessionId: "sess_1",
      status: "ERROR",
      limit: 25,
    });
    expect(tracesQ.query).toContain("FROM traces FINAL WHERE project_id = {projectId:String} AND is_deleted = 0");
    expect(tracesQ.query_params).toMatchObject({
      projectId: "proj_tenant_a",
      sessionId: "sess_1",
      status: "ERROR",
      limit: 25,
      offset: 0,
    });

    const spansQ = buildSelectSpansQuery({
      projectId: "proj_tenant_a",
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanType: "LLM",
    });
    expect(spansQ.query).toContain("FROM spans FINAL WHERE project_id = {projectId:String} AND is_deleted = 0");
    expect(spansQ.query_params["traceId"]).toBe("4bf92f3577b34da6a3ce929d0e0e4736");

    const scoresQ = buildSelectScoresQuery({
      projectId: "proj_tenant_b",
      source: "EVAL",
    });
    expect(scoresQ.query).toContain("FROM scores FINAL WHERE project_id = {projectId:String} AND is_deleted = 0");
    expect(scoresQ.query_params["projectId"]).toBe("proj_tenant_b");

    const expQ = buildSelectExperimentRunItemsQuery({
      projectId: "proj_tenant_b",
      datasetId: "ds_1",
      experimentId: "exp_1",
    });
    expect(expQ.query).toContain(
      "FROM experiment_run_items FINAL WHERE project_id = {projectId:String} AND is_deleted = 0",
    );
  });

  it("rejects empty projectId to prevent cross-tenant reads", () => {
    expect(() => buildSelectTracesQuery({ projectId: "" })).toThrow();
    expect(() => buildSelectSpansQuery({ projectId: "" })).toThrow();
    expect(() => buildSelectScoresQuery({ projectId: "" })).toThrow();
  });
});
