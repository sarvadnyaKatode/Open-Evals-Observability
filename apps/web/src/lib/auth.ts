import {
  findApiKeyBySecretHash,
  parseAuthorizationHeader,
  SEED_PROJECT_ID,
  SEED_SECRET_KEY,
  sha256Hex,
  verifySecretKeyHash,
} from "@rea-oea/shared";
import { getWebPgPool } from "./db-clients";
import { findApiKeyRecordBySecretHash } from "./settings-repo";

export type ApiAuthResult =
  | { ok: true; projectId: string }
  | { ok: false; status: 401 | 403; error: string };

/**
 * The well-known seed secret and the file-store demo key are accepted only
 * outside production, or when REA_ALLOW_SEED_KEY=true is set explicitly.
 * This prevents a published credential from acting as a permanent backdoor
 * after real keys are issued/rotated.
 */
function wellKnownKeysAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.REA_ALLOW_SEED_KEY === "true";
}

function projectMismatch(
  expectedProjectId: string | undefined,
  actualProjectId: string,
): ApiAuthResult | null {
  if (expectedProjectId && actualProjectId !== expectedProjectId) {
    return { ok: false, status: 403, error: "API key does not belong to requested project" };
  }
  return null;
}

/**
 * Verifies Bearer/Basic `pk-rea-*` / `sk-rea-*` headers on `/api/public/*` routes.
 * Enforced whenever an `Authorization` header is supplied or `REA_ENFORCE_API_KEY=true`.
 * Credential sources, in order: PostgreSQL `api_keys`, the file-store settings
 * (keys minted from the Settings UI), then — outside production only — the
 * well-known seed key.
 */
export async function verifyPublicApiAuth(
  request: Request,
  expectedProjectId?: string,
): Promise<ApiAuthResult> {
  const authHeader = request.headers.get("authorization");
  const enforce = process.env.REA_ENFORCE_API_KEY === "true";

  if (!authHeader) {
    if (enforce) {
      return { ok: false, status: 401, error: "Missing Authorization header" };
    }
    return { ok: true, projectId: expectedProjectId ?? SEED_PROJECT_ID };
  }

  const parsed = parseAuthorizationHeader(authHeader);
  if (!parsed) {
    return { ok: false, status: 401, error: "Invalid Authorization header format" };
  }

  const secretHash = sha256Hex(parsed.secretKey);
  const pool = getWebPgPool();
  if (pool) {
    try {
      const apiKey = await findApiKeyBySecretHash(pool, secretHash);
      if (apiKey) {
        return projectMismatch(expectedProjectId, apiKey.project_id) ?? {
          ok: true,
          projectId: apiKey.project_id,
        };
      }
      // Not a Postgres key — fall through to file-store / seed checks below
      // instead of rejecting file-store keys outright when Postgres is up.
    } catch {
      // Fall through when PostgreSQL is offline
    }
  }

  const fileStoreKey = findApiKeyRecordBySecretHash(secretHash);
  if (fileStoreKey) {
    // The auto-provisioned demo key ("key_default_local") is a well-known
    // credential; reject it in production like the seed key.
    const isDemoKey = fileStoreKey.id === "key_default_local";
    if (!isDemoKey || wellKnownKeysAllowed()) {
      return projectMismatch(expectedProjectId, fileStoreKey.project_id) ?? {
        ok: true,
        projectId: fileStoreKey.project_id,
      };
    }
  }

  if (wellKnownKeysAllowed() && verifySecretKeyHash(parsed.secretKey, sha256Hex(SEED_SECRET_KEY))) {
    return projectMismatch(expectedProjectId, SEED_PROJECT_ID) ?? {
      ok: true,
      projectId: SEED_PROJECT_ID,
    };
  }

  return { ok: false, status: 401, error: "Invalid API key" };
}
