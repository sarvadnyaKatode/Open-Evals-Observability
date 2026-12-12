"use client";

import { useState } from "react";
import { ALL_ROLES, ROLE_PERMISSIONS, type OrgRole } from "@/lib/rbac";
import type { SafeMemberRecord } from "@/lib/rbac-repo";

const ROLE_BADGES: Record<OrgRole, string> = {
  OWNER: "bg-violet-500/20 text-violet-300",
  ADMIN: "bg-indigo-500/20 text-indigo-300",
  MEMBER: "bg-sky-500/20 text-sky-300",
  VIEWER: "bg-slate-700/60 text-slate-300",
};

export function TeamRbacSection({
  initialMembers,
  currentUserRole,
}: {
  initialMembers: SafeMemberRecord[];
  currentUserRole: OrgRole;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<OrgRole>("MEMBER");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const canManage = currentUserRole === "OWNER" || currentUserRole === "ADMIN";

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/public/settings/members", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: inviteEmail,
        name: inviteName,
        role: inviteRole,
      }),
    });
    const data = (await res.json()) as { member?: SafeMemberRecord; error?: string };
    if (!res.ok) {
      setMsg({ type: "err", text: data.error ?? `Failed (${res.status})` });
      return;
    }
    if (data.member) {
      setMembers((prev) => [...prev, data.member!]);
      setInviteEmail("");
      setInviteName("");
      setMsg({ type: "ok", text: `Invited ${data.member.email} as ${data.member.role}.` });
    }
  };

  const handleRoleChange = async (userId: string, role: OrgRole) => {
    setMsg(null);
    const res = await fetch("/api/public/settings/members", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, role }),
    });
    const data = (await res.json()) as { member?: SafeMemberRecord; error?: string };
    if (!res.ok) {
      setMsg({ type: "err", text: data.error ?? `Failed (${res.status})` });
      return;
    }
    if (data.member) {
      setMembers((prev) => prev.map((m) => (m.id === userId ? data.member! : m)));
      setMsg({ type: "ok", text: `Updated ${data.member.email} to ${data.member.role}.` });
    }
  };

  const handleRemove = async (userId: string) => {
    setMsg(null);
    const res = await fetch(
      `/api/public/settings/members?userId=${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
    const data = (await res.json()) as { removed?: boolean; error?: string };
    if (!res.ok) {
      setMsg({ type: "err", text: data.error ?? `Failed (${res.status})` });
      return;
    }
    setMembers((prev) => prev.filter((m) => m.id !== userId));
    setMsg({ type: "ok", text: "Member removed from organization." });
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Team Members &amp; RBAC</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Role-based access control across organization settings, API keys, prompt promotion, evaluations, and read-only telemetry.
          </p>
        </div>
        <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${ROLE_BADGES[currentUserRole]}`}>
          Your Role: {currentUserRole}
        </span>
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-4 py-2 text-xs ${
            msg.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      {canManage ? (
        <form
          onSubmit={(e) => void handleInvite(e)}
          className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3.5 md:grid-cols-4"
        >
          <input
            type="email"
            required
            placeholder="teammate@company.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          />
          <input
            type="text"
            placeholder="Full name"
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            className="rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          />
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as OrgRole)}
            className="rounded-md border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
          >
            {ALL_ROLES.filter((r) => currentUserRole === "OWNER" || r !== "OWNER").map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            + Invite Member
          </button>
        </form>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs text-slate-400">
          You have read-only team visibility as <strong className="text-slate-200">{currentUserRole}</strong>. Contact an OWNER or ADMIN to modify roles.
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Member</th>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2.5 font-medium text-white">{m.name}</td>
                <td className="px-4 py-2.5 font-mono text-slate-300">{m.email}</td>
                <td className="px-4 py-2.5">
                  {canManage ? (
                    <select
                      value={m.role}
                      disabled={m.role === "OWNER" && currentUserRole !== "OWNER"}
                      onChange={(e) => void handleRoleChange(m.id, e.target.value as OrgRole)}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100 disabled:opacity-50"
                    >
                      {ALL_ROLES.filter((r) => currentUserRole === "OWNER" || r !== "OWNER").map(
                        (r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ),
                      )}
                    </select>
                  ) : (
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ROLE_BADGES[m.role]}`}>
                      {m.role}
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right">
                  {canManage && !(m.role === "OWNER" && currentUserRole !== "OWNER") && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(m.id)}
                      className="text-rose-400 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Live RBAC Permission Matrix */}
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Role Permissions Matrix
        </h3>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-4">
          {ALL_ROLES.map((role) => (
            <div key={role} className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px]">
              <div className="mb-2 flex items-center justify-between">
                <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ROLE_BADGES[role]}`}>
                  {role}
                </span>
                <span className="font-mono text-slate-500">{ROLE_PERMISSIONS[role].length} perms</span>
              </div>
              <ul className="space-y-1 font-mono text-slate-400">
                {ROLE_PERMISSIONS[role].map((p) => (
                  <li key={p} className="truncate text-slate-300">
                    ✓ {p}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
