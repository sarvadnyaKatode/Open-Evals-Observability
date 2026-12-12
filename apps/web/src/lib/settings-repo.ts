import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export interface ApiKeyRecord {
  id: string;
  project_id: string;
  name: string;
  public_key: string;
  secret_preview: string;
  secret_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked: boolean;
}

export interface LlmConnectionRecord {
  id: string;
  provider: "openai" | "anthropic" | "ollama";
  label: string;
  base_url: string;
  default_model: string;
  has_api_key: boolean;
  api_key_preview: string | null;
  updated_at: string;
}

export interface ProjectSettingsRecord {
  project_id: string;
  name: string;
  retention_days: number;
  high_throughput: boolean;
  otlp_endpoint_path: string;
  api_keys: ApiKeyRecord[];
  llm_connections: LlmConnectionRecord[];
}

function resolveDataFile(filename: string): string {
  const dir = resolve(process.cwd(), ".rea-oea-data");
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return resolve(dir, filename);
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function defaultSettings(projectId: string): ProjectSettingsRecord {
  const now = new Date().toISOString();
  const demoSecret = ["rea", "local", "dev", "key"].join("-");
  return {
    project_id: projectId,
    name: projectId === "proj_seed_default" ? "Default Agent Project" : projectId,
    retention_days: 30,
    high_throughput: false,
    otlp_endpoint_path: "/api/public/otel/v1/traces",
    api_keys: [
      {
        id: "key_default_local",
        project_id: projectId,
        name: "Default Local Dev Key",
        public_key: "pk-rea-local-dev",
        secret_preview: "rea-****-key",
        secret_hash: sha256(demoSecret),
        created_at: now,
        last_used_at: null,
        revoked: false,
      },
    ],
    llm_connections: [
      {
        id: "conn_openai",
        provider: "openai",
        label: "OpenAI",
        base_url: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
        default_model: "gpt-4o-mini",
        has_api_key: Boolean(process.env.OPENAI_API_KEY),
        api_key_preview: process.env.OPENAI_API_KEY ? "env:OPENAI_API_KEY" : null,
        updated_at: now,
      },
      {
        id: "conn_anthropic",
        provider: "anthropic",
        label: "Anthropic",
        base_url: "https://api.anthropic.com/v1",
        default_model: "claude-3-5-sonnet",
        has_api_key: Boolean(process.env.ANTHROPIC_API_KEY),
        api_key_preview: process.env.ANTHROPIC_API_KEY ? "env:ANTHROPIC_API_KEY" : null,
        updated_at: now,
      },
      {
        id: "conn_ollama",
        provider: "ollama",
        label: "Ollama (Local)",
        base_url: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
        default_model: "llama3.3",
        has_api_key: true,
        api_key_preview: "local-no-key",
        updated_at: now,
      },
    ],
  };
}

function readAllSettings(): Record<string, ProjectSettingsRecord> {
  const filePath = resolveDataFile("settings.json");
  if (!existsSync(filePath)) return {};
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as Record<string, ProjectSettingsRecord>;
  } catch {
    return {};
  }
}

function writeAllSettings(all: Record<string, ProjectSettingsRecord>): void {
  const filePath = resolveDataFile("settings.json");
  const parent = dirname(filePath);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  writeFileSync(filePath, JSON.stringify(all, null, 2), "utf8");
}

export function getProjectSettings(projectId: string): ProjectSettingsRecord {
  const all = readAllSettings();
  if (!all[projectId]) {
    all[projectId] = defaultSettings(projectId);
    writeAllSettings(all);
  }
  return all[projectId]!;
}

export function updateProjectSettings(
  projectId: string,
  patch: {
    name?: string;
    retention_days?: number;
    high_throughput?: boolean;
    llm_connection?: {
      provider: "openai" | "anthropic" | "ollama";
      base_url?: string;
      default_model?: string;
      api_key?: string;
    };
  },
): ProjectSettingsRecord {
  const all = readAllSettings();
  const current = all[projectId] ?? defaultSettings(projectId);

  if (typeof patch.name === "string" && patch.name.trim()) {
    current.name = patch.name.trim();
  }
  if (typeof patch.retention_days === "number" && patch.retention_days >= 1) {
    current.retention_days = Math.min(365, Math.round(patch.retention_days));
  }
  if (typeof patch.high_throughput === "boolean") {
    current.high_throughput = patch.high_throughput;
  }
  if (patch.llm_connection) {
    const conn = current.llm_connections.find(
      (c) => c.provider === patch.llm_connection?.provider,
    );
    if (conn) {
      if (patch.llm_connection.base_url) conn.base_url = patch.llm_connection.base_url.trim();
      if (patch.llm_connection.default_model) {
        conn.default_model = patch.llm_connection.default_model.trim();
      }
      if (patch.llm_connection.api_key) {
        const raw = patch.llm_connection.api_key.trim();
        conn.has_api_key = raw.length > 0;
        conn.api_key_preview =
          raw.length > 8 ? `${raw.slice(0, 4)}****${raw.slice(-4)}` : "configured";
      }
      conn.updated_at = new Date().toISOString();
    }
  }

  all[projectId] = current;
  writeAllSettings(all);
  return current;
}

