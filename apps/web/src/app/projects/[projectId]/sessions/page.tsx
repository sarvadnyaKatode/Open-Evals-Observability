import Link from "next/link";
import { listSessions } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

export default async function SessionsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { sessions, dataSource } = await listSessions(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Sessions</h1>
        <p className="text-xs text-slate-400">
          Multi-turn agent conversations stitched by <code className="text-slate-300">session_id</code>{" "}
          ({sessions.length} sessions · source: {dataSource})
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-slate-400">
            <tr>
              <th className="px-4 py-3">Session ID</th>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3 text-right">Turns</th>
              <th className="px-4 py-3 text-right">Errors</th>
              <th className="px-4 py-3 text-right">Total Tokens</th>
              <th className="px-4 py-3 text-right">Total Latency</th>
              <th className="px-4 py-3 text-right">Total Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {sessions.map((session) => (
              <tr key={session.session_id} className="hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <Link
                    href={`/projects/${projectId}/sessions/${session.session_id}`}
                    className="font-mono font-medium text-indigo-300 hover:underline"
                  >
                    {session.session_id}
                  </Link>
                  <div className="text-[11px] text-slate-500">
                    Last turn: {new Date(session.last_timestamp).toLocaleString()}
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">{session.user_id ?? "—"}</td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">
                  {session.trace_count}
                </td>
                <td className="px-4 py-3 text-right">
                  {session.error_count > 0 ? (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-rose-300">
                      {session.error_count}
                    </span>
                  ) : (
                    <span className="text-emerald-400">0</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">
                  {session.total_tokens.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-300">
                  {session.total_latency_ms}ms
                </td>
                <td className="px-4 py-3 text-right font-mono text-amber-300">
                  ${session.total_cost_usd.toFixed(6)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
