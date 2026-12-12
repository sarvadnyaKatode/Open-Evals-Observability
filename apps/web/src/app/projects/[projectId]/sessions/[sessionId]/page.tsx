import Link from "next/link";
import { notFound } from "next/navigation";
import { getSessionDetail } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

function extractText(raw: string | null): string {
  if (!raw) return "—";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.query === "string") return parsed.query;
    if (typeof parsed.message === "string") return parsed.message;
    if (typeof parsed.answer === "string") return parsed.answer;
    if (typeof parsed.response === "string") return parsed.response;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return raw;
  }
}

export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; sessionId: string }>;
}) {
  const { projectId, sessionId } = await params;
  const detail = await getSessionDetail(projectId, sessionId);

  if (!detail) {
    notFound();
  }

  const { session, scoresByTrace, dataSource } = detail;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Link href={`/projects/${projectId}/sessions`} className="hover:text-indigo-300">
            Sessions
          </Link>
          <span>/</span>
          <span className="font-mono text-slate-300">{session.session_id}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-semibold text-white">{session.session_id}</h1>
          <span className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
            source: {dataSource}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-4 font-mono text-xs text-slate-400">
          <span>User: {session.user_id ?? "anonymous"}</span>
          <span>Turns: {session.trace_count}</span>
          <span>Total Latency: {session.total_latency_ms}ms</span>
          <span>Tokens: {session.total_tokens.toLocaleString()}</span>
          <span className="text-amber-300">Cost: ${session.total_cost_usd.toFixed(6)}</span>
        </div>
      </div>

      <div className="space-y-4">
        {session.traces.map((trace, idx) => {
          const traceScores = scoresByTrace[trace.id] ?? [];
          return (
            <article
              key={trace.id}
              className="rounded-lg border border-slate-800 bg-slate-900/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-300">
                    Turn {idx + 1}
                  </span>
                  <span className="text-sm font-medium text-white">{trace.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      trace.status === "ERROR"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {trace.status}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs text-slate-400">
                  <span>{trace.latency_ms}ms</span>
                  <span>{trace.total_tokens} tok</span>
                  <span className="text-amber-300">${Number(trace.total_cost_usd).toFixed(6)}</span>
                  <Link
                    href={`/projects/${projectId}/traces/${trace.id}`}
                    className="rounded border border-slate-700 px-2 py-1 text-indigo-300 hover:bg-slate-800"
                  >
                    Inspect Waterfall →
                  </Link>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    User Input
                  </div>
                  <p className="whitespace-pre-wrap text-xs text-slate-200">
                    {extractText(trace.input)}
                  </p>
                </div>
                <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    Assistant Output
                  </div>
                  <p className="whitespace-pre-wrap text-xs text-emerald-100">
                    {extractText(trace.output)}
                  </p>
                </div>
              </div>

              {traceScores.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {traceScores.map((sc) => (
                    <span
                      key={sc.id}
                      className="rounded border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                    >
                      {sc.name}: <strong className="text-indigo-300">{sc.string_value ?? sc.value}</strong>{" "}
                      <span className="text-slate-500">({sc.source})</span>
                    </span>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
