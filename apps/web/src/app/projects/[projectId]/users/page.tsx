import Link from "next/link";
import { listTraces } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

export default async function UsersPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { traces, dataSource } = await listTraces(projectId);

  const byUser = new Map<
    string,
    { traceCount: number; totalTokens: number; totalCost: number; errorCount: number; lastSeen: string }
  >();
  for (const t of traces) {
    const uid = t.user_id ?? "anonymous";
    const entry = byUser.get(uid) ?? {
      traceCount: 0,
      totalTokens: 0,
      totalCost: 0,
      errorCount: 0,
      lastSeen: t.timestamp,
    };
    entry.traceCount += 1;
    entry.totalTokens += t.total_tokens;
    entry.totalCost += Number(t.total_cost_usd);
    if (t.status === "ERROR") entry.errorCount += 1;
    if (Date.parse(t.timestamp) > Date.parse(entry.lastSeen)) {
      entry.lastSeen = t.timestamp;
    }
    byUser.set(uid, entry);
  }

  const users = [...byUser.entries()];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Users</h1>
        <p className="text-xs text-slate-400">
          Per-user trace volume, token consumption, and spend ({users.length} active users · source:{" "}
          {dataSource})
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-slate-400">
            <tr>
              <th className="px-4 py-3">User ID</th>
              <th className="px-4 py-3 text-right">Traces</th>
              <th className="px-4 py-3 text-right">Errors</th>
              <th className="px-4 py-3 text-right">Tokens</th>
              <th className="px-4 py-3 text-right">Spend (USD)</th>
              <th className="px-4 py-3 text-right">Last Seen</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {users.map(([uid, stats]) => (
              <tr key={uid} className="hover:bg-slate-800/40">
                <td className="px-4 py-3 font-mono text-indigo-300">
                  <Link href={`/projects/${projectId}/traces?search=${encodeURIComponent(uid)}`}>
                    {uid}
                  </Link>
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">{stats.traceCount}</td>
                <td className="px-4 py-3 text-right font-mono text-rose-300">{stats.errorCount}</td>
                <td className="px-4 py-3 text-right font-mono text-slate-200">
                  {stats.totalTokens.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right font-mono text-amber-300">
                  ${stats.totalCost.toFixed(6)}
                </td>
                <td className="px-4 py-3 text-right text-slate-400">
                  {new Date(stats.lastSeen).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
