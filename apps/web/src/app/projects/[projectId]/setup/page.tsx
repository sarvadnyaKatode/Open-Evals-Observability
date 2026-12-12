import { SetupWizardClient } from "@/components/SetupWizardClient";
import { getProjectSettings } from "@/lib/settings-repo";

export const dynamic = "force-dynamic";

export default async function SetupPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const settings = getProjectSettings(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Connect Your Agent</h1>
        <p className="text-xs text-slate-400">
          Configure any OpenTelemetry agent, Python/TypeScript SDK, or LLM framework to stream traces into REA OEA.
        </p>
      </div>
      <SetupWizardClient projectId={projectId} initialSettings={settings} />
    </div>
  );
}