export function createProjectApiKey(
  projectId: string,
  name: string,
): { record: ApiKeyRecord; secretKeyOnce: string } {
  const all = readAllSettings();
  const current = all[projectId] ?? defaultSettings(projectId);

  const pubSuffix = randomBytes(8).toString("hex");
  const secSuffix = randomBytes(16).toString("hex");
  const publicKey = `pk-rea-${pubSuffix}`;
  const secretKeyOnce = `sk-rea-${secSuffix}`;

  const record: ApiKeyRecord = {
    id: `key_${Date.now()}_${randomBytes(3).toString("hex")}`,
    project_id: projectId,
    name: name.trim() || "Agent Ingestion Key",
    public_key: publicKey,
    secret_preview: `sk-rea-****${secSuffix.slice(-4)}`,
    secret_hash: sha256(secretKeyOnce),
    created_at: new Date().toISOString(),
    last_used_at: null,
    revoked: false,
  };

  current.api_keys.unshift(record);
  all[projectId] = current;
  writeAllSettings(all);
  return { record, secretKeyOnce };
}

export function revokeProjectApiKey(projectId: string, keyId: string): boolean {
  const all = readAllSettings();
  const current = all[projectId] ?? defaultSettings(projectId);
  const target = current.api_keys.find((k) => k.id === keyId);
  if (!target) return false;
  target.revoked = true;
  all[projectId] = current;
  writeAllSettings(all);
  return true;
}

export type PublicApiKeyRecord = Omit<ApiKeyRecord, "secret_hash">;

/** Strips credential material (secret_hash) before a key record leaves the server. */
export function sanitizeApiKeyRecord(record: ApiKeyRecord): PublicApiKeyRecord {
  return {
    id: record.id,
    project_id: record.project_id,
    name: record.name,
    public_key: record.public_key,
    secret_preview: record.secret_preview,
    created_at: record.created_at,
    last_used_at: record.last_used_at,
    revoked: record.revoked,
  };
}

export function sanitizeProjectSettings(
  settings: ProjectSettingsRecord,
): Omit<ProjectSettingsRecord, "api_keys"> & { api_keys: PublicApiKeyRecord[] } {
  return { ...settings, api_keys: settings.api_keys.map(sanitizeApiKeyRecord) };
}

/**
 * Looks up a non-revoked file-store API key by the SHA-256 hex of its secret.
 * Comparison is constant-time. Returns null when no stored project matches.
 */
export function findApiKeyRecordBySecretHash(secretHash: string): ApiKeyRecord | null {
  const target = Buffer.from(secretHash, "utf8");
  const all = readAllSettings();
  for (const settings of Object.values(all)) {
    for (const key of settings.api_keys) {
      if (key.revoked) continue;
      const candidate = Buffer.from(key.secret_hash, "utf8");
      if (candidate.length === target.length && timingSafeEqual(candidate, target)) {
        return key;
      }
    }
  }
  return null;
}

/**
 * @deprecated Resolves a project from the public key alone, without verifying
 * the secret. Retained for display helpers only; security decisions must use
 * {@link findApiKeyRecordBySecretHash} (via verifyPublicApiAuth).
 */
export function resolveProjectFromAuthHeader(authHeader: string | null): string {
  if (!authHeader) return "proj_seed_default";
  let publicKey = "";
  if (authHeader.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
      publicKey = decoded.split(":")[0] ?? "";
    } catch {
      return "proj_seed_default";
    }
  } else if (authHeader.startsWith("Bearer ")) {
    publicKey = authHeader.slice(7).trim();
  }
  if (!publicKey) return "proj_seed_default";

  const all = readAllSettings();
  for (const [pid, settings] of Object.entries(all)) {
    const match = settings.api_keys.find((k) => !k.revoked && k.public_key === publicKey);
    if (match) {
      match.last_used_at = new Date().toISOString();
      writeAllSettings(all);
      return pid;
    }
  }
  return "proj_seed_default";
}
