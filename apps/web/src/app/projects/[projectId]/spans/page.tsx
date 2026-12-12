import Link from "next/link";
import { listSpans } from "@/lib/telemetry-repo";
import type { SpanType } from "@/lib/types";

export const dynamic = "force-dynamic";

const SPAN_TYPES: Array<SpanType | "ALL"> = [
  "ALL",
  "AGENT",
  "CHAIN",
  "RETRIEVER",
  "TOOL",
  "LLM",
  "GUARDRAIL",
];

export default async function SpansPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const { projectId } = await params;
  const { type } = await searchParams;
  const activeType = (
    SPAN_TYPES.includes(type as SpanType | "ALL") ? type : "ALL"
  ) as SpanType | "ALL";

  const { spans, dataSource } = await listSpans(projectId, activeType);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Spans Explorer</h1>
          <p className="text-xs text-slate-400">
            Flat view across all OpenInference &amp; GenAI spans ({spans.length} matched · source:{" "}
            {dataSource})
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SPAN_TYPES.map((st) => (
            <Link
              key={st}
              href={
                st === "ALL"
                  ? `/projects/${projectId}/spans`
                  : `/projects/${projectId}/spans?type=${st}`
              }
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                activeType === st
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {st}
            </Link>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-slate-400">
            <tr>
              <th className="px-4 py-3">Span</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3 text-right">Tokens</th>
              <th className="px-4 py-3 text-right">Latency</th>
              <th className="px-4 py-3 text-right">Cost</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {spans.map((span) => (
              <tr key={span.id} className="hover:bg-slate-800/40">
                <td className="px-4 py-2.5">
                  <Link
                    href={`/projects/${projectId}/traces/${span.trace_id}`}
                    className="font-medium text-indigo-300 hover:underline"
                  >
                    {span.name}
                  </Link>
                  <div className="font-mono text-[11px] text-slate-500">{span.id}</div>
                </td>
                <td className="px-4 py-2.5">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                    {span.span_type}
                  </span>
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      span.status === "ERROR"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {span.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-mono text-slate-300">{span.model_name ?? "—"}</td>
                <td className="px-4 py-2.5 text-right font-mono text-slate-200">
                  {span.total_tokens > 0 ? span.total_tokens.toLocaleString() : "—"}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                  {span.latency_ms}ms
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-amber-300">
                  {Number(span.total_cost_usd) > 0
                    ? `$${Number(span.total_cost_usd).toFixed(6)}`
                    : "—"}
                </td>
                <td className="px-4 py-2.5 text-right">
                  {span.span_type === "LLM" ? (
                    <Link
                      href={`/projects/${projectId}/playground/spans/${span.id}`}
                      className="text-indigo-300 hover:underline"
                    >
                      Playground →
                    </Link>
                  ) : (
                    <Link
                      href={`/projects/${projectId}/traces/${span.trace_id}`}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      Trace →
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
