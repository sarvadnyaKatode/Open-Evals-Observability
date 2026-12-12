import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  canAssignRole,
  ROLE_PERMISSIONS,
  roleHasPermission,
  scopesHavePermission,
  type OrgRole,
  type Permission,
} from "./rbac";
import { verifyPublicApiAuth } from "./auth";

export const SESSION_COOKIE_NAME = "rea_oea_session";

export interface MemberRecord {
  id: string;
  email: string;
  name: string;
  role: OrgRole;
  password_hash: string;
  created_at: string;
}

export interface SafeMemberRecord {
  id: string;
  email: string;
  name: string;
  role: OrgRole;
  created_at: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: OrgRole;
  permissions: readonly Permission[];
  authMode: "cookie" | "dev-default";
}

export type RbacAuthResult =
  | {
      ok: true;
      projectId: string;
      actorType: "user" | "api_key";
      user?: SessionUser;
      role?: OrgRole;
    }
  | { ok: false; status: 401 | 403; error: string };

function getSigningSecret(): string {
  return process.env.REA_SESSION_SECRET ?? "rea-oea-local-dev-session-signing-key";
}

export function hashPassword(password: string, salt?: string): string {
  const s = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(password, s, 32).toString("hex");
  return `${s}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hex] = storedHash.split(":");
  if (!salt || !hex) return false;
  const candidate = scryptSync(password, salt, 32);
  const expected = Buffer.from(hex, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

function resolveRbacFile(): string {
  const dir = resolve(process.cwd(), ".rea-oea-data");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return resolve(dir, "rbac.json");
}

function defaultMembers(): MemberRecord[] {
  const now = new Date().toISOString();
  const demoPass = hashPassword("rea-oea-demo", "fixeddemoseedsalt");
  return [
    {
      id: "usr_owner_1",
      email: "owner@rea-oea.local",
      name: "Alex Owner",
      role: "OWNER",
      password_hash: demoPass,
      created_at: now,
    },
    {
      id: "usr_admin_1",
      email: "admin@rea-oea.local",
      name: "Sam Admin",
      role: "ADMIN",
      password_hash: demoPass,
      created_at: now,
    },
    {
      id: "usr_member_1",
      email: "member@rea-oea.local",
      name: "Jordan Engineer",
      role: "MEMBER",
      password_hash: demoPass,
      created_at: now,
    },
    {
      id: "usr_viewer_1",
      email: "viewer@rea-oea.local",
      name: "Taylor Viewer",
      role: "VIEWER",
      password_hash: demoPass,
      created_at: now,
    },
  ];
}

function readMembers(): MemberRecord[] {
  const filePath = resolveRbacFile();
  if (!existsSync(filePath)) {
    const seed = defaultMembers();
    writeMembers(seed);
    return seed;
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as MemberRecord[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // fall back to default
  }
  const seed = defaultMembers();
  writeMembers(seed);
  return seed;
}

function writeMembers(members: MemberRecord[]): void {
  const filePath = resolveRbacFile();
  const parent = dirname(filePath);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  writeFileSync(filePath, JSON.stringify(members, null, 2), "utf8");
}

function toSafe(m: MemberRecord): SafeMemberRecord {
  return {
    id: m.id,
    email: m.email,
    name: m.name,
    role: m.role,
    created_at: m.created_at,
  };
}

export function listMembers(): SafeMemberRecord[] {
  return readMembers().map(toSafe);
}

export function findMemberById(userId: string): SafeMemberRecord | null {
  const m = readMembers().find((u) => u.id === userId);
  return m ? toSafe(m) : null;
}

export function findMemberByEmail(email: string): SafeMemberRecord | null {
  const normalized = email.trim().toLowerCase();
  const m = readMembers().find((u) => u.email.toLowerCase() === normalized);
  return m ? toSafe(m) : null;
}

export function authenticateWithPassword(
  email: string,
  password: string,
): SafeMemberRecord | null {
  const normalized = email.trim().toLowerCase();
  const member = readMembers().find((u) => u.email.toLowerCase() === normalized);
  if (!member) return null;
  if (!verifyPassword(password, member.password_hash)) return null;
  return toSafe(member);
}

export function inviteMember(input: {
  email: string;
  name: string;
  role: OrgRole;
  password?: string;
}): { ok: true; member: SafeMemberRecord } | { ok: false; error: string } {
  const normalized = input.email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    return { ok: false, error: "Valid email address is required" };
  }
  const members = readMembers();
  if (members.some((m) => m.email.toLowerCase() === normalized)) {
    return { ok: false, error: "A member with that email already exists" };
  }
  const created: MemberRecord = {
    id: `usr_${Date.now()}_${randomBytes(3).toString("hex")}`,
    email: normalized,
    name: input.name.trim() || normalized.split("@")[0] || "Team Member",
    role: input.role,
    password_hash: hashPassword(input.password?.trim() || "rea-oea-demo"),
    created_at: new Date().toISOString(),
  };
  members.push(created);
  writeMembers(members);
  return { ok: true, member: toSafe(created) };
}

export function updateMemberRole(
  actorRole: OrgRole,
  targetUserId: string,
  newRole: OrgRole,
): { ok: true; member: SafeMemberRecord } | { ok: false; status: 400 | 403 | 404; error: string } {
  if (!canAssignRole(actorRole, newRole)) {
    return { ok: false, status: 403, error: `Role ${actorRole} cannot assign role ${newRole}` };
  }
  const members = readMembers();
  const target = members.find((m) => m.id === targetUserId);
  if (!target) {
    return { ok: false, status: 404, error: "Member not found" };
  }
  if (target.role === "OWNER" && actorRole !== "OWNER") {
    return { ok: false, status: 403, error: "Only an OWNER can change another OWNER's role" };
  }
  if (target.role === "OWNER" && newRole !== "OWNER") {
    const ownerCount = members.filter((m) => m.role === "OWNER").length;
    if (ownerCount <= 1) {
      return { ok: false, status: 400, error: "Cannot demote the last OWNER in the organization" };
    }
  }
  target.role = newRole;
  writeMembers(members);
  return { ok: true, member: toSafe(target) };
}

export function removeMember(
  actorRole: OrgRole,
  targetUserId: string,
): { ok: true } | { ok: false; status: 400 | 403 | 404; error: string } {
  const members = readMembers();
  const target = members.find((m) => m.id === targetUserId);
  if (!target) {
    return { ok: false, status: 404, error: "Member not found" };
  }
  if (target.role === "OWNER" && actorRole !== "OWNER") {
    return { ok: false, status: 403, error: "Only an OWNER can remove an OWNER" };
  }
  if (target.role === "OWNER") {
    const ownerCount = members.filter((m) => m.role === "OWNER").length;
    if (ownerCount <= 1) {
      return { ok: false, status: 400, error: "Cannot remove the last OWNER in the organization" };
    }
  }
  writeMembers(members.filter((m) => m.id !== targetUserId));
  return { ok: true };
}

interface TokenPayload {
  uid: string;
  exp: number;
}

export function signSessionToken(userId: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionUser | null {
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
    if (!parsed.uid || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    const member = findMemberById(parsed.uid);
    if (!member) return null;
    return {
      ...member,
      permissions: ROLE_PERMISSIONS[member.role],
      authMode: "cookie",
    };
  } catch {
    return null;
  }
}

export function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function getSessionUserFromCookieHeader(cookieHeader: string | null): SessionUser | null {
  const token = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  if (!token) return null;
  return verifySessionToken(token);
}

export function getDefaultDevOwner(): SessionUser {
  const owner = readMembers().find((m) => m.role === "OWNER") ?? readMembers()[0]!;
  return {
    id: owner.id,
    email: owner.email,
    name: owner.name,
    role: owner.role,
    permissions: ROLE_PERMISSIONS[owner.role],
    authMode: "dev-default",
  };
}

/**
 * Unified RBAC + API Key Scope authorization guard for all API routes.
 */
export async function authorizeRequest(
  request: Request,
  options: {
    permission: Permission;
    projectId?: string;
    apiKeyScopes?: readonly string[];
  },
): Promise<RbacAuthResult> {
  const authHeader = request.headers.get("authorization");

  // 1. Machine-to-machine API Key flow (Basic / Bearer pk-rea-* / sk-rea-*)
  if (authHeader) {
    const apiAuth = await verifyPublicApiAuth(request, options.projectId);
    if (!apiAuth.ok) return apiAuth;
    const effectiveScopes = options.apiKeyScopes ?? ["ingest", "read", "eval"];
    if (!scopesHavePermission(effectiveScopes, options.permission)) {
      return {
        ok: false,
        status: 403,
        error: `API key scopes [${effectiveScopes.join(", ")}] do not grant ${options.permission}`,
      };
    }
    return { ok: true, projectId: apiAuth.projectId, actorType: "api_key" };
  }

  // 2. Interactive user session cookie flow
  const sessionUser = getSessionUserFromCookieHeader(request.headers.get("cookie"));
  if (sessionUser) {
    if (!roleHasPermission(sessionUser.role, options.permission)) {
      return {
        ok: false,
        status: 403,
        error: `Role ${sessionUser.role} lacks required permission "${options.permission}"`,
      };
    }
    return {
      ok: true,
      projectId: options.projectId ?? "proj_seed_default",
      actorType: "user",
      user: sessionUser,
      role: sessionUser.role,
    };
  }

  // 3. Unauthenticated request: enforce 401 when REA_ENFORCE_AUTH=true or in production
  const enforceAuth =
    process.env.REA_ENFORCE_AUTH === "true" || process.env.REA_ENFORCE_API_KEY === "true";
  if (enforceAuth) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required. Sign in at /login or supply a valid API key.",
    };
  }

  const devOwner = getDefaultDevOwner();
  return {
    ok: true,
    projectId: options.projectId ?? "proj_seed_default",
    actorType: "user",
    user: devOwner,
    role: devOwner.role,
  };
}
