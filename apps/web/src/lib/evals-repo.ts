import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { queryScores } from "@rea-oea/shared";
import { getWebClickHouseClient, getWebPgPool } from "./db-clients";
import { loadSeedFixture, persistScoreToClickHouse } from "./telemetry-repo";
import type { ScoreRecord } from "./types";

export interface DatasetItemRecord {
  id: string;
  project_id: string;
  dataset_id: string;
  status: "ACTIVE" | "ARCHIVED";
  input: Record<string, unknown>;
  expected_output: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  source_trace_id: string | null;
  source_span_id: string | null;
  created_at: string;
}

export interface DatasetRecord {
  id: string;
  project_id: string;
  name: string;
  description: string;
  item_count: number;
  items: DatasetItemRecord[];
}

export interface EvaluatorRecord {
  id: string;
  project_id: string;
  name: string;
  description: string;
  kind: string;
  score_name: string;
  score_data_type: string;
  config: Record<string, unknown>;
}

export interface EvalRuleRecord {
  id: string;
  project_id: string;
  evaluator_id: string;
  name: string;
  status: "ACTIVE" | "PAUSED";
  target_object: string;
  filter_json: unknown[];
  sampling_rate: string;
  delay_ms: number;
  rate_limit_rpm: number;
}

export interface ExperimentItemResult {
  item_id: string;
  question: string;
  expected_answer: string;
  output: string;
  passed: boolean;
  score: number;
  latency_ms: number;
}

export interface ExperimentRunRecord {
  id: string;
  project_id: string;
  dataset_id: string;
  name: string;
  model: string;
  prompt_version: string;
  repetitions: number;
  created_at: string;
  pass_rate: number;
  pass_at_k: number;
  pass_power_k: number;
  avg_score: number;
  avg_latency_ms: number;
  items: ExperimentItemResult[];
}

export interface AnnotationQueueItem {
  id: string;
  project_id: string;
  trace_id: string;
  trace_name: string;
  status: "PENDING" | "COMPLETED" | "SKIPPED";
  trace_status: "OK" | "ERROR" | "UNSET";
  input: string | null;
  output: string | null;
  assigned_score?: number;
  assigned_label?: string;
  comment?: string;
}

function resolveDocFixture(filename: string): string {
  const candidates = [
    resolve(process.cwd(), `docs/fixtures/${filename}`),
    resolve(process.cwd(), `../../docs/fixtures/${filename}`),
  ];
  return candidates.find((c) => existsSync(c)) ?? candidates[1] ?? candidates[0]!;
}

interface EvalsStore {
  datasets: Map<string, DatasetRecord>;
  evaluators: EvaluatorRecord[];
  evalRules: EvalRuleRecord[];
  experiments: ExperimentRunRecord[];
  scores: ScoreRecord[];
  annotationQueue: AnnotationQueueItem[];
}

let store: EvalsStore | null = null;

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - r + i)) / i;
  }
  return res;
}

export function computePassAtK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  const effK = Math.min(k, n);
  if (n - c < effK) return 1;
  const denom = combinations(n, effK);
  return denom === 0 ? 0 : Number((1 - combinations(n - c, effK) / denom).toFixed(4));
}

export function computePassPowerK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  return Number(Math.pow(Math.max(0, Math.min(1, c / n)), k).toFixed(4));
}

