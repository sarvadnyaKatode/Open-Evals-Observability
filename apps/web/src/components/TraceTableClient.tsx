"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ScoreRecord, SpanStatus, TraceRecord } from "@/lib/types";

export function TraceTableClient({
  projectId,
  traces,
  scoresByTrace,
}: {
  projectId: string;
  traces: TraceRecord[];
  scoresByTrace: Record<string, ScoreRecord[]>;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<SpanStatus | "ALL">("ALL");
  const [tagFilter, setTagFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"timestamp" | "latency" | "tokens" | "cost">("timestamp");

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of traces) {
      for (const tag of t.tags) set.add(tag);
    }
    return [...set].sort();
  }, [traces]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return traces
      .filter((t) => {
        if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
        if (tagFilter !== "ALL" && !t.tags.includes(tagFilter)) return false;
        if (q) {
          const hay = `${t.id} ${t.name} ${t.user_id ?? ""} ${t.session_id ?? ""} ${t.input ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "latency") return b.latency_ms - a.latency_ms;
        if (sortBy === "tokens") return b.total_tokens - a.total_tokens;
        if (sortBy === "cost") return Number(b.total_cost_usd) - Number(a.total_cost_usd);
        return Date.parse(b.timestamp) - Date.parse(a.timestamp);
      });
  }, [traces, search, statusFilter, tagFilter, sortBy]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search trace name, ID, user, session, or input..."
          className="min-w-[260px] flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as SpanStatus | "ALL")}
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200"
        >
          <option value="ALL">Status: All</option>
          <option value="OK">Status: OK</option>
          <option value="ERROR">Status: ERROR</option>
        </select>

        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200"
        >
          <option value="ALL">Tag: All</option>
          {allTags.map((tag) => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200"
        >
          <option value="timestamp">Sort: Newest</option>
          <option value="latency">Sort: Latency</option>
          <option value="tokens">Sort: Tokens</option>
          <option value="cost">Sort: Cost (USD)</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/40">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 bg-slate-900/90 text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Trace</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Session / User</th>
              <th className="px-4 py-3 text-right">Latency</th>
              <th className="px-4 py-3 text-right">Tokens</th>
              <th className="px-4 py-3 text-right">Cost</th>
              <th className="px-4 py-3">Scores</th>
              <th className="px-4 py-3">Tags</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.map((trace) => {
              const traceScores = scoresByTrace[trace.id] ?? [];
              return (
                <tr
                  key={trace.id}
                  className="transition-colors hover:bg-slate-800/40"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/projects/${projectId}/traces/${trace.id}`}
                      className="font-medium text-indigo-300 hover:text-indigo-200 hover:underline"
                    >
                      {trace.name}
                    </Link>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {trace.id.slice(0, 12)}… · {new Date(trace.timestamp).toLocaleTimeString()}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                        trace.status === "ERROR"
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {trace.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">
                    {trace.session_id ? (
                      <Link
                        href={`/projects/${projectId}/sessions/${trace.session_id}`}
                        className="font-mono text-sky-300 hover:underline"
                      >
                        {trace.session_id}
                      </Link>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                    <div className="text-[11px] text-slate-500">{trace.user_id ?? "anonymous"}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-200">
                    {trace.latency_ms.toLocaleString()} ms
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-200">
                    {trace.total_tokens.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-amber-300">
                    ${Number(trace.total_cost_usd).toFixed(6)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {traceScores.map((sc) => (
                        <span
                          key={sc.id}
                          className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
                          title={`${sc.source}: ${sc.comment ?? ""}`}
                        >
                          {sc.name}={sc.string_value ?? sc.value}
                        </span>
                      ))}
                      {traceScores.length === 0 && <span className="text-xs text-slate-500">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {trace.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">
                  No traces match the current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
