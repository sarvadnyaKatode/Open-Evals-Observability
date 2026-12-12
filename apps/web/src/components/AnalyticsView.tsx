import type { AnalyticsSummary } from "@/lib/types";

export function AnalyticsView({ summary }: { summary: AnalyticsSummary }) {
  const maxSpanLatency = Math.max(1, ...summary.bySpanType.map((s) => s.avg_latency_ms));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Total Traces</div>
          <div className="mt-1 text-2xl font-bold text-white">{summary.totalTraces}</div>
          <div className="mt-1 text-xs text-slate-500">{summary.totalSpans} spans ingested</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Avg / P95 Latency</div>
          <div className="mt-1 font-mono text-2xl font-bold text-sky-300">
            {summary.avgLatencyMs}ms
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">P95: {summary.p95LatencyMs}ms</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Total Tokens &amp; Cost</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-300">
            ${summary.totalCostUsd.toFixed(6)}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            {summary.totalTokens.toLocaleString()} tokens
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Error Rate</div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              summary.errorCount > 0 ? "text-rose-400" : "text-emerald-400"
            }`}
          >
            {summary.errorRatePct}%
          </div>
          <div className="mt-1 text-xs text-slate-500">{summary.errorCount} failed traces</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold text-white">Average Latency by Span Type</h2>
          <div className="mt-4 space-y-3">
            {summary.bySpanType.map((row) => {
              const pct = Math.max(3, Math.round((row.avg_latency_ms / maxSpanLatency) * 100));
              return (
                <div key={row.span_type} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-200">
                      {row.span_type}{" "}
                      <span className="text-slate-500">({row.span_count} spans)</span>
                    </span>
                    <span className="font-mono text-slate-300">{row.avg_latency_ms} ms</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded bg-slate-950">
                    <div
                      className={`h-full rounded ${
                        row.error_count > 0 ? "bg-rose-500" : "bg-indigo-500"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold text-white">Usage &amp; Cost by Model</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2">Model</th>
                  <th className="py-2 text-right">Calls</th>
                  <th className="py-2 text-right">Tokens</th>
                  <th className="py-2 text-right">Avg Latency</th>
                  <th className="py-2 text-right">Cost (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {summary.byModel.map((m) => (
                  <tr key={m.model_name}>
                    <td className="py-2.5 font-mono text-indigo-300">{m.model_name}</td>
                    <td className="py-2.5 text-right text-slate-200">{m.span_count}</td>
                    <td className="py-2.5 text-right font-mono text-slate-200">
                      {m.total_tokens.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-300">
                      {m.avg_latency_ms} ms
                    </td>
                    <td className="py-2.5 text-right font-mono text-amber-300">
                      ${m.total_cost_usd.toFixed(6)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Evaluation &amp; Feedback Scores
          </h3>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            {summary.scoreSummary.map((sc) => (
              <div
                key={sc.name}
                className="rounded-md border border-slate-800 bg-slate-950 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-200">{sc.name}</span>
                  <span className="font-mono text-indigo-300">{sc.avg_value}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {sc.count} samples · {sc.source}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
