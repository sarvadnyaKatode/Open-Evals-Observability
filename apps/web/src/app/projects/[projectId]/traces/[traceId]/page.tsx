import Link from "next/link";
import { notFound } from "next/navigation";
import { TraceWaterfallClient } from "@/components/TraceWaterfallClient";
import { getTraceDetail } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

export default async function TraceDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; traceId: string }>;
}) {
  const { projectId, traceId } = await params;
  const detail = await getTraceDetail(projectId, traceId);

  if (!detail) {
    notFound();
  }

  const { trace, spans, tree, scores, dataSource } = detail;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Link href={`/projects/${projectId}/traces`} className="hover:text-indigo-300">
              Traces
            </Link>
            <span>/</span>
            <span className="font-mono text-slate-300">{trace.id}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold text-white">{trace.name}</h1>
            <span
              className={`rounded px-2 py-0.5 text-xs font-semibold ${
                trace.status === "ERROR"
                  ? "bg-rose-500/20 text-rose-300"
                  : "bg-emerald-500/20 text-emerald-300"
              }`}
            >
              {trace.status}
            </span>
            <span className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
              source: {dataSource}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 font-mono text-xs text-slate-400">
            <span>Latency: {trace.latency_ms}ms</span>
            <span>Tokens: {trace.total_tokens.toLocaleString()}</span>
            <span className="text-amber-300">Cost: ${Number(trace.total_cost_usd).toFixed(6)}</span>
            {trace.user_id && <span>User: {trace.user_id}</span>}
            {trace.session_id && (
              <Link
                href={`/projects/${projectId}/sessions/${trace.session_id}`}
                className="text-indigo-300 hover:underline"
              >
                Session: {trace.session_id}
              </Link>
            )}
          </div>
        </div>
      </div>

      <TraceWaterfallClient
        projectId={projectId}
        trace={trace}
        tree={tree}
        spans={spans}
        scores={scores}
      />
    </div>
  );
}
