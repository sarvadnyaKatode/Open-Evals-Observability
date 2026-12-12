import { listEvaluatorsAndRulesAsync, listScoresAsync } from "@/lib/evals-repo";

export const dynamic = "force-dynamic";

export default async function EvalsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const [{ evaluators, evalRules }, scores] = await Promise.all([
    listEvaluatorsAndRulesAsync(projectId),
    listScoresAsync(projectId),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Online Evaluators &amp; Sampling Rules</h1>
        <p className="text-xs text-slate-400">
          Automated LLM-as-a-Judge and deterministic production evaluators triggered by BullMQ sampling rules.
        </p>
      </div>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {evaluators.map((ev) => (
          <div
            key={ev.id}
            className="rounded-lg border border-slate-800 bg-slate-900/60 p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">{ev.name}</h2>
              <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                {ev.kind}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{ev.description}</p>
            <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-slate-500">
              <span>score: {ev.score_name}</span>
              <span>{ev.score_data_type}</span>
            </div>
          </div>
        ))}
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <div className="border-b border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Active Production Sampling Rules ({evalRules.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Rule</th>
              <th className="px-4 py-2.5">Target</th>
              <th className="px-4 py-2.5">Sampling Rate</th>
              <th className="px-4 py-2.5">Rate Limit</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {evalRules.map((rule) => (
              <tr key={rule.id}>
                <td className="px-4 py-2.5 font-medium text-white">{rule.name}</td>
                <td className="px-4 py-2.5 font-mono text-slate-300">{rule.target_object}</td>
                <td className="px-4 py-2.5 font-mono text-indigo-300">
                  {(Number(rule.sampling_rate) * 100).toFixed(0)}%
                </td>
                <td className="px-4 py-2.5 font-mono text-slate-400">{rule.rate_limit_rpm} RPM</td>
                <td className="px-4 py-2.5">
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] text-emerald-300">
                    {rule.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <div className="border-b border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Recent Evaluation Scores ({scores.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Score</th>
              <th className="px-4 py-2.5">Source</th>
              <th className="px-4 py-2.5">Trace ID</th>
              <th className="px-4 py-2.5 text-right">Value</th>
              <th className="px-4 py-2.5">Comment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {scores.slice(0, 15).map((sc) => (
              <tr key={sc.id}>
                <td className="px-4 py-2.5 font-medium text-white">{sc.name}</td>
                <td className="px-4 py-2.5 font-mono text-slate-400">{sc.source}</td>
                <td className="px-4 py-2.5 font-mono text-indigo-300">{sc.trace_id.slice(0, 14)}…</td>
                <td className="px-4 py-2.5 text-right font-mono text-emerald-300">
                  {sc.string_value ?? sc.value}
                </td>
                <td className="px-4 py-2.5 text-slate-400">{sc.comment ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
