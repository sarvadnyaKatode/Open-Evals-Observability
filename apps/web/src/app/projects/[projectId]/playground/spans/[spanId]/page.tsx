import Link from "next/link";
import { notFound } from "next/navigation";
import { PlaygroundClient } from "@/components/PlaygroundClient";
import { extractPlaygroundStateFromSpan } from "@/lib/prompts-repo";
import { listSpans } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

export default async function SpanPlaygroundPage({
  params,
}: {
  params: Promise<{ projectId: string; spanId: string }>;
}) {
  const { projectId, spanId } = await params;
  const { spans } = await listSpans(projectId);
  const span = spans.find((s) => s.id === spanId);

  if (!span) {
    notFound();
  }

  const initialState = extractPlaygroundStateFromSpan(span);

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Link
            href={`/projects/${projectId}/traces/${span.trace_id}`}
            className="hover:text-indigo-300"
          >
            Back to Trace {span.trace_id.slice(0, 12)}…
          </Link>
          <span>/</span>
          <span className="font-mono text-slate-300">Span {span.id}</span>
        </div>
        <h1 className="mt-1 text-xl font-semibold text-white">
          Trace-to-Playground Replay: {span.name}
        </h1>
        <p className="text-xs text-slate-400">
          Pre-loaded from production {span.span_type} span ({span.model_name ?? "default model"}).
        </p>
      </div>
      <PlaygroundClient projectId={projectId} initialState={initialState} />
    </div>
  );
}
