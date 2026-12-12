import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getPromptByLabelOrVersion } from "@rea-oea/shared";
import { getWebPgPool, getWebPromptCache } from "./db-clients";
import type { SpanRecord } from "./types";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface PromptVersionRecord {
  id: string;
  project_id: string;
  name: string;
  type: "text" | "chat";
  version: number;
  template: string | ChatMessage[];
  config: Record<string, unknown>;
  labels: string[];
  tags: string[];
  commit_message: string;
  created_at: string;
  updated_at: string;
}

export interface PlaygroundState {
  spanId?: string;
  provider: "openai" | "anthropic" | "ollama";
  model: string;
  temperature: number;
  maxTokens: number;
  messages: ChatMessage[];
  variables: Record<string, string>;
}

export interface PlaygroundRunResult {
  provider: string;
  model: string;
  output: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  mode: "live" | "simulated";
}

function resolvePromptsSeed(): string {
  const candidates = [
    resolve(process.cwd(), "docs/fixtures/prompts.seed.json"),
    resolve(process.cwd(), "../../docs/fixtures/prompts.seed.json"),
  ];
  return candidates.find((c) => existsSync(c)) ?? candidates[1] ?? candidates[0]!;
}

let promptStore: PromptVersionRecord[] | null = null;

function initPrompts(): PromptVersionRecord[] {
  if (promptStore) return promptStore;
  const parsed = JSON.parse(readFileSync(resolvePromptsSeed(), "utf8")) as {
    prompts: PromptVersionRecord[];
  };
  promptStore = [...parsed.prompts];
  return promptStore;
}

export function computePromptEtag(prompt: PromptVersionRecord): string {
  const hash = createHash("sha256")
    .update(`${prompt.name}:${prompt.version}:${prompt.labels.join(",")}:${JSON.stringify(prompt.template)}`)
    .digest("hex")
    .slice(0, 16);
  return `"${hash}"`;
}

export function extractMustacheVariables(template: string | ChatMessage[]): string[] {
  const text =
    typeof template === "string"
      ? template
      : template.map((m) => m.content).join("\n");
  const found = new Set<string>();
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}

export function compilePromptTemplate(
  template: string | ChatMessage[],
  variables: Record<string, string>,
): string | ChatMessage[] {
  const replaceVars = (str: string) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) =>
      variables[key] !== undefined ? variables[key]! : `{{${key}}}`,
    );

  if (typeof template === "string") {
    return replaceVars(template);
  }
  return template.map((msg) => ({
    ...msg,
    content: replaceVars(msg.content),
  }));
}

export function listPrompts(projectId: string): PromptVersionRecord[] {
  return initPrompts()
    .map((p) => ({ ...p, project_id: projectId }))
    .sort((a, b) => a.name.localeCompare(b.name) || b.version - a.version);
}