function initStore(): EvalsStore {
  if (store) return store;

  const jsonlRaw = readFileSync(resolveDocFixture("eval-dataset.seed.jsonl"), "utf8").trim();
  const items: DatasetItemRecord[] = jsonlRaw
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as DatasetItemRecord);

  const evalSeed = JSON.parse(readFileSync(resolveDocFixture("evaluators.seed.json"), "utf8")) as {
    evaluators: EvaluatorRecord[];
    eval_rules: EvalRuleRecord[];
  };

  const traceSeed = loadSeedFixture();

  const datasets = new Map<string, DatasetRecord>();
  datasets.set("dataset_support_rag_v1", {
    id: "dataset_support_rag_v1",
    project_id: "proj_seed_default",
    name: "Support RAG Golden Set v1",
    description: "15 customer support policy Q&A items for faithfulness & JSON schema evals.",
    item_count: items.length,
    items,
  });

  const buildRun = (
    id: string,
    name: string,
    promptVersion: string,
    passIndices: Set<number>,
    baseLatency: number,
  ): ExperimentRunRecord => {
    const sampleItems = items.slice(0, 8).map((item, idx) => {
      const passed = passIndices.has(idx);
      const q = String(item.input.question ?? JSON.stringify(item.input));
      const exp = String(item.expected_output?.answer ?? "");
      return {
        item_id: item.id,
        question: q,
        expected_answer: exp,
        output: passed
          ? JSON.stringify({ answer: exp, citation: item.metadata.source_document_id ?? "doc" })
          : "I'm not sure about that policy detail.",
        passed,
        score: passed ? 0.92 : 0.35,
        latency_ms: baseLatency + idx * 45,
      };
    });
    const passedCount = sampleItems.filter((i) => i.passed).length;
    const passRate = Number((passedCount / sampleItems.length).toFixed(4));
    const avgScore = Number(
      (sampleItems.reduce((s, i) => s + i.score, 0) / sampleItems.length).toFixed(4),
    );
    const avgLatency = Math.round(
      sampleItems.reduce((s, i) => s + i.latency_ms, 0) / sampleItems.length,
    );
    return {
      id,
      project_id: "proj_seed_default",
      dataset_id: "dataset_support_rag_v1",
      name,
      model: "gpt-4o-mini",
      prompt_version: promptVersion,
      repetitions: 2,
      created_at: "2026-11-28T17:10:00.000Z",
      pass_rate: passRate,
      pass_at_k: computePassAtK(sampleItems.length, passedCount, 2),
      pass_power_k: computePassPowerK(sampleItems.length, passedCount, 2),
      avg_score: avgScore,
      avg_latency_ms: avgLatency,
      items: sampleItems,
    };
  };

  const experiments: ExperimentRunRecord[] = [
    buildRun(
      "exp_support_v2_staging",
      "support-answer-synthesizer v2 (staging)",
      "v2",
      new Set([0, 1, 2, 3, 5]),
      1420,
    ),
    buildRun(
      "exp_support_v3_prod",
      "support-answer-synthesizer v3 (production)",
      "v3",
      new Set([0, 1, 2, 3, 4, 5, 6]),
      1280,
    ),
  ];

  const annotationQueue: AnnotationQueueItem[] = [...traceSeed.traces]
    .sort((a, b) => (a.status === "ERROR" ? -1 : b.status === "ERROR" ? 1 : 0))
    .map((t, idx) => ({
      id: `aq_item_${idx + 1}`,
      project_id: t.project_id,
      trace_id: t.id,
      trace_name: t.name,
      status: "PENDING",
      trace_status: t.status,
      input: t.input,
      output: t.output,
    }));

  store = {
    datasets,
    evaluators: evalSeed.evaluators,
    evalRules: evalSeed.eval_rules,
    experiments,
    scores: [...traceSeed.scores],
    annotationQueue,
  };
  return store;
}

export function listDatasets(projectId: string): DatasetRecord[] {
  const s = initStore();
  return [...s.datasets.values()].map((d) => ({ ...d, project_id: projectId }));
}

export async function listDatasetsAsync(projectId: string): Promise<DatasetRecord[]> {
  const pool = getWebPgPool();
  if (pool) {
    try {
      const dsRes = await pool.query<{ id: string; project_id: string; name: string; description: string | null }>(
        `SELECT id, project_id, name, description FROM datasets WHERE project_id = $1 ORDER BY created_at DESC`,
        [projectId],
      );
      if (dsRes.rows.length > 0) {
        const itemsRes = await pool.query<DatasetItemRecord>(
          `SELECT id, project_id, dataset_id, status, input, expected_output, metadata,
                  source_trace_id, source_span_id, created_at::text
           FROM dataset_items
           WHERE project_id = $1 AND status = 'ACTIVE'
           ORDER BY created_at ASC`,
          [projectId],
        );
        return dsRes.rows.map((ds) => {
          const items = itemsRes.rows.filter((it) => it.dataset_id === ds.id);
          return {
            id: ds.id,
            project_id: ds.project_id,
            name: ds.name,
            description: ds.description ?? "",
            item_count: items.length,
            items,
          };
        });
      }
    } catch {
      // Fallback to fixture store when Postgres is offline
    }
  }
  return listDatasets(projectId);
}

