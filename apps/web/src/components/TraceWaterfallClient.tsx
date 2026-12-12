"use client";

import Link from "next/link";
import { useState } from "react";
import type { ScoreRecord, SpanRecord, SpanTreeNode, SpanType, TraceRecord } from "@/lib/types";

const SPAN_TYPE_STYLES: Record<SpanType, { badge: string; bar: string }> = {
  AGENT: { badge: "bg-violet-500/20 text-violet-300", bar: "bg-violet-500" },
  CHAIN: { badge: "bg-sky-500/20 text-sky-300", bar: "bg-sky-500" },
  RETRIEVER: { badge: "bg-teal-500/20 text-teal-300", bar: "bg-teal-500" },
  TOOL: { badge: "bg-amber-500/20 text-amber-300", bar: "bg-amber-500" },
  LLM: { badge: "bg-indigo-500/20 text-indigo-300", bar: "bg-indigo-500" },
  GUARDRAIL: { badge: "bg-emerald-500/20 text-emerald-300", bar: "bg-emerald-500" },
  UNKNOWN: { badge: "bg-slate-600/30 text-slate-300", bar: "bg-slate-500" },
};

function prettyJson(raw: string | null): string {
  if (!raw) return "null";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function TraceWaterfallClient({
  projectId,
  trace,
  tree,
  spans,
  scores,
}: {
  projectId: string;
  trace: TraceRecord;
  tree: SpanTreeNode[];
  spans: SpanRecord[];
  scores: ScoreRecord[];
}) {
  const [selectedSpanId, setSelectedSpanId] = useState<string>(spans[0]?.id ?? "");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [activeTab, setActiveTab] = useState<"io" | "attributes" | "scores">("io");
  const [queueStatus, setQueueStatus] = useState<"idle" | "saving" | "queued">("idle");

  const handleEnqueueAnnotation = async () => {
    if (queueStatus !== "idle") return;
    setQueueStatus("saving");
    try {
      const res = await fetch("/api/public/annotation-queues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "enqueue",
          projectId,
          traceId: trace.id,
          traceName: trace.name,
          traceStatus: trace.status,
          input: trace.input,
          output: trace.output,
        }),
      });
      setQueueStatus(res.ok ? "queued" : "idle");
    } catch {
      setQueueStatus("idle");
    }
  };

  const selectedSpan = spans.find((s) => s.id === selectedSpanId) ?? spans[0] ?? null;
  const selectedSpanScores = selectedSpan
    ? scores.filter((sc) => sc.span_id === selectedSpan.id || sc.span_id === null)
    : scores;

  const toggleCollapse = (spanId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });
  };

  const renderNodes = (nodes: SpanTreeNode[]): React.ReactNode => {
    return nodes.map((node) => {
      const { span } = node;
      const style = SPAN_TYPE_STYLES[span.span_type] ?? SPAN_TYPE_STYLES.UNKNOWN;
      const isSelected = selectedSpan?.id === span.id;
      const hasChildren = node.children.length > 0;
      const isCollapsed = collapsedIds.has(span.id);

      return (
        <div key={span.id}>
          <div
            onClick={() => setSelectedSpanId(span.id)}
            className={`group flex cursor-pointer items-center gap-2 border-b border-slate-800/70 px-3 py-2 text-xs transition-colors ${
              isSelected ? "bg-indigo-500/15" : "hover:bg-slate-800/50"
            }`}
          >
            <div
              className="flex min-w-0 flex-1 items-center gap-1.5"
              style={{ paddingLeft: `${node.depth * 16}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCollapse(span.id);
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] text-slate-400 hover:bg-slate-700 hover:text-white"
                  aria-label={isCollapsed ? "Expand span" : "Collapse span"}
                >
                  {isCollapsed ? "▸" : "▾"}
                </button>
              ) : (
                <span className="inline-block w-4 shrink-0" />
              )}

              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${style.badge}`}>
                {span.span_type}
              </span>
              <span className="truncate font-medium text-slate-100">{span.name}</span>
              {span.status === "ERROR" && (
                <span className="shrink-0 rounded bg-rose-500/20 px-1 py-0.5 text-[10px] text-rose-300">
                  ERR
                </span>
              )}
            </div>

            <div className="relative h-4 w-36 shrink-0 rounded bg-slate-950/90">
              <div
                className={`absolute top-1 h-2 rounded ${
                  span.status === "ERROR" ? "bg-rose-500" : style.bar
                }`}
                style={{
                  left: `${node.offsetPct}%`,
                  width: `${node.widthPct}%`,
                }}
                title={`${span.latency_ms} ms (offset ${node.offsetPct}%)`}
              />
            </div>

            <div className="w-16 shrink-0 text-right font-mono text-[11px] text-slate-400">
              {span.latency_ms}ms
            </div>
          </div>

          {hasChildren && !isCollapsed && renderNodes(node.children)}
        </div>
      );
    });
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Pane: Collapsible Span Tree + Flamegraph Timeline */}
      <section className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900/50 lg:col-span-6">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Execution Waterfall ({spans.length} spans)
          </div>
          <div className="font-mono text-xs text-slate-400">0ms — {trace.latency_ms}ms</div>
        </div>
        <div className="max-h-[680px] overflow-y-auto">{renderNodes(tree)}</div>
      </section>

      {/* Right Pane: Structured Span Inspector */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900/50 lg:col-span-6">
        {selectedSpan ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      SPAN_TYPE_STYLES[selectedSpan.span_type]?.badge ?? ""
                    }`}
                  >
                    {selectedSpan.span_type}
                  </span>
                  <h2 className="text-sm font-semibold text-white">{selectedSpan.name}</h2>
                </div>
                <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-slate-400">
                  <span>Latency: {selectedSpan.latency_ms}ms</span>
                  {selectedSpan.model_name && <span>Model: {selectedSpan.model_name}</span>}
                  {selectedSpan.total_tokens > 0 && (
                    <span>
                      Tokens: {selectedSpan.prompt_tokens} in / {selectedSpan.completion_tokens} out
                    </span>
                  )}
                  {Number(selectedSpan.total_cost_usd) > 0 && (
                    <span className="text-amber-300">
                      ${Number(selectedSpan.total_cost_usd).toFixed(6)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={queueStatus !== "idle"}
                  onClick={() => void handleEnqueueAnnotation()}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-60"
                >
                  {queueStatus === "queued"
                    ? "Queued for Review"
                    : queueStatus === "saving"
                      ? "Queueing..."
                      : "Send to Annotation Queue"}
                </button>
                <Link
                  href={`/projects/${projectId}/playground/spans/${selectedSpan.id}`}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
                >
                  Open in Playground
                </Link>
              </div>
            </div>

            {selectedSpan.status_message && (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
                <strong>Error:</strong> {selectedSpan.status_message}
              </div>
            )}

            <div className="flex border-b border-slate-800 bg-slate-900/60 px-4 text-xs">
              {(
                [
                  ["io", "Input / Output"],
                  ["attributes", "Attributes & Events"],
                  ["scores", `Scores (${selectedSpanScores.length})`],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`border-b-2 px-3 py-2.5 font-medium transition-colors ${
                    activeTab === tabKey
                      ? "border-indigo-400 text-indigo-300"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="max-h-[560px] flex-1 space-y-4 overflow-y-auto p-4">
              {activeTab === "io" && (
                <>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Input
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
                      {prettyJson(selectedSpan.input)}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Output
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
                      {prettyJson(selectedSpan.output)}
                    </pre>
                  </div>
                </>
              )}

              {activeTab === "attributes" && (
                <>
                  {selectedSpan.prompt_name && (
                    <div className="rounded-md border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300">
                      Prompt Registry:{" "}
                      <span className="font-mono text-indigo-300">
                        {selectedSpan.prompt_name} (v{selectedSpan.prompt_version})
                      </span>
                    </div>
                  )}
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Normalized Attributes
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-300">
                      {prettyJson(selectedSpan.attributes)}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      OTel Span Events
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-300">
                      {prettyJson(selectedSpan.events)}
                    </pre>
                  </div>
                </>
              )}

              {activeTab === "scores" && (
                <div className="space-y-2.5">
                  {selectedSpanScores.map((sc) => (
                    <div
                      key={sc.id}
                      className="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{sc.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {sc.source}
                          </span>
                          <span className="font-mono font-semibold text-indigo-300">
                            {sc.string_value ?? sc.value}
                          </span>
                        </div>
                      </div>
                      {sc.comment && <p className="mt-1 text-slate-400">{sc.comment}</p>}
                    </div>
                  ))}
                  {selectedSpanScores.length === 0 && (
                    <p className="text-xs text-slate-500">No scores attached to this span yet.</p>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="p-6 text-sm text-slate-400">Select a span to inspect its payload.</div>
        )}
      </section>
    </div>
  );
}
