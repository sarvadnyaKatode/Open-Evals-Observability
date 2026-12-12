"use client";

import { useState } from "react";
import type { DatasetRecord, ExperimentRunRecord } from "@/lib/evals-repo";

export function DatasetsClient({
  projectId,
  initialDatasets,
  initialExperiments,
}: {
  projectId: string;
  initialDatasets: DatasetRecord[];
  initialExperiments: ExperimentRunRecord[];
}) {
  const [datasets, setDatasets] = useState(initialDatasets);
  const [experiments, setExperiments] = useState(initialExperiments);
  const [jsonlInput, setJsonlInput] = useState(
    '{"input":{"question":"How do I enable SAML SSO?"},"expected_output":{"answer":"Configure SAML SSO in Security settings on Enterprise."}}',
  );
  const [expName, setExpName] = useState("gpt-4o-mini prompt v3 candidate");
  const [repetitions, setRepetitions] = useState(2);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const activeDataset = datasets[0];
  const baseline = experiments[1] ?? experiments[0];
  const candidate = experiments[0];

  const handleUploadJsonl = async () => {
    if (!activeDataset || !jsonlInput.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/public/datasets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          datasetId: activeDataset.id,
          jsonl: jsonlInput,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { dataset: DatasetRecord };
        setDatasets((prev) =>
          prev.map((d) => (d.id === data.dataset.id ? data.dataset : d)),
        );
        setStatusMsg(`Uploaded items — dataset now has ${data.dataset.item_count} items.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerRun = async () => {
    if (!activeDataset) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/public/experiments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          datasetId: activeDataset.id,
          name: expName,
          model: "gpt-4o-mini",
          repetitions,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { experiment: ExperimentRunRecord };
        setExperiments((prev) => [data.experiment, ...prev]);
        setStatusMsg(`Triggered experiment "${data.experiment.name}" (${data.experiment.items.length} items).`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Dataset Summary + Actions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <h2 className="text-sm font-semibold text-white">
            {activeDataset?.name ?? "Datasets"}{" "}
            <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
              {activeDataset?.item_count ?? 0} items
            </span>
          </h2>
          <p className="mt-1 text-xs text-slate-400">{activeDataset?.description}</p>

          <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Append JSONL Items
          </label>
          <textarea
            value={jsonlInput}
            onChange={(e) => setJsonlInput(e.target.value)}
            rows={3}
            className="mt-1.5 w-full rounded-md border border-slate-800 bg-slate-950 p-2.5 font-mono text-xs text-slate-200"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleUploadJsonl}
            className="mt-2 rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            Upload JSONL Items
          </button>
        </section>

        <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <h2 className="text-sm font-semibold text-white">Trigger Offline Experiment</h2>
          <p className="mt-1 text-xs text-slate-400">
            Runs the dataset with repeated trials to compute pass-rate, pass@k, and pass^k consistency.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="text-[11px] uppercase tracking-wider text-slate-400">
                Run Name
              </label>
              <input
                value={expName}
                onChange={(e) => setExpName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-400">
                Repetitions (k)
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={repetitions}
                onChange={(e) => setRepetitions(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleTriggerRun}
            className="mt-3 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Run Experiment
          </button>
        </section>
      </div>

      {/* Experiment Summary Table */}
      <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <div className="border-b border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Experiment Runs ({experiments.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Experiment</th>
              <th className="px-4 py-2.5">Model / Prompt</th>
              <th className="px-4 py-2.5 text-right">Pass Rate</th>
              <th className="px-4 py-2.5 text-right">pass@k</th>
              <th className="px-4 py-2.5 text-right">pass^k</th>
              <th className="px-4 py-2.5 text-right">Avg Score</th>
              <th className="px-4 py-2.5 text-right">Avg Latency</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {experiments.map((exp) => (
              <tr key={exp.id} className="hover:bg-slate-800/40">
                <td className="px-4 py-2.5 font-medium text-white">{exp.name}</td>
                <td className="px-4 py-2.5 font-mono text-slate-300">
                  {exp.model} · {exp.prompt_version} (k={exp.repetitions})
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-emerald-300">
                  {(exp.pass_rate * 100).toFixed(1)}%
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-indigo-300">
                  {(exp.pass_at_k * 100).toFixed(1)}%
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-sky-300">
                  {(exp.pass_power_k * 100).toFixed(1)}%
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-slate-200">{exp.avg_score}</td>
                <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                  {exp.avg_latency_ms}ms
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Side-by-Side Comparison Matrix */}
      {baseline && candidate && (
        <section className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Side-by-Side Comparison Matrix
            </div>
            <div className="font-mono text-xs text-emerald-300">
              Pass-Rate Delta:{" "}
              {((candidate.pass_rate - baseline.pass_rate) * 100 >= 0 ? "+" : "")}
              {((candidate.pass_rate - baseline.pass_rate) * 100).toFixed(1)}%
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Question</th>
                <th className="px-4 py-2.5">Baseline ({baseline.prompt_version})</th>
                <th className="px-4 py-2.5">Candidate ({candidate.prompt_version})</th>
                <th className="px-4 py-2.5 text-right">Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {candidate.items.map((candItem, idx) => {
                const baseItem = baseline.items[idx];
                const delta = baseItem ? Number((candItem.score - baseItem.score).toFixed(2)) : 0;
                return (
                  <tr key={candItem.item_id}>
                    <td className="max-w-xs px-4 py-2.5 text-slate-200">{candItem.question}</td>
                    <td className="px-4 py-2.5 font-mono">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] ${
                          baseItem?.passed
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {baseItem?.passed ? "PASS" : "FAIL"} ({baseItem?.score ?? 0})
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] ${
                          candItem.passed
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {candItem.passed ? "PASS" : "FAIL"} ({candItem.score})
                      </span>
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono ${
                        delta > 0
                          ? "text-emerald-400"
                          : delta < 0
                            ? "text-rose-400"
                            : "text-slate-500"
                      }`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
