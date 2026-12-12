import { describe, expect, it } from "vitest";
import { roleHasPermission, scopesHavePermission } from "./rbac";
import {
  authenticateWithPassword,
  authorizeRequest,
  inviteMember,
  listMembers,
  removeMember,
  SESSION_COOKIE_NAME,
  signSessionToken,
  updateMemberRole,
  verifySessionToken,
} from "./rbac-repo";

describe("Full RBAC: roles, signed cookies, permissions, and API scopes", () => {
  it("enforces role permissions and API key scopes accurately", () => {
    expect(roleHasPermission("OWNER", "members:manage")).toBe(true);
    expect(roleHasPermission("ADMIN", "api_keys:manage")).toBe(true);
    expect(roleHasPermission("MEMBER", "prompts:write")).toBe(true);
    expect(roleHasPermission("MEMBER", "prompts:promote_prod")).toBe(false);
    expect(roleHasPermission("MEMBER", "api_keys:manage")).toBe(false);
    expect(roleHasPermission("VIEWER", "telemetry:read")).toBe(true);
    expect(roleHasPermission("VIEWER", "prompts:write")).toBe(false);
    expect(roleHasPermission("VIEWER", "evals:write")).toBe(false);

    expect(scopesHavePermission(["ingest"], "telemetry:ingest")).toBe(true);
    expect(scopesHavePermission(["ingest"], "telemetry:read")).toBe(false);
    expect(scopesHavePermission(["ingest"], "api_keys:manage")).toBe(false);
    expect(scopesHavePermission(["eval"], "evals:write")).toBe(true);
  });

  it("authenticates users, signs/verifies session cookies, and rejects tampered tokens", () => {
    const viewer = authenticateWithPassword("viewer@rea-oea.local", "rea-oea-demo");
    expect(viewer?.role).toBe("VIEWER");

    const badPass = authenticateWithPassword("viewer@rea-oea.local", "wrong-pass");
    expect(badPass).toBeNull();

    const token = signSessionToken(viewer!.id);
    const verified = verifySessionToken(token);
    expect(verified?.email).toBe("viewer@rea-oea.local");
    expect(verified?.role).toBe("VIEWER");

    expect(verifySessionToken(`${token}tampered`)).toBeNull();
  });

  it("enforces 403 on unauthorized mutations per role in authorizeRequest()", async () => {
    const members = listMembers();
    const viewer = members.find((m) => m.role === "VIEWER")!;
    const member = members.find((m) => m.role === "MEMBER")!;
    const admin = members.find((m) => m.role === "ADMIN")!;

    const makeReq = (userId: string) =>
      new Request("http://localhost:3000/api/public/settings/api-keys", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${signSessionToken(userId)}` },
      });

    // VIEWER: allowed telemetry:read, blocked on prompts:write & api_keys:manage
    const vRead = await authorizeRequest(makeReq(viewer.id), { permission: "telemetry:read" });
    expect(vRead.ok).toBe(true);
    const vWrite = await authorizeRequest(makeReq(viewer.id), { permission: "api_keys:manage" });
    expect(vWrite.ok).toBe(false);
    if (!vWrite.ok) expect(vWrite.status).toBe(403);

    // MEMBER: allowed prompts:write, blocked on prompts:promote_prod & api_keys:manage
    const mPrompt = await authorizeRequest(makeReq(member.id), { permission: "prompts:write" });
    expect(mPrompt.ok).toBe(true);
    const mProd = await authorizeRequest(makeReq(member.id), {
      permission: "prompts:promote_prod",
    });
    expect(mProd.ok).toBe(false);
    if (!mProd.ok) expect(mProd.status).toBe(403);

    // ADMIN: allowed api_keys:manage & members:manage
    const aKeys = await authorizeRequest(makeReq(admin.id), { permission: "api_keys:manage" });
    expect(aKeys.ok).toBe(true);
  });

  it("supports inviting, updating roles, and preventing last-OWNER removal", () => {
    const email = `qa_${Date.now()}@rea-oea.local`;
    const invited = inviteMember({ email, name: "QA Engineer", role: "VIEWER" });
    expect(invited.ok).toBe(true);
    if (!invited.ok) return;

    const promoted = updateMemberRole("ADMIN", invited.member.id, "MEMBER");
    expect(promoted.ok).toBe(true);
    if (promoted.ok) expect(promoted.member.role).toBe("MEMBER");

    // ADMIN cannot promote someone to OWNER
    const blockedOwner = updateMemberRole("ADMIN", invited.member.id, "OWNER");
    expect(blockedOwner.ok).toBe(false);

    const removed = removeMember("ADMIN", invited.member.id);
    expect(removed.ok).toBe(true);

    // Cannot remove the sole OWNER
    const soleOwner = listMembers().find((m) => m.role === "OWNER")!;
    const removeOwner = removeMember("OWNER", soleOwner.id);
    expect(removeOwner.ok).toBe(false);
  });
});
