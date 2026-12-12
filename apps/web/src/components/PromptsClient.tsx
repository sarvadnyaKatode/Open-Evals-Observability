"use client";

import { useState } from "react";
import type { PromptVersionRecord } from "@/lib/prompts-repo";

export function PromptsClient({
  projectId,
  initialPrompts,
}: {
  projectId: string;
  initialPrompts: PromptVersionRecord[];
}) {
  const [prompts, setPrompts] = useState(initialPrompts);
  const [newName, setNewName] = useState("support-answer-synthesizer");
  const [newSystem, setNewSystem] = useState(
    "You are a support specialist. Ground the answer in {{context}} and cite {{policy_id}}.",
  );
  const [newUser, setNewUser] = useState("Customer question: {{question}}");
  const [commitMsg, setCommitMsg] = useState("Refine grounded JSON instruction");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleCreate = async () => {
    const res = await fetch("/api/public/v2/prompts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId,
        name: newName,
        type: "chat",
        template: [
          { role: "system", content: newSystem },
          { role: "user", content: newUser },
        ],
        labels: ["staging"],
        commit_message: commitMsg,
      }),
    });
    if (res.ok) {
      const refreshed = await fetch(`/api/public/v2/prompts?projectId=${encodeURIComponent(projectId)}`);
      if (refreshed.ok) {
        const data = (await refreshed.json()) as { prompts: PromptVersionRecord[] };
        setPrompts(data.prompts);
        setStatusMsg(`Created immutable version for "${newName}" with label "staging".`);
      }
    }
  };

  const handlePromote = async (name: string, version: number, label: string) => {
    const res = await fetch(`/api/public/v2/prompts/${encodeURIComponent(name)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version, label }),
    });
    if (res.ok) {
      const refreshed = await fetch(`/api/public/v2/prompts?projectId=${encodeURIComponent(projectId)}`);
      if (refreshed.ok) {
        const data = (await refreshed.json()) as { prompts: PromptVersionRecord[] };
        setPrompts(data.prompts);
        setStatusMsg(`Promoted ${name} v${version} to "${label}".`);
      }
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
        <h2 className="text-sm font-semibold text-white">Create New Immutable Prompt Version</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">Prompt Name</label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">Commit Message</label>
            <input
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">
              System Message (supports {"{{var}}"})
            </label>
            <textarea
              value={newSystem}
              onChange={(e) => setNewSystem(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 p-2 font-mono text-xs text-slate-200"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">
              User Message (supports {"{{var}}"})
            </label>
            <textarea
              value={newUser}
              onChange={(e) => setNewUser(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 p-2 font-mono text-xs text-slate-200"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCreate()}
          className="mt-3 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
        >
          Commit New Version
        </button>
      </section>

      <div className="space-y-3">
        {prompts.map((prompt) => (
          <article
            key={prompt.id}
            className="rounded-lg border border-slate-800 bg-slate-900/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-white">{prompt.name}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-indigo-300">
                  v{prompt.version}
                </span>
                {prompt.labels.map((label) => (
                  <span
                    key={label}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      label === "production"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {label}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePromote(prompt.name, prompt.version, "staging")}
                  className="rounded border border-slate-700 px-2 py-1 text-[11px] text-amber-300 hover:bg-slate-800"
                >
                  Promote Staging
                </button>
                <button
                  type="button"
                  onClick={() => void handlePromote(prompt.name, prompt.version, "production")}
                  className="rounded border border-emerald-700/60 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-950/60"
                >
                  Promote Production
                </button>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-400">{prompt.commit_message}</p>
            <pre className="mt-3 overflow-x-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-300">
              {JSON.stringify(prompt.template, null, 2)}
            </pre>
          </article>
        ))}
      </div>
    </div>
  );
}
