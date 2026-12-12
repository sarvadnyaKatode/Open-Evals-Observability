"use client";

import { useState } from "react";
import type { ApiKeyRecord, ProjectSettingsRecord } from "@/lib/settings-repo";

export function SettingsClient({
  projectId,
  initialSettings,
}: {
  projectId: string;
  initialSettings: ProjectSettingsRecord;
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [projectName, setProjectName] = useState(initialSettings.name);
  const [retentionDays, setRetentionDays] = useState(initialSettings.retention_days);
  const [highThroughput, setHighThroughput] = useState(initialSettings.high_throughput);
  const [newKeyName, setNewKeyName] = useState("Production Agent Key");
  const [createdSecret, setCreatedSecret] = useState<{
    publicKey: string;
    secretKey: string;
  } | null>(null);
  const [providerInputs, setProviderInputs] = useState<
    Record<string, { baseUrl: string; defaultModel: string; apiKey: string }>
  >(() => {
    const map: Record<string, { baseUrl: string; defaultModel: string; apiKey: string }> = {};
    for (const conn of initialSettings.llm_connections) {
      map[conn.provider] = {
        baseUrl: conn.base_url,
        defaultModel: conn.default_model,
        apiKey: "",
      };
    }
    return map;
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSaveGeneral = async () => {
    setStatusMsg(null);
    const res = await fetch("/api/public/settings/project", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId,
        name: projectName,
        retention_days: retentionDays,
        high_throughput: highThroughput,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings: ProjectSettingsRecord };
      setSettings(data.settings);
      setStatusMsg("Saved project general settings.");
    }
  };

  const handleCreateKey = async () => {
    setStatusMsg(null);
    const res = await fetch("/api/public/settings/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId, name: newKeyName }),
    });
    if (res.ok) {
      const data = (await res.json()) as { apiKey: ApiKeyRecord; secretKey: string };
      setSettings((prev) => ({
        ...prev,
        api_keys: [data.apiKey, ...prev.api_keys],
      }));
      setCreatedSecret({ publicKey: data.apiKey.public_key, secretKey: data.secretKey });
      setStatusMsg(`Created API key "${data.apiKey.name}". Copy the secret key below now.`);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    const res = await fetch(
      `/api/public/settings/api-keys?projectId=${encodeURIComponent(projectId)}&keyId=${encodeURIComponent(keyId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      setSettings((prev) => ({
        ...prev,
        api_keys: prev.api_keys.map((k) => (k.id === keyId ? { ...k, revoked: true } : k)),
      }));
      setStatusMsg("Revoked API key.");
    }
  };

  const handleSaveProvider = async (provider: "openai" | "anthropic" | "ollama") => {
    const form = providerInputs[provider];
    if (!form) return;
    const res = await fetch("/api/public/settings/project", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId,
        llm_connection: {
          provider,
          base_url: form.baseUrl,
          default_model: form.defaultModel,
          api_key: form.apiKey || undefined,
        },
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings: ProjectSettingsRecord };
      setSettings(data.settings);
      setProviderInputs((prev) => ({
        ...prev,
        [provider]: { ...form, apiKey: "" },
      }));
      setStatusMsg(`Updated ${provider} connection settings.`);
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* API Keys */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Project API Keys</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Use these <code className="text-indigo-300">pk-rea-*</code> /{" "}
              <code className="text-indigo-300">sk-rea-*</code> credentials to authenticate OTLP ingestion and SDK calls.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Key name"
              className="rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleCreateKey()}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              + Create API Key
            </button>
          </div>
        </div>

        {createdSecret && (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
            <div className="font-semibold text-amber-200">
              Save your new credentials now (Secret Key is shown only once):
            </div>
            <div className="mt-2 space-y-1 font-mono text-amber-100">
              <div>Public Key: {createdSecret.publicKey}</div>
              <div>Secret Key: {createdSecret.secretKey}</div>
            </div>
          </div>
        )}

        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Public Key</th>
                <th className="px-4 py-2.5">Secret</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {settings.api_keys.map((key) => (
                <tr key={key.id}>
                  <td className="px-4 py-2.5 font-medium text-white">{key.name}</td>
                  <td className="px-4 py-2.5 font-mono text-indigo-300">{key.public_key}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-400">{key.secret_preview}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        key.revoked
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {key.revoked ? "REVOKED" : "ACTIVE"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {!key.revoked && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeKey(key.id)}
                        className="text-rose-400 hover:underline"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* LLM Connections */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold text-white">LLM Provider &amp; Judge Connections</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Used by Trace-to-Playground replay and online LLM-as-a-Judge evaluators.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {settings.llm_connections.map((conn) => {
            const form = providerInputs[conn.provider] ?? {
              baseUrl: conn.base_url,
              defaultModel: conn.default_model,
              apiKey: "",
            };
            return (
              <div
                key={conn.id}
                className="space-y-3 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{conn.label}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      conn.has_api_key
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {conn.has_api_key ? "CONFIGURED" : "NOT SET"}
                  </span>
                </div>

                <div>
                  <label className="text-[11px] text-slate-400">Base URL</label>
                  <input
                    value={form.baseUrl}
                    onChange={(e) =>
                      setProviderInputs((prev) => ({
                        ...prev,
                        [conn.provider]: { ...form, baseUrl: e.target.value },
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-200"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-400">Default Model</label>
                  <input
                    value={form.defaultModel}
                    onChange={(e) =>
                      setProviderInputs((prev) => ({
                        ...prev,
                        [conn.provider]: { ...form, defaultModel: e.target.value },
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-200"
                  />
                </div>

                {conn.provider !== "ollama" && (
                  <div>
                    <label className="text-[11px] text-slate-400">
                      API Key {conn.api_key_preview ? `(${conn.api_key_preview})` : ""}
                    </label>
                    <input
                      type="password"
                      value={form.apiKey}
                      onChange={(e) =>
                        setProviderInputs((prev) => ({
                          ...prev,
                          [conn.provider]: { ...form, apiKey: e.target.value },
                        }))
                      }
                      placeholder="Enter new key to update"
                      className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-200"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleSaveProvider(conn.provider)}
                  className="w-full rounded-md bg-slate-800 py-1.5 font-medium text-white hover:bg-slate-700"
                >
                  Save {conn.label}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* General Settings */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold text-white">General Project Configuration</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">
              Project Name
            </label>
            <input
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400">
              Trace Retention (Days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100"
            />
          </div>
          <div className="flex items-end">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={highThroughput}
                onChange={(e) => setHighThroughput(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950"
              />
              Route to High-Throughput Secondary Queue (ADR-003)
            </label>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveGeneral()}
          className="mt-4 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
        >
          Save General Settings
        </button>
      </section>
    </div>
  );
}
