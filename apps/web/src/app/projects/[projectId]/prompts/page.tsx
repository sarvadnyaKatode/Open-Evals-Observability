import { PromptsClient } from "@/components/PromptsClient";
import { listPromptsAsync } from "@/lib/prompts-repo";

export const dynamic = "force-dynamic";

export default async function PromptsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const prompts = await listPromptsAsync(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Prompt Registry</h1>
        <p className="text-xs text-slate-400">
          Immutable prompt versions, environment labels (production / staging), and ETag-cached SDK delivery.
        </p>
      </div>
      <PromptsClient projectId={projectId} initialPrompts={prompts} />
    </div>
  );
}
