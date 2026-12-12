export type OrgRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

export type ApiKeyScope = "ingest" | "read" | "eval" | "admin";

export type Permission =
  | "telemetry:read"
  | "telemetry:ingest"
  | "prompts:read"
  | "prompts:write"
  | "prompts:promote_prod"
  | "evals:read"
  | "evals:write"
  | "annotations:write"
  | "playground:run"
  | "settings:read"
  | "settings:write"
  | "api_keys:manage"
  | "members:read"
  | "members:manage";

export const ALL_ROLES: OrgRole[] = ["OWNER", "ADMIN", "MEMBER", "VIEWER"];

export const ROLE_RANK: Record<OrgRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  MEMBER: 2,
  VIEWER: 1,
};

export const ROLE_PERMISSIONS: Record<OrgRole, readonly Permission[]> = {
  OWNER: [
    "telemetry:read",
    "telemetry:ingest",
    "prompts:read",
    "prompts:write",
    "prompts:promote_prod",
    "evals:read",
    "evals:write",
    "annotations:write",
    "playground:run",
    "settings:read",
    "settings:write",
    "api_keys:manage",
    "members:read",
    "members:manage",
  ],
  ADMIN: [
    "telemetry:read",
    "telemetry:ingest",
    "prompts:read",
    "prompts:write",
    "prompts:promote_prod",
    "evals:read",
    "evals:write",
    "annotations:write",
    "playground:run",
    "settings:read",
    "settings:write",
    "api_keys:manage",
    "members:read",
    "members:manage",
  ],
  MEMBER: [
    "telemetry:read",
    "telemetry:ingest",
    "prompts:read",
    "prompts:write",
    "evals:read",
    "evals:write",
    "annotations:write",
    "playground:run",
    "settings:read",
    "members:read",
  ],
  VIEWER: [
    "telemetry:read",
    "prompts:read",
    "evals:read",
    "settings:read",
    "members:read",
  ],
};

export const SCOPE_PERMISSIONS: Record<ApiKeyScope, readonly Permission[]> = {
  ingest: ["telemetry:ingest"],
  read: ["telemetry:read", "prompts:read", "evals:read", "settings:read"],
  eval: ["evals:read", "evals:write", "annotations:write", "telemetry:read"],
  admin: ROLE_PERMISSIONS.ADMIN,
};

export function roleHasPermission(role: OrgRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function scopesHavePermission(
  scopes: readonly string[],
  permission: Permission,
): boolean {
  for (const scope of scopes) {
    const perms = SCOPE_PERMISSIONS[scope as ApiKeyScope];
    if (perms && perms.includes(permission)) return true;
  }
  return false;
}

export function canAssignRole(actorRole: OrgRole, targetRole: OrgRole): boolean {
  if (actorRole === "OWNER") return true;
  if (actorRole === "ADMIN") return targetRole !== "OWNER";
  return false;
}

export function parseOrgRole(input: string | undefined): OrgRole | null {
  if (!input) return null;
  const upper = input.toUpperCase();
  if (upper === "OWNER" || upper === "ADMIN" || upper === "MEMBER" || upper === "VIEWER") {
    return upper;
  }
  return null;
}
