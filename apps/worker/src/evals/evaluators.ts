import vm from "node:vm";

export type EvaluatorKind =
  | "LLM_JUDGE"
  | "JSON_SCHEMA"
  | "CODE"
  | "REGEX"
  | "CONTAINS"
  | "EXACT_MATCH";

export interface EvaluatorDefinition {
  id: string;
  name: string;
  kind: EvaluatorKind;
  score_name: string;
  score_data_type: "NUMERIC" | "BOOLEAN" | "CATEGORICAL";
  config: Record<string, unknown>;
}

export interface EvalInputContext {
  input?: unknown;
  output?: unknown;
  expected_output?: unknown;
  context?: unknown;
  latency_ms?: number;
  status?: string;
  tags?: string[];
  feedback?: string;
}

export interface EvalResult {
  evaluatorId: string;
  scoreName: string;
  value: number;
  passed: boolean;
  rationale?: string;
  error?: string;
}

export interface FilterCondition {
  field: string;
  operator: "EQ" | "NEQ" | "GT" | "LT" | "CONTAINS";
  value: unknown;
}

export interface FilterGroup {
  operator: "AND" | "OR";
  conditions: FilterCondition[];
}

export interface EvalRuleDefinition {
  id: string;
  evaluator_id: string;
  status: "ACTIVE" | "PAUSED";
  sampling_rate: string | number;
  filter_json: FilterGroup[];
}

function stringifyValue(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val;
  return JSON.stringify(val);
}

export function renderMustache(
  template: string,
  variables: Record<string, unknown>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const value = variables[key];
    return value === undefined || value === null ? "" : stringifyValue(value);
  });
}

/** JSON Schema type predicates (typeof alone can never match "integer"/"array"/"null"). */
function matchesJsonSchemaType(value: unknown, type: string): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return value !== null && typeof value === "object" && !Array.isArray(value);
    case "null":
      return value === null;
    default:
      return typeof value === type;
  }
}

function evalJsonSchema(
  evaluator: EvaluatorDefinition,
  ctx: EvalInputContext,
): EvalResult {
  let parsed: unknown = ctx.output;
  if (typeof ctx.output === "string") {
    try {
      parsed = JSON.parse(ctx.output);
    } catch {
      return {
        evaluatorId: evaluator.id,
        scoreName: evaluator.score_name,
        value: 0,
        passed: false,
        rationale: "Output is not valid JSON",
      };
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: 0,
      passed: false,
      rationale: "Parsed JSON is not an object",
    };
  }

  const schema = (evaluator.config.schema ?? {}) as {
    required?: string[];
    properties?: Record<string, { type?: string }>;
    additionalProperties?: boolean;
  };
  const record = parsed as Record<string, unknown>;

  for (const reqField of schema.required ?? []) {
    if (!(reqField in record)) {
      return {
        evaluatorId: evaluator.id,
        scoreName: evaluator.score_name,
        value: 0,
        passed: false,
        rationale: `Missing required field "${reqField}"`,
      };
    }
  }

  if (schema.properties) {
    for (const [key, propDef] of Object.entries(schema.properties)) {
      if (key in record && propDef.type && !matchesJsonSchemaType(record[key], propDef.type)) {
        return {
          evaluatorId: evaluator.id,
          scoreName: evaluator.score_name,
          value: 0,
          passed: false,
          rationale: `Field "${key}" expected type ${propDef.type}`,
        };
      }
    }
    if (schema.additionalProperties === false) {
      const allowed = new Set(Object.keys(schema.properties));
      for (const key of Object.keys(record)) {
        if (!allowed.has(key)) {
          return {
            evaluatorId: evaluator.id,
            scoreName: evaluator.score_name,
            value: 0,
            passed: false,
            rationale: `Unexpected property "${key}"`,
          };
        }
      }
    }
  }

  return {
    evaluatorId: evaluator.id,
    scoreName: evaluator.score_name,
    value: 1,
    passed: true,
    rationale: "JSON schema validation passed",
  };
}

/**
 * WARNING: `node:vm` is NOT a security boundary — determined code can escape
 * via prototype/constructor chains. CODE evaluators are therefore trusted
 * definitions (authored by project admins), and the denylist + frozen,
 * deep-cloned context below are defense-in-depth only, not isolation.
 * Never execute untrusted tenants' code with this evaluator kind.
 */
const FORBIDDEN_CODE_TOKENS = [
  "constructor",
  "__proto__",
  "prototype",
  "require",
  "process.",
  "globalThis",
  "eval(",
  "Function(",
  "import(",
  "module",
  "exports",
];

function deepFreezeJsonClone<T>(value: T): T {
  const cloned = JSON.parse(JSON.stringify(value ?? {})) as T;
  const freeze = (v: unknown): void => {
    if (v && typeof v === "object") {
      Object.freeze(v);
      for (const child of Object.values(v as Record<string, unknown>)) freeze(child);
    }
  };
  freeze(cloned);
  return cloned;
}

