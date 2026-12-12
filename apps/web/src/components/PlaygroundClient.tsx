"use client";

import { useState } from "react";
import type { ChatMessage, PlaygroundRunResult, PlaygroundState } from "@/lib/prompts-repo";

export function PlaygroundClient({
  projectId,
  initialState,
}: {
  projectId: string;
  initialState: PlaygroundState;
}) {
  const [provider, setProvider] = useState<PlaygroundState["provider"]>(initialState.provider);
  const [model, setModel] = useState(initialState.model);
  const [temperature, setTemperature] = useState(initialState.temperature);
  const [maxTokens, setMaxTokens] = useState(initialState.maxTokens);
  const [messages, setMessages] = useState<ChatMessage[]>(initialState.messages);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlaygroundRunResult | null>(null);
  const [compareResult, setCompareResult] = useState<PlaygroundRunResult | null>(null);
  const [compareModel, setCompareModel] = useState("claude-3-5-sonnet");
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const updateMessage = (idx: number, content: string) => {
    setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, content } : m)));
  };

  const runSingle = async (
    targetProvider: PlaygroundState["provider"],
    targetModel: string,
  ): Promise<PlaygroundRunResult | null> => {
    const res = await fetch("/api/public/playground/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        spanId: initialState.spanId,
        provider: targetProvider,
        model: targetModel,
        temperature,
        maxTokens,
        messages,
        variables: {},
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PlaygroundRunResult;
  };

  const handleReplay = async () => {
    setRunning(true);
    setSaveMsg(null);
    try {
      const [primary, secondary] = await Promise.all([
        runSingle(provider, model),
        runSingle(
          compareModel.startsWith("claude")
            ? "anthropic"
            : compareModel.startsWith("llama")
              ? "ollama"
              : "openai",
          compareModel,
        ),
      ]);
      setResult(primary);
      setCompareResult(secondary);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveAsPrompt = async () => {
    const res = await fetch("/api/public/v2/prompts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId,
        name: initialState.spanId ? `replay-${initialState.spanId.slice(0, 8)}` : "playground-prompt",
        type: "chat",
        template: messages,
        config: { model, temperature, max_tokens: maxTokens },
        labels: ["staging"],
        commit_message: "Saved from Trace-to-Playground replay",
      }),
    });
    if (res.ok) {
      setSaveMsg("Saved messages to Prompt Registry under staging label.");
    }
  };

  return (
    <div className="space-y-5">
      {saveMsg && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
          {saveMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-slate-900/50 p-4 md:grid-cols-5">
        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-400">Provider</label>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as PlaygroundState["provider"])}
            className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="ollama">Ollama (Local)</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-400">Primary Model</label>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
          />
        </div>

        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-400">Compare Model</label>
          <input
            value={compareModel}
            onChange={(e) => setCompareModel(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
          />
        </div>

        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-400">Temperature</label>
          <input
            type="number"
            step="0.1"
            min="0"
            max="2"
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
            className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
          />
        </div>

        <div>
          <label className="text-[11px] uppercase tracking-wider text-slate-400">Max Tokens</label>
          <input
            type="number"
            min="16"
            max="4096"
            value={maxTokens}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
            className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
          />
        </div>
      </div>

      <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/50 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Messages</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveAsPrompt()}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              Save to Prompt Registry
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleReplay()}
              className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {running ? "Running Replay…" : "Run Side-by-Side Replay"}
            </button>
          </div>
        </div>

        {messages.map((msg, idx) => (
          <div key={idx} className="space-y-1">
            <div className="font-mono text-[11px] uppercase text-indigo-300">{msg.role}</div>
            <textarea
              value={msg.content}
              onChange={(e) => updateMessage(idx, e.target.value)}
              rows={3}
              className="w-full rounded-md border border-slate-800 bg-slate-950 p-2.5 font-mono text-xs text-slate-200"
            />
          </div>
        ))}
      </section>

      {(result || compareResult) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[result, compareResult].map(
            (res, i) =>
              res && (
                <section
                  key={i}
                  className="rounded-lg border border-slate-800 bg-slate-900/50 p-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2 text-xs">
                    <span className="font-mono font-semibold text-white">
                      {res.provider} / {res.model}
                    </span>
                    <span className="font-mono text-slate-400">
                      {res.latencyMs}ms · {res.promptTokens + res.completionTokens} tok ·{" "}
                      <span className="text-indigo-300">{res.mode}</span>
                    </span>
                  </div>
                  <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
                    {res.output}
                  </pre>
                </section>
              ),
          )}
        </div>
      )}
    </div>
  );
}
