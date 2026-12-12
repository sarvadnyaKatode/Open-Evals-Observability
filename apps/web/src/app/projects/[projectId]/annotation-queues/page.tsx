import { AnnotationQueueClient } from "@/components/AnnotationQueueClient";
import { listAnnotationQueue } from "@/lib/evals-repo";

export const dynamic = "force-dynamic";

export default async function AnnotationQueuesPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const items = listAnnotationQueue(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Human Annotation Queues</h1>
        <p className="text-xs text-slate-400">
          Keyboard-driven triage queue prioritizing failed traces and exporting JSONL examples for judge calibration.
        </p>
      </div>
      <AnnotationQueueClient projectId={projectId} initialItems={items} />
    </div>
  );
}