function evalSandboxedCode(
  evaluator: EvaluatorDefinition,
  ctx: EvalInputContext,
): EvalResult {
  const source = String(evaluator.config.source ?? "return { passed: false, score: 0 };");
  const timeout = Math.min(5000, Math.max(50, Number(evaluator.config.timeout_ms ?? 1000)));

  const offending = FORBIDDEN_CODE_TOKENS.find((token) => source.includes(token));
  if (offending) {
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: 0,
      passed: false,
      error: `CODE evaluator rejected: source contains forbidden token "${offending}" (CODE evaluators must be trusted definitions)`,
    };
  }

  try {
    const wrapped = `(function(input) { ${source} })(input)`;
    const sandbox = vm.createContext(
      { input: deepFreezeJsonClone(ctx) },
      { codeGeneration: { strings: false, wasm: false } },
    );
    const out = vm.runInContext(wrapped, sandbox, { timeout }) as {
      passed?: boolean;
      score?: number;
      rationale?: string;
    };
    const score = typeof out?.score === "number" ? out.score : out?.passed ? 1 : 0;
    const passed = typeof out?.passed === "boolean" ? out.passed : score >= 0.5;
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: score,
      passed,
      rationale: out?.rationale,
    };
  } catch (err) {
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: 0,
      passed: false,
      error: err instanceof Error ? err.message : "Sandbox execution failed",
    };
  }
}

export async function runEvaluator(
  evaluator: EvaluatorDefinition,
  ctx: EvalInputContext,
  options?: { fetchFn?: typeof fetch; apiKey?: string },
): Promise<EvalResult> {
  if (evaluator.kind === "JSON_SCHEMA") {
    return evalJsonSchema(evaluator, ctx);
  }

  if (evaluator.kind === "CODE") {
    return evalSandboxedCode(evaluator, ctx);
  }

  if (evaluator.kind === "REGEX") {
    const pattern = String(evaluator.config.pattern ?? "");
    let re: RegExp;
    try {
      re = new RegExp(pattern, String(evaluator.config.flags ?? ""));
    } catch (err) {
      return {
        evaluatorId: evaluator.id,
        scoreName: evaluator.score_name,
        value: 0,
        passed: false,
        error: `Invalid regex pattern: ${err instanceof Error ? err.message : "compile failed"}`,
      };
    }
    // Cap input length: evaluator-authored patterns can still be
    // catastrophic-backtracking, so bound the work per evaluation.
    const subject = stringifyValue(ctx.output).slice(0, 10_000);
    const matched = re.test(subject);
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: matched ? 1 : 0,
      passed: matched,
    };
  }

  if (evaluator.kind === "CONTAINS") {
    const needle = String(evaluator.config.substring ?? "");
    const matched = stringifyValue(ctx.output).includes(needle);
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: matched ? 1 : 0,
      passed: matched,
    };
  }

  if (evaluator.kind === "EXACT_MATCH") {
    const matched =
      stringifyValue(ctx.output).trim() === stringifyValue(ctx.expected_output).trim();
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: matched ? 1 : 0,
      passed: matched,
    };
  }

  // LLM_JUDGE (OpenAI, Anthropic, or local Ollama)
  const provider = String(evaluator.config.provider ?? "openai").toLowerCase();
  const model = String(evaluator.config.model ?? "gpt-4o-mini");
  const rubric = renderMustache(String(evaluator.config.rubric ?? ""), {
    input: ctx.input,
    output: ctx.output,
    context: ctx.context,
    expected_output: ctx.expected_output,
  });

  const fetchFn = options?.fetchFn ?? fetch;

  try {
    let rawContent = "";
    const signal = AbortSignal.timeout(30_000);
    if (provider === "ollama") {
      const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
      const res = await fetchFn(`${baseUrl}/api/chat`, {
        method: "POST",
        signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          format: "json",
          messages: [{ role: "user", content: rubric }],
        }),
      });
      const json = (await res.json()) as { message?: { content?: string } };
      rawContent = json.message?.content ?? "{}";
    } else if (provider === "anthropic") {
      const apiKey = options?.apiKey ?? process.env.ANTHROPIC_API_KEY ?? "";
      const res = await fetchFn("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 256,
          messages: [{ role: "user", content: rubric }],
        }),
      });
      const json = (await res.json()) as { content?: Array<{ text?: string }> };
      rawContent = json.content?.[0]?.text ?? "{}";
    } else {
      const apiKey = options?.apiKey ?? process.env.OPENAI_API_KEY ?? "";
      const baseUrl = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: rubric }],
        }),
      });
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawContent = json.choices?.[0]?.message?.content ?? "{}";
    }

    const parsed = JSON.parse(rawContent) as { score?: number; rationale?: string };
    const value = typeof parsed.score === "number" ? parsed.score : 0;
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value,
      passed: value >= 0.7,
      rationale: parsed.rationale,
    };
  } catch (err) {
    return {
      evaluatorId: evaluator.id,
      scoreName: evaluator.score_name,
      value: 0,
      passed: false,
      error: err instanceof Error ? err.message : "LLM judge invocation failed",
    };
  }
}

function matchCondition(cond: FilterCondition, trace: EvalInputContext): boolean {
  const actual = (trace as Record<string, unknown>)[cond.field];
  switch (cond.operator) {
    case "EQ":
      return actual === cond.value;
    case "NEQ":
      return actual !== cond.value;
    case "GT":
      return Number(actual) > Number(cond.value);
    case "LT":
      return Number(actual) < Number(cond.value);
    case "CONTAINS":
      if (Array.isArray(actual)) return actual.includes(cond.value);
      return stringifyValue(actual).includes(String(cond.value));
    default:
      return false;
  }
}

export function shouldSampleTrace(
  rule: EvalRuleDefinition,
  trace: EvalInputContext,
  randomFn: () => number = Math.random,
): boolean {
  if (rule.status !== "ACTIVE") return false;

  for (const group of rule.filter_json) {
    const matched =
      group.operator === "OR"
        ? group.conditions.some((c) => matchCondition(c, trace))
        : group.conditions.every((c) => matchCondition(c, trace));
    if (!matched) return false;
  }

  const rate = Number(rule.sampling_rate);
  if (rate >= 1) return true;
  if (rate <= 0) return false;
  return randomFn() < rate;
}
