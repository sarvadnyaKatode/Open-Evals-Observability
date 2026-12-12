import { cookies } from "next/headers";
import { SettingsClient } from "@/components/SettingsClient";
import { TeamRbacSection } from "@/components/TeamRbacSection";
import {
  getDefaultDevOwner,
  listMembers,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/rbac-repo";
import { getProjectSettings } from "@/lib/settings-repo";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const settings = getProjectSettings(projectId);
  const members = listMembers();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const currentUser = (token ? verifySessionToken(token) : null) ?? getDefaultDevOwner();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Project Settings &amp; RBAC</h1>
        <p className="text-xs text-slate-400">
          Manage team roles, API keys, LLM provider connections, retention policies, and queue routing for{" "}
          <code className="text-indigo-300">{projectId}</code>.
        </p>
      </div>
      <TeamRbacSection initialMembers={members} currentUserRole={currentUser.role} />
      <SettingsClient projectId={projectId} initialSettings={settings} />
    </div>
  );
}