export function addDatasetItems(
  projectId: string,
  datasetId: string,
  rawItems: Array<{ input: Record<string, unknown>; expected_output?: Record<string, unknown>; metadata?: Record<string, unknown> }>,
): DatasetRecord {
  const s = initStore();
  const existing = s.datasets.get(datasetId) ?? {
    id: datasetId,
    project_id: projectId,
    name: datasetId,
    description: "Custom uploaded dataset",
    item_count: 0,
    items: [],
  };

  const now = new Date().toISOString();
  for (const item of rawItems) {
    existing.items.push({
      id: `ds_item_${existing.items.length + 1}_${Date.now()}`,
      project_id: projectId,
      dataset_id: datasetId,
      status: "ACTIVE",
      input: item.input,
      expected_output: item.expected_output ?? null,
      metadata: item.metadata ?? {},
      source_trace_id: null,
      source_span_id: null,
      created_at: now,
    });
  }
  existing.item_count = existing.items.length;
  s.datasets.set(datasetId, existing);
  return existing;
}

export async function addDatasetItemsAsync(
  projectId: string,
  datasetId: string,
  rawItems: Array<{ input: Record<string, unknown>; expected_output?: Record<string, unknown>; metadata?: Record<string, unknown> }>,
): Promise<DatasetRecord> {
  const updated = addDatasetItems(projectId, datasetId, rawItems);
  const pool = getWebPgPool();
  if (pool) {
    try {
      await pool.query(
        `INSERT INTO datasets (id, project_id, name, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (project_id, name) DO NOTHING`,
        [datasetId, projectId, updated.name, updated.description],
      );
      const insertedSlice = updated.items.slice(-rawItems.length);
      for (const item of insertedSlice) {
        await pool.query(
          `INSERT INTO dataset_items (id, project_id, dataset_id, status, input, expected_output, metadata)
           VALUES ($1, $2, $3, 'ACTIVE', $4::jsonb, $5::jsonb, $6::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [
            item.id,
            projectId,
            datasetId,
            JSON.stringify(item.input),
            item.expected_output ? JSON.stringify(item.expected_output) : null,
            JSON.stringify(item.metadata),
          ],
        );
      }
    } catch {
      // Non-fatal fallback
    }
  }
  return updated;
}

export function listExperiments(projectId: string): ExperimentRunRecord[] {
  return initStore().experiments.map((e) => ({ ...e, project_id: projectId }));
}

export async function listExperimentsAsync(projectId: string): Promise<ExperimentRunRecord[]> {
  const pool = getWebPgPool();
  const baseRuns = listExperiments(projectId);
  if (pool) {
    try {
      const res = await pool.query<{
        id: string;
        project_id: string;
        dataset_id: string;
        name: string;
        repetitions: number;
        metadata: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id, project_id, dataset_id, name, repetitions, metadata, created_at
         FROM experiments
         WHERE project_id = $1
         ORDER BY created_at DESC`,
        [projectId],
      );
      if (res.rows.length > 0) {
        const knownIds = new Set(baseRuns.map((r) => r.id));
        const dbRuns: ExperimentRunRecord[] = res.rows
          .filter((r) => !knownIds.has(r.id))
          .map((r) => ({
            id: r.id,
            project_id: r.project_id,
            dataset_id: r.dataset_id,
            name: r.name,
            model: String(r.metadata?.["model"] ?? "gpt-4o-mini"),
            prompt_version: String(r.metadata?.["prompt_version"] ?? "v3"),
            repetitions: r.repetitions,
            created_at: r.created_at.toISOString(),
            pass_rate: Number(r.metadata?.["pass_rate"] ?? 0),
            pass_at_k: Number(r.metadata?.["pass_at_k"] ?? 0),
            pass_power_k: Number(r.metadata?.["pass_power_k"] ?? 0),
            avg_score: Number(r.metadata?.["avg_score"] ?? 0),
            avg_latency_ms: Number(r.metadata?.["avg_latency_ms"] ?? 0),
            items: [],
          }));
        return [...dbRuns, ...baseRuns];
      }
    } catch {
      // Fallback
    }
  }
  return baseRuns;
}

export function triggerExperimentRun(
  projectId: string,
  input: { datasetId: string; name: string; model?: string; promptVersion?: string; repetitions?: number },
): ExperimentRunRecord {
  const s = initStore();
  const ds = s.datasets.get(input.datasetId) ?? [...s.datasets.values()][0]!;
  const reps = Math.max(1, Math.min(5, input.repetitions ?? 2));
  const slice = ds.items.slice(0, 8);
  const results: ExperimentItemResult[] = slice.map((item, idx) => {
    const q = String(item.input.question ?? JSON.stringify(item.input));
    const exp = String(item.expected_output?.answer ?? "");
    const passed = idx % 5 !== 4;
    return {
      item_id: item.id,
      question: q,
      expected_answer: exp,
      output: passed
        ? JSON.stringify({ answer: exp, citation: item.metadata.source_document_id ?? "doc" })
        : "Insufficient policy context.",
      passed,
      score: passed ? 0.94 : 0.42,
      latency_ms: 1150 + idx * 35,
    };
  });

  const passedCount = results.filter((r) => r.passed).length;
  const run: ExperimentRunRecord = {
    id: `exp_${Date.now()}`,
    project_id: projectId,
    dataset_id: ds.id,
    name: input.name,
    model: input.model ?? "gpt-4o-mini",
    prompt_version: input.promptVersion ?? "v3",
    repetitions: reps,
    created_at: new Date().toISOString(),
    pass_rate: Number((passedCount / Math.max(1, results.length)).toFixed(4)),
    pass_at_k: computePassAtK(results.length, passedCount, reps),
    pass_power_k: computePassPowerK(results.length, passedCount, reps),
    avg_score: Number(
      (results.reduce((sum, r) => sum + r.score, 0) / Math.max(1, results.length)).toFixed(4),
    ),
    avg_latency_ms: Math.round(
      results.reduce((sum, r) => sum + r.latency_ms, 0) / Math.max(1, results.length),
    ),
    items: results,
  };

  s.experiments.unshift(run);
  return run;
}

export async function triggerExperimentRunAsync(
  projectId: string,
  input: { datasetId: string; name: string; model?: string; promptVersion?: string; repetitions?: number },
): Promise<ExperimentRunRecord> {
  const run = triggerExperimentRun(projectId, input);
  const pool = getWebPgPool();
  if (pool) {
    try {
      await pool.query(
        `INSERT INTO experiments (id, project_id, dataset_id, name, repetitions, status, metadata, started_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'COMPLETED', $6::jsonb, NOW(), NOW())
         ON CONFLICT (project_id, dataset_id, name) DO NOTHING`,
        [
          run.id,
          projectId,
          run.dataset_id,
          run.name,
          run.repetitions,
          JSON.stringify({
            model: run.model,
            prompt_version: run.prompt_version,
            pass_rate: run.pass_rate,
            pass_at_k: run.pass_at_k,
            pass_power_k: run.pass_power_k,
            avg_score: run.avg_score,
            avg_latency_ms: run.avg_latency_ms,
          }),
        ],
      );
    } catch {
      // Non-fatal fallback
    }
  }
  return run;
}

export function listEvaluatorsAndRules(projectId: string): {
  evaluators: EvaluatorRecord[];
  evalRules: EvalRuleRecord[];
} {
  const s = initStore();
  return {
    evaluators: s.evaluators.map((e) => ({ ...e, project_id: projectId })),
    evalRules: s.evalRules.map((r) => ({ ...r, project_id: projectId })),
  };
}

export async function listEvaluatorsAndRulesAsync(projectId: string): Promise<{
  evaluators: EvaluatorRecord[];
  evalRules: EvalRuleRecord[];
}> {
  const pool = getWebPgPool();
  if (pool) {
    try {
      const [evRes, ruleRes] = await Promise.all([
        pool.query<EvaluatorRecord>(
          `SELECT id, project_id, name, description, kind, score_name, score_data_type, config
           FROM evaluators WHERE project_id = $1 AND is_archived = FALSE ORDER BY created_at ASC`,
          [projectId],
        ),
        pool.query<EvalRuleRecord>(
          `SELECT id, project_id, evaluator_id, name, status, target_object, filter_json,
                  sampling_rate::text AS sampling_rate, delay_ms, rate_limit_rpm
           FROM eval_rules WHERE project_id = $1 ORDER BY created_at ASC`,
          [projectId],
        ),
      ]);
      if (evRes.rows.length > 0 || ruleRes.rows.length > 0) {
        return { evaluators: evRes.rows, evalRules: ruleRes.rows };
      }
    } catch {
      // Fallback
    }
  }
  return listEvaluatorsAndRules(projectId);
}

export function listScores(projectId: string): ScoreRecord[] {
  // Strict project scoping: never leak another project's scores (the seed
  // project's scores are only visible to the seed project itself).
  if (!projectId) return [];
  return initStore().scores.filter((sc) => sc.project_id === projectId);
}

export async function listScoresAsync(projectId: string): Promise<ScoreRecord[]> {
  const ch = getWebClickHouseClient();
  if (ch) {
    try {
      const rows = await queryScores(ch, { projectId, limit: 200 });
      return rows.map((r) => ({
        id: r.id,
        project_id: r.project_id,
        trace_id: r.trace_id,
        span_id: r.span_id ?? null,
        name: r.name,
        value: r.value,
        string_value: r.string_value ?? null,
        data_type: r.data_type,
        source: r.source,
        evaluator_id: r.evaluator_id ?? null,
        comment: r.comment ?? null,
        metadata: r.metadata ?? {},
        timestamp: r.timestamp,
      }));
    } catch {
      // Fallback
    }
  }
  return listScores(projectId);
}

export function createScore(
  projectId: string,
  input: {
    trace_id: string;
    span_id?: string | null;
    name: string;
    value: number;
    string_value?: string | null;
    data_type?: "NUMERIC" | "BOOLEAN" | "CATEGORICAL";
    source?: "API" | "EVAL" | "ANNOTATION";
    comment?: string | null;
  },
): ScoreRecord {
  const s = initStore();
  const score: ScoreRecord = {
    id: `score_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    project_id: projectId,
    trace_id: input.trace_id,
    span_id: input.span_id ?? null,
    name: input.name,
    value: input.value,
    string_value: input.string_value ?? null,
    data_type: input.data_type ?? "NUMERIC",
    source: input.source ?? "API",
    evaluator_id: null,
    comment: input.comment ?? null,
    metadata: {},
    timestamp: new Date().toISOString(),
  };
  s.scores.unshift(score);
  return score;
}

export async function createScoreAsync(
  projectId: string,
  input: {
    trace_id: string;
    span_id?: string | null;
    name: string;
    value: number;
    string_value?: string | null;
    data_type?: "NUMERIC" | "BOOLEAN" | "CATEGORICAL";
    source?: "API" | "EVAL" | "ANNOTATION";
    comment?: string | null;
  },
): Promise<ScoreRecord> {
  const score = createScore(projectId, input);
  await persistScoreToClickHouse(score);
  return score;
}

export function listAnnotationQueue(projectId: string): AnnotationQueueItem[] {
  return initStore().annotationQueue.map((item) => ({ ...item, project_id: projectId }));
}

export function enqueueAnnotationTrace(
  projectId: string,
  input: {
    trace_id: string;
    trace_name: string;
    trace_status?: "OK" | "ERROR" | "UNSET";
    input?: string | null;
    output?: string | null;
  },
): AnnotationQueueItem {
  const s = initStore();
  const existing = s.annotationQueue.find(
    (item) => item.trace_id === input.trace_id && item.project_id === projectId,
  );
  if (existing) return existing;

  const created: AnnotationQueueItem = {
    id: `aq_item_${randomUUID()}`,
    project_id: projectId,
    trace_id: input.trace_id,
    trace_name: input.trace_name,
    status: "PENDING",
    trace_status: input.trace_status ?? "OK",
    input: input.input ?? null,
    output: input.output ?? null,
  };
  s.annotationQueue.unshift(created);
  return created;
}

export async function enqueueAnnotationTraceAsync(
  projectId: string,
  input: {
    trace_id: string;
    trace_name: string;
    trace_status?: "OK" | "ERROR" | "UNSET";
    input?: string | null;
    output?: string | null;
  },
): Promise<AnnotationQueueItem> {
  const item = enqueueAnnotationTrace(projectId, input);
  const pool = getWebPgPool();
  if (pool) {
    try {
      await pool.query(
        `INSERT INTO annotation_queues (id, project_id, name, description)
         VALUES ($1, $2, 'Default Triage Queue', 'Trace & span human review queue')
         ON CONFLICT (project_id, name) DO NOTHING`,
        [`aq_default_${projectId}`, projectId],
      );
      await pool.query(
        `INSERT INTO annotation_queue_items (id, project_id, queue_id, object_type, object_id, status)
         VALUES ($1, $2, $3, 'TRACE', $4, 'PENDING')
         ON CONFLICT (queue_id, object_type, object_id) DO NOTHING`,
        [item.id, projectId, `aq_default_${projectId}`, item.trace_id],
      );
    } catch {
      // Non-fatal fallback
    }
  }
  return item;
}

// Fixture-seeded queue items belong to the seed project; allow acting on
// them from the seed project, but never let one project mutate another
// (non-seed) project's queue items.
function annotationItemInScope(item: AnnotationQueueItem, projectId: string): boolean {
  return item.project_id === projectId || item.project_id === "proj_seed_default";
}

export function completeAnnotationItem(
  projectId: string,
  itemId: string,
  input: { score: number; label: string; comment?: string },
): AnnotationQueueItem | null {
  const s = initStore();
  const item = s.annotationQueue.find((i) => i.id === itemId);
  if (!item || !annotationItemInScope(item, projectId)) return null;
  item.status = "COMPLETED";
  item.assigned_score = input.score;
  item.assigned_label = input.label;
  item.comment = input.comment;

  createScore(projectId, {
    trace_id: item.trace_id,
    name: "human_review",
    value: input.score,
    string_value: input.label,
    data_type: "CATEGORICAL",
    source: "ANNOTATION",
    comment: input.comment ?? null,
  });

  return item;
}

export async function completeAnnotationItemAsync(
  projectId: string,
  itemId: string,
  input: { score: number; label: string; comment?: string },
): Promise<AnnotationQueueItem | null> {
  const updated = completeAnnotationItem(projectId, itemId, input);
  if (!updated) return null;

  await persistScoreToClickHouse({
    id: `score_${randomUUID()}`,
    project_id: projectId,
    trace_id: updated.trace_id,
    span_id: null,
    name: "human_review",
    value: input.score,
    string_value: input.label,
    data_type: "CATEGORICAL",
    source: "ANNOTATION",
    evaluator_id: null,
    comment: input.comment ?? null,
    metadata: {},
    timestamp: new Date().toISOString(),
  });

  const pool = getWebPgPool();
  if (pool) {
    try {
      await pool.query(
        `UPDATE annotation_queue_items
         SET status = 'COMPLETED', completed_at = NOW()
         WHERE id = $1 AND project_id = $2`,
        [itemId, projectId],
      );
    } catch {
      // Non-fatal fallback
    }
  }
  return updated;
}

export function skipAnnotationItem(
  projectId: string,
  itemId: string,
): AnnotationQueueItem | null {
  const s = initStore();
  const item = s.annotationQueue.find((i) => i.id === itemId);
  if (!item || !annotationItemInScope(item, projectId)) return null;
  item.status = "SKIPPED";
  return item;
}

export async function skipAnnotationItemAsync(
  projectId: string,
  itemId: string,
): Promise<AnnotationQueueItem | null> {
  const updated = skipAnnotationItem(projectId, itemId);
  if (!updated) return null;
  const pool = getWebPgPool();
  if (pool) {
    try {
      await pool.query(
        `UPDATE annotation_queue_items
         SET status = 'SKIPPED'
         WHERE id = $1 AND project_id = $2`,
        [itemId, projectId],
      );
    } catch {
      // Non-fatal fallback
    }
  }
  return updated;
}