export async function listPromptsAsync(projectId: string): Promise<PromptVersionRecord[]> {
  const pool = getWebPgPool();
  if (pool) {
    try {
      const res = await pool.query<{
        id: string;
        project_id: string;
        name: string;
        version: number;
        type: "text" | "chat";
        template: string | ChatMessage[];
        config: Record<string, unknown>;
        labels: string[];
        tags: string[];
        commit_message: string | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, project_id, name, version, type, template, config, labels, tags,
                commit_message, created_at, updated_at
         FROM prompts
         WHERE project_id = $1
         ORDER BY name ASC, version DESC`,
        [projectId],
      );
      if (res.rows.length > 0) {
        return res.rows.map((r) => ({
          ...r,
          commit_message: r.commit_message ?? "",
          created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
          updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
        }));
      }
    } catch {
      // Fallback to fixture store when Postgres is offline
    }
  }
  return listPrompts(projectId);
}

export function getPromptByName(
  projectId: string,
  name: string,
  options?: { label?: string; version?: number },
): { prompt: PromptVersionRecord; etag: string } | null {
  const versions = initPrompts()
    .filter((p) => p.name === name)
    .sort((a, b) => b.version - a.version);

  if (versions.length === 0) return null;

  let chosen: PromptVersionRecord | undefined;
  if (options?.version !== undefined) {
    chosen = versions.find((v) => v.version === options.version);
  } else {
    const targetLabel = options?.label ?? "production";
    chosen =
      versions.find((v) => v.labels.includes(targetLabel)) ??
      versions[0];
  }

  if (!chosen) return null;
  const result = { ...chosen, project_id: projectId };
  return { prompt: result, etag: computePromptEtag(result) };
}

export async function getPromptByNameAsync(
  projectId: string,
  name: string,
  options?: { label?: string; version?: number },
): Promise<{ prompt: PromptVersionRecord; etag: string } | null> {
  const pool = getWebPgPool();
  if (pool) {
    try {
      const cache = getWebPromptCache();
      const cacheKey = options?.version !== undefined ? options.version : (options?.label ?? "production");
      const cached = await cache.getByLabelOrVersion(projectId, name, cacheKey, () =>
        getPromptByLabelOrVersion(pool, projectId, name, options),
      );
      if (cached.value) {
        const p = cached.value;
        const record: PromptVersionRecord = {
          id: p.id,
          project_id: p.project_id,
          name: p.name,
          version: p.version,
          type: p.type,
          template: p.template as string | ChatMessage[],
          config: p.config,
          labels: p.labels,
          tags: p.tags,
          commit_message: p.commit_message ?? "",
          created_at: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
          updated_at: p.updated_at ? new Date(p.updated_at).toISOString() : new Date().toISOString(),
        };
        return { prompt: record, etag: computePromptEtag(record) };
      }
    } catch {
      // Fallback to in-memory store when Postgres is offline
    }
  }
  return getPromptByName(projectId, name, options);
}

export function createPromptVersion(
  projectId: string,
  input: {
    name: string;
    type?: "text" | "chat";
    template: string | ChatMessage[];
    config?: Record<string, unknown>;
    labels?: string[];
    tags?: string[];
    commit_message?: string;
  },
): PromptVersionRecord {
  const all = initPrompts();
  const existing = all.filter((p) => p.name === input.name);
  const nextVersion =
    existing.length > 0 ? Math.max(...existing.map((e) => e.version)) + 1 : 1;

  const newLabels = input.labels ?? [];
  if (newLabels.length > 0) {
    for (const prev of existing) {
      prev.labels = prev.labels.filter((l) => !newLabels.includes(l));
    }
  }

  const now = new Date().toISOString();
  const created: PromptVersionRecord = {
    id: `prompt_${input.name}_v${nextVersion}_${Date.now()}`,
    project_id: projectId,
    name: input.name,
    type: input.type ?? (Array.isArray(input.template) ? "chat" : "text"),
    version: nextVersion,
    template: input.template,
    config: input.config ?? { model: "gpt-4o-mini", temperature: 0.2 },
    labels: newLabels,
    tags: input.tags ?? [],
    commit_message: input.commit_message ?? `Version ${nextVersion}`,
    created_at: now,
    updated_at: now,
  };
  all.push(created);
  return created;
}

export async function createPromptVersionAsync(
  projectId: string,
  input: {
    name: string;
    type?: "text" | "chat";
    template: string | ChatMessage[];
    config?: Record<string, unknown>;
    labels?: string[];
    tags?: string[];
    commit_message?: string;
  },
): Promise<PromptVersionRecord> {
  const pool = getWebPgPool();
  if (pool) {
    const client = await pool.connect().catch(() => null);
    if (client) {
      try {
        await client.query("BEGIN");
        const maxRes = await client.query<{ max_v: number | null }>(
          `SELECT MAX(version) AS max_v FROM prompts WHERE project_id = $1 AND name = $2`,
          [projectId, input.name],
        );
        const nextVersion = Number(maxRes.rows[0]?.max_v ?? 0) + 1;
        const labels = input.labels ?? [];
        for (const label of labels) {
          await client.query(
            `UPDATE prompts SET labels = array_remove(labels, $3), updated_at = NOW()
             WHERE project_id = $1 AND name = $2 AND $3 = ANY(labels)`,
            [projectId, input.name, label],
          );
        }

        const id = `prompt_${randomUUID()}`;
        const type = input.type ?? (Array.isArray(input.template) ? "chat" : "text");
        const config = input.config ?? { model: "gpt-4o-mini", temperature: 0.2 };
        const tags = input.tags ?? [];
        const commitMessage = input.commit_message ?? `Version ${nextVersion}`;

        const insRes = await client.query<{ created_at: Date; updated_at: Date }>(
          `INSERT INTO prompts (id, project_id, name, version, type, template, config, labels, tags, commit_message)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)
           RETURNING created_at, updated_at`,
          [
            id,
            projectId,
            input.name,
            nextVersion,
            type,
            JSON.stringify(input.template),
            JSON.stringify(config),
            labels,
            tags,
            commitMessage,
          ],
        );

        await client.query(
          `INSERT INTO prompt_events (id, project_id, prompt_id, prompt_name, version, action, labels_before, labels_after)
           VALUES ($1, $2, $3, $4, $5, 'CREATED', ARRAY[]::TEXT[], $6)`,
          [`pevt_${randomUUID()}`, projectId, id, input.name, nextVersion, labels],
        );

        await client.query("COMMIT");
        await getWebPromptCache().invalidatePrompt(projectId, input.name).catch(() => undefined);

        const ts = insRes.rows[0];
        return {
          id,
          project_id: projectId,
          name: input.name,
          version: nextVersion,
          type,
          template: input.template,
          config,
          labels,
          tags,
          commit_message: commitMessage,
          created_at: ts?.created_at ? ts.created_at.toISOString() : new Date().toISOString(),
          updated_at: ts?.updated_at ? ts.updated_at.toISOString() : new Date().toISOString(),
        };
      } catch {
        await client.query("ROLLBACK").catch(() => undefined);
      } finally {
        client.release();
      }
    }
  }
  return createPromptVersion(projectId, input);
}

export function promotePromptLabel(
  name: string,
  version: number,
  label: string,
): PromptVersionRecord | null {
  const all = initPrompts();
  const siblings = all.filter((p) => p.name === name);
  const target = siblings.find((p) => p.version === version);
  if (!target) return null;

  for (const p of siblings) {
    p.labels = p.labels.filter((l) => l !== label);
  }
  target.labels = [...target.labels, label];
  target.updated_at = new Date().toISOString();
  return target;
}

export async function promotePromptLabelAsync(
  projectId: string,
  name: string,
  version: number,
  label: string,
): Promise<PromptVersionRecord | null> {
  const pool = getWebPgPool();
  if (pool) {
    const client = await pool.connect().catch(() => null);
    if (client) {
      try {
        await client.query("BEGIN");
        const targetRes = await client.query<{
          id: string;
          labels: string[];
          type: "text" | "chat";
          template: string | ChatMessage[];
          config: Record<string, unknown>;
          tags: string[];
          commit_message: string | null;
          created_at: Date;
        }>(
          `SELECT id, labels, type, template, config, tags, commit_message, created_at
           FROM prompts
           WHERE project_id = $1 AND name = $2 AND version = $3
           LIMIT 1`,
          [projectId, name, version],
        );
        const target = targetRes.rows[0];
        if (!target) {
          await client.query("ROLLBACK");
          return null;
        }

        await client.query(
          `UPDATE prompts SET labels = array_remove(labels, $3), updated_at = NOW()
           WHERE project_id = $1 AND name = $2 AND $3 = ANY(labels)`,
          [projectId, name, label],
        );

        const nextLabels = target.labels.includes(label) ? target.labels : [...target.labels, label];
        const updRes = await client.query<{ updated_at: Date }>(
          `UPDATE prompts SET labels = $4, updated_at = NOW()
           WHERE id = $1 AND project_id = $2 AND version = $3
           RETURNING updated_at`,
          [target.id, projectId, version, nextLabels],
        );

        await client.query(
          `INSERT INTO prompt_events (id, project_id, prompt_id, prompt_name, version, action, labels_before, labels_after)
           VALUES ($1, $2, $3, $4, $5, 'LABEL_UPDATED', $6, $7)`,
          [`pevt_${randomUUID()}`, projectId, target.id, name, version, target.labels, nextLabels],
        );

        await client.query("COMMIT");
        await getWebPromptCache().invalidatePrompt(projectId, name).catch(() => undefined);

        return {
          id: target.id,
          project_id: projectId,
          name,
          version,
          type: target.type,
          template: target.template,
          config: target.config,
          labels: nextLabels,
          tags: target.tags,
          commit_message: target.commit_message ?? "",
          created_at: target.created_at.toISOString(),
          updated_at: updRes.rows[0]?.updated_at?.toISOString() ?? new Date().toISOString(),
        };
      } catch {
        await client.query("ROLLBACK").catch(() => undefined);
      } finally {
        client.release();
      }
    }
  }
  return promotePromptLabel(name, version, label);
}

export function extractPlaygroundStateFromSpan(span: SpanRecord): PlaygroundState {
  let messages: ChatMessage[] = [
    { role: "system", content: "You are a helpful AI assistant." },
    { role: "user", content: span.input ?? "Hello" },
  ];

  if (span.input) {
    try {
      const parsed = JSON.parse(span.input) as Record<string, unknown>;
      if (Array.isArray(parsed.messages)) {
        messages = parsed.messages.map((m: Record<string, unknown>) => ({
          role: (m.role as ChatMessage["role"]) ?? "user",
          content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
        }));
      } else if (typeof parsed.prompt === "string") {
        messages = [{ role: "user", content: parsed.prompt }];
      } else if (typeof parsed.query === "string") {
        messages = [
          {
            role: "system",
            content:
              "You are a support specialist. Ground the answer in the retrieved policy and cite the document ID.",
          },
          { role: "user", content: parsed.query },
        ];
      }
    } catch {
      messages = [{ role: "user", content: span.input }];
    }
  }

  let temperature = 0.2;
  let maxTokens = 300;
  if (span.model_parameters) {
    try {
      const params = JSON.parse(span.model_parameters) as Record<string, unknown>;
      if (typeof params.temperature === "number") temperature = params.temperature;
      if (typeof params.max_tokens === "number") maxTokens = params.max_tokens;
    } catch {
      // ignore malformed JSON
    }
  }

  const model = span.model_name ?? "gpt-4o-mini";
  const provider: PlaygroundState["provider"] = model.startsWith("claude")
    ? "anthropic"
    : model.startsWith("llama")
      ? "ollama"
      : "openai";

  return {
    spanId: span.id,
    provider,
    model,
    temperature,
    maxTokens,
    messages,
    variables: {},
  };
}

export async function executePlaygroundReplay(
  state: PlaygroundState,
  options?: { fetchFn?: typeof fetch },
): Promise<PlaygroundRunResult> {
  const start = Date.now();
  const fetchFn = options?.fetchFn ?? fetch;
  const compiledMessages = compilePromptTemplate(state.messages, state.variables) as ChatMessage[];

  if (state.provider === "openai" && process.env.OPENAI_API_KEY) {
    const baseUrl = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: state.model,
        temperature: state.temperature,
        max_tokens: state.maxTokens,
        messages: compiledMessages,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      return {
        provider: state.provider,
        model: state.model,
        output: json.choices?.[0]?.message?.content ?? "",
        latencyMs: Date.now() - start,
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
        mode: "live",
      };
    }
  }

  if (state.provider === "anthropic" && process.env.ANTHROPIC_API_KEY) {
    const systemPrompt = compiledMessages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const nonSystemMessages = compiledMessages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.content,
      }));
    const baseUrl = process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com";
    const res = await fetchFn(`${baseUrl}/v1/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: state.model,
        max_tokens: state.maxTokens,
        temperature: state.temperature,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages:
          nonSystemMessages.length > 0
            ? nonSystemMessages
            : [{ role: "user", content: "Hello" }],
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      return {
        provider: state.provider,
        model: state.model,
        output: json.content?.[0]?.text ?? "",
        latencyMs: Date.now() - start,
        promptTokens: json.usage?.input_tokens ?? 0,
        completionTokens: json.usage?.output_tokens ?? 0,
        mode: "live",
      };
    }
  }

  if (state.provider === "ollama" && process.env.OLLAMA_BASE_URL) {
    try {
      const res = await fetchFn(`${process.env.OLLAMA_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: state.model,
          stream: false,
          messages: compiledMessages,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          message?: { content?: string };
          prompt_eval_count?: number;
          eval_count?: number;
        };
        return {
          provider: state.provider,
          model: state.model,
          output: json.message?.content ?? "",
          latencyMs: Date.now() - start,
          promptTokens: json.prompt_eval_count ?? 120,
          completionTokens: json.eval_count ?? 48,
          mode: "live",
        };
      }
    } catch {
      // fall back to local simulation
    }
  }

  const lastUser =
    [...compiledMessages].reverse().find((m) => m.role === "user")?.content ?? "";
  const simulatedOutput = JSON.stringify(
    {
      answer: `Simulated replay (${state.provider}/${state.model}, temp=${state.temperature}) for: ${lastUser.slice(0, 120)}`,
      citation: state.spanId ? `replayed_from_${state.spanId}` : "playground_local_sim",
    },
    null,
    2,
  );
  return {
    provider: state.provider,
    model: state.model,
    output: simulatedOutput,
    latencyMs: Math.max(12, Date.now() - start),
    promptTokens: Math.max(24, Math.round(JSON.stringify(compiledMessages).length / 4)),
    completionTokens: Math.max(16, Math.round(simulatedOutput.length / 4)),
    mode: "simulated",
  };
}
