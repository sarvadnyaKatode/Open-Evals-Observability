import { randomUUID } from "node:crypto";
import type { ClickHouseClient, PostgresPool } from "@rea-oea/shared";
import { insertScores, listActiveEvalRulesForProject, type Score } from "@rea-oea/shared";
import type { NormalizedBatch, NormalizedTrace } from "../otlp/types.js";
import {
  runEvaluator,
  shouldSampleTrace,
  type EvalInputContext,
  type EvalResult,
  type EvalRuleDefinition,
  type EvaluatorDefinition,
  type FilterGroup,
} from "./evaluators.js";

export interface OnlineEvalRuleRow {
  rule: EvalRuleDefinition;
  evaluator: EvaluatorDefinition;
}

export interface OnlineEvalExecutionLog {
  id: string;
  project_id: string;
  eval_rule_id: string;
  evaluator_id: string;
  target_trace_id: string;
  status: "COMPLETED" | "FAILED";
  output_score_id: string | null;
  error_message: string | null;
}

export interface OnlineEvalStore {
  getActiveRulesWithEvaluators(projectId: string): Promise<OnlineEvalRuleRow[]>;
  writeScores(scores: Score[]): Promise<void>;
  recordExecution?(entry: OnlineEvalExecutionLog): Promise<void>;
}

/**
 * Live Postgres + ClickHouse store for online evaluation rule evaluation.
 */
export class PostgresClickHouseEvalStore implements OnlineEvalStore {
  constructor(
    private readonly pool: PostgresPool,
    private readonly ch: ClickHouseClient,
  ) {}

  async getActiveRulesWithEvaluators(projectId: string): Promise<OnlineEvalRuleRow[]> {
    const rules = await listActiveEvalRulesForProject(this.pool, projectId);
    if (rules.length === 0) return [];

    const evaluatorIds = [...new Set(rules.map((r) => r.evaluator_id))];
    const evRes = await this.pool.query<{
      id: string;
      name: string;
      kind: EvaluatorDefinition["kind"];
      score_name: string;
      score_data_type: EvaluatorDefinition["score_data_type"];
      config: Record<string, unknown>;
    }>(
      `SELECT id, name, kind, score_name, score_data_type, config
       FROM evaluators
       WHERE project_id = $1 AND id = ANY($2) AND is_archived = FALSE`,
      [projectId, evaluatorIds],
    );
    const byId = new Map(evRes.rows.map((e) => [e.id, e]));

    const combined: OnlineEvalRuleRow[] = [];
    for (const r of rules) {
      const ev = byId.get(r.evaluator_id);
      if (!ev) continue;
      combined.push({
        rule: {
          id: r.id,
          evaluator_id: r.evaluator_id,
          status: r.status,
          sampling_rate: r.sampling_rate,
          filter_json: r.filter_json as unknown as FilterGroup[],
        },
        evaluator: ev,
      });
    }
    return combined;
  }

  async writeScores(scores: Score[]): Promise<void> {
    await insertScores(this.ch, scores);
  }

  async recordExecution(entry: OnlineEvalExecutionLog): Promise<void> {
    await this.pool.query(
      `INSERT INTO eval_executions (
         id, project_id, eval_rule_id, evaluator_id, target_trace_id, status,
         output_score_id, error_message, started_at, completed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [
        entry.id,
        entry.project_id,
        entry.eval_rule_id,
        entry.evaluator_id,
        entry.target_trace_id,
        entry.status,
        entry.output_score_id,
        entry.error_message,
      ],
    );
  }
}

function buildTraceEvalContext(batch: NormalizedBatch, trace: NormalizedTrace): EvalInputContext {
  const traceSpans = batch.spans.filter((s) => s.trace_id === trace.id);
  const retrieverSpan = traceSpans.find((s) => s.span_type === "RETRIEVER");
  return {
    input: trace.input,
    output: trace.output,
    context: retrieverSpan?.retrieval_documents ?? retrieverSpan?.output ?? undefined,
    latency_ms: trace.latency_ms,
    status: trace.status,
    tags: trace.tags,
  };
}

export class OnlineEvalRunner {
  constructor(
    private readonly store: OnlineEvalStore,
    private readonly options?: { randomFn?: () => number; fetchFn?: typeof fetch },
  ) {}

  async evaluateBatch(batch: NormalizedBatch): Promise<Score[]> {
    const producedScores: Score[] = [];
    const byProject = new Map<string, NormalizedTrace[]>();
    for (const trace of batch.traces) {
      const list = byProject.get(trace.project_id) ?? [];
      list.push(trace);
      byProject.set(trace.project_id, list);
    }

    for (const [projectId, traces] of byProject.entries()) {
      const active = await this.store.getActiveRulesWithEvaluators(projectId);
      if (active.length === 0) continue;

      for (const trace of traces) {
        const ctx = buildTraceEvalContext(batch, trace);
        for (const { rule, evaluator } of active) {
          if (!shouldSampleTrace(rule, ctx, this.options?.randomFn)) {
            continue;
          }

          // Skip LLM_JUDGE live HTTP calls if no provider API key / Ollama URL is configured
          const provider = String(evaluator.config.provider ?? "openai").toLowerCase();
          const hasProviderCreds =
            (provider === "openai" && Boolean(process.env.OPENAI_API_KEY)) ||
            (provider === "anthropic" && Boolean(process.env.ANTHROPIC_API_KEY)) ||
            (provider === "ollama" && Boolean(process.env.OLLAMA_BASE_URL)) ||
            Boolean(this.options?.fetchFn);

          if (evaluator.kind === "LLM_JUDGE" && !hasProviderCreds) {
            continue;
          }

          // One throwing evaluator must not abort the rest of the batch:
          // convert unexpected failures into a FAILED execution record.
          let res: EvalResult;
          try {
            res = await runEvaluator(evaluator, ctx, { fetchFn: this.options?.fetchFn });
          } catch (err) {
            res = {
              evaluatorId: evaluator.id,
              scoreName: evaluator.score_name,
              value: 0,
              passed: false,
              error: err instanceof Error ? err.message : "Evaluator execution failed",
            };
          }
          const now = new Date().toISOString();
          const scoreId = `score_eval_${randomUUID()}`;

          if (!res.error) {
            const score: Score = {
              project_id: projectId,
              id: scoreId,
              timestamp: now,
              trace_id: trace.id,
              span_id: null,
              name: evaluator.score_name,
              data_type: evaluator.score_data_type,
              value: res.value,
              string_value:
                evaluator.score_data_type === "BOOLEAN" ? String(res.passed) : null,
              source: "EVAL",
              evaluator_id: evaluator.id,
              config_id: null,
              queue_id: null,
              author_user_id: null,
              comment: res.rationale ?? null,
              metadata: { eval_rule_id: rule.id },
              created_at: now,
              updated_at: now,
              event_ts: now,
              is_deleted: 0,
            };
            producedScores.push(score);
          }

          if (this.store.recordExecution) {
            await this.store.recordExecution({
              id: `exec_${randomUUID()}`,
              project_id: projectId,
              eval_rule_id: rule.id,
              evaluator_id: evaluator.id,
              target_trace_id: trace.id,
              status: res.error ? "FAILED" : "COMPLETED",
              output_score_id: res.error ? null : scoreId,
              error_message: res.error ?? null,
            });
          }
        }
      }
    }

    if (producedScores.length > 0) {
      await this.store.writeScores(producedScores);
    }

    return producedScores;
  }
}
