"use client";

import { useEffect, useState } from "react";
import type { AnnotationQueueItem } from "@/lib/evals-repo";

export function AnnotationQueueClient({
  projectId,
  initialItems,
}: {
  projectId: string;
  initialItems: AnnotationQueueItem[];
}) {
  const [items, setItems] = useState(initialItems);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const current = items[selectedIdx] ?? items[0] ?? null;

  const submitGrade = async (score: number, label: string) => {
    if (!current || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/annotation-queues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          itemId: current.id,
          score,
          label,
          comment: comment.trim() || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: AnnotationQueueItem };
        setItems((prev) => prev.map((it) => (it.id === data.item.id ? data.item : it)));
        setComment("");
        setSelectedIdx((idx) => Math.min(items.length - 1, idx + 1));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const skipCurrent = async () => {
    if (!current || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/annotation-queues", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          itemId: current.id,
          status: "SKIPPED",
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: AnnotationQueueItem };
        setItems((prev) => prev.map((it) => (it.id === data.item.id ? data.item : it)));
        setComment("");
        setSelectedIdx((idx) => Math.min(items.length - 1, idx + 1));
      }
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === "1") void submitGrade(0, "fail");
      if (e.key === "2") void submitGrade(0.5, "needs_review");
      if (e.key === "3") void submitGrade(1, "pass");
      if (e.key === "s" || e.key === "S") void skipCurrent();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const exportCalibrationJsonl = () => {
    const completed = items.filter((i) => i.status === "COMPLETED");
    const jsonl = completed
      .map((i) =>
        JSON.stringify({
          trace_id: i.trace_id,
          input: i.input,
          output: i.output,
          human_score: i.assigned_score,
          human_label: i.assigned_label,
          rationale: i.comment ?? "",
        }),
      )
      .join("\n");
    const blob = new Blob([jsonl || "{}\n"], { type: "application/x-ndjson" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "annotation-calibration.jsonl";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <aside className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900/50 lg:col-span-4">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Queue ({items.filter((i) => i.status === "PENDING").length} pending)
          </span>
          <button
            type="button"
            onClick={exportCalibrationJsonl}
            className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-indigo-300 hover:bg-slate-800"
          >
            Export JSONL
          </button>
        </div>
        <div className="divide-y divide-slate-800/70">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`flex w-full items-center justify-between px-4 py-3 text-left text-xs ${
                idx === selectedIdx ? "bg-indigo-500/15" : "hover:bg-slate-800/40"
              }`}
            >
              <div>
                <div className="font-medium text-white">{item.trace_name}</div>
                <div className="font-mono text-[11px] text-slate-500">
                  {item.trace_id.slice(0, 14)}…
                </div>
              </div>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  item.status === "COMPLETED"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : item.status === "SKIPPED"
                      ? "bg-slate-700 text-slate-300"
                      : item.trace_status === "ERROR"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-slate-800 text-slate-300"
                }`}
              >
                {item.status === "COMPLETED"
                  ? (item.assigned_label ?? "DONE")
                  : item.status === "SKIPPED"
                    ? "SKIPPED"
                    : item.trace_status}
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/50 p-5 lg:col-span-8">
        {current ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">{current.trace_name}</h2>
                <div className="font-mono text-xs text-slate-400">{current.trace_id}</div>
              </div>
              <div className="text-[11px] text-slate-400">
                Hotkeys: <kbd className="rounded bg-slate-800 px-1.5 py-0.5">1</kbd> Fail ·{" "}
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5">2</kbd> Needs Review ·{" "}
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5">3</kbd> Pass ·{" "}
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5">s</kbd> Skip
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Input
                </div>
                <pre className="max-h-56 overflow-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
                  {current.input ?? "null"}
                </pre>
              </div>
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Output
                </div>
                <pre className="max-h-56 overflow-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
                  {current.output ?? "null"}
                </pre>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Reviewer Rationale (optional)
              </label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={2}
                placeholder="Note hallucinations, policy citations, or edge cases for judge calibration..."
                className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitGrade(0, "fail")}
                className="rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
              >
                [1] Fail (0.0)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitGrade(0.5, "needs_review")}
                className="rounded-md bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
              >
                [2] Needs Review (0.5)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitGrade(1, "pass")}
                className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                [3] Pass (1.0)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void skipCurrent()}
                className="rounded-md border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                [s] Skip
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-400">Queue is empty.</p>
        )}
      </section>
    </div>
  );
}
