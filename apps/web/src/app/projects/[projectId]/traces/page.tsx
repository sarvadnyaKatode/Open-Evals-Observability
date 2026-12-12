import { TraceTableClient } from "@/components/TraceTableClient";
import { listTraces } from "@/lib/telemetry-repo";

export default async function TracesPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { traces, scoresByTrace, dataSource } = await listTraces(projectId);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-white">Traces</h1>
          <p className="text-xs text-slate-400">
            End-to-end agent executions ingested via OTLP and SDKs
          </p>
        </div>
        <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-300">
          Source: {dataSource}
        </span>
      </header>

      <TraceTableClient
        projectId={projectId}
        traces={traces}
        scoresByTrace={scoresByTrace}
      />
    </div>
  );
}
