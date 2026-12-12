"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ApiKeyRecord, ProjectSettingsRecord } from "@/lib/settings-repo";

type IntegrationTab = "otel" | "python" | "typescript" | "curl";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in non-HTTPS contexts
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-700"
    >
      {copied ? "Copied!" : label}
    </button>
  );
}

export function SetupWizardClient({
  projectId,
  initialSettings,
}: {
  projectId: string;
  initialSettings: ProjectSettingsRecord;
}) {
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [activeTab, setActiveTab] = useState<IntegrationTab>("otel");
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>(initialSettings.api_keys);
  const [newKeySecret, setNewKeySecret] = useState<{ publicKey: string; secretKey: string } | null>(
    null,
  );
  const [creatingKey, setCreatingKey] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    traceId: string;
    acceptedSpans: number;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const activeKey = apiKeys.find((k) => !k.revoked);
  const publicKey = newKeySecret?.publicKey ?? activeKey?.public_key ?? "pk-rea-local-dev";
  const secretKeyPlaceholder = newKeySecret?.secretKey ?? "<YOUR_SECRET_KEY>";
  const otlpEndpoint = `${origin}/api/public/otel/v1/traces`;
  const basicToken =
    typeof window !== "undefined"
      ? btoa(`${publicKey}:${secretKeyPlaceholder}`)
      : "<BASE64_PK_SK>";

  const handleCreateKey = async () => {
    setCreatingKey(true);
    try {
      const res = await fetch("/api/public/settings/api-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, name: "Agent Quickstart Key" }),
      });
      if (res.ok) {
        const data = (await res.json()) as { apiKey: ApiKeyRecord; secretKey: string };
        setApiKeys((prev) => [data.apiKey, ...prev]);
        setNewKeySecret({
          publicKey: data.apiKey.public_key,
          secretKey: data.secretKey,
        });
      }
    } finally {
      setCreatingKey(false);
    }
  };

  const handleSendTestTrace = async () => {
    setSendingTest(true);
    setTestError(null);
    setTestResult(null);
    try {
      const nowMs = Date.now();
      const traceId = Array.from({ length: 32 }, () =>
        Math.floor(Math.random() * 16).toString(16),
      ).join("");
      const rootId = Array.from({ length: 16 }, () =>
        Math.floor(Math.random() * 16).toString(16),
      ).join("");
      const retrieverId = Array.from({ length: 16 }, () =>
        Math.floor(Math.random() * 16).toString(16),
      ).join("");
      const llmId = Array.from({ length: 16 }, () =>
        Math.floor(Math.random() * 16).toString(16),
      ).join("");

      const toNs = (ms: number) => `${ms}000000`;

      const payload = {
        resourceSpans: [
          {
            resource: {
              attributes: [
                { key: "service.name", value: { stringValue: "quickstart-test-agent" } },
                { key: "deployment.environment", value: { stringValue: "production" } },
              ],
            },
            scopeSpans: [
              {
                scope: { name: "rea-oea-quickstart", version: "1.0.0" },
                spans: [
                  {
                    traceId,
                    spanId: rootId,
                    name: "agent.support_workflow",
                    startTimeUnixNano: toNs(nowMs - 1450),
                    endTimeUnixNano: toNs(nowMs),
                    attributes: [
                      { key: "openinference.span.kind", value: { stringValue: "AGENT" } },
                      { key: "session.id", value: { stringValue: "sess_quickstart_live" } },
                      { key: "user.id", value: { stringValue: "dev_operator" } },
                      {
                        key: "input.value",
                        value: { stringValue: "Verify live OTLP trace ingestion from my agent." },
                      },
                      {
                        key: "output.value",
                        value: {
                          stringValue:
                            "Connected! Your agent traces are now streaming into REA OEA.",
                        },
                      },
                    ],
                    status: { code: 1 },
                  },
                  {
                    traceId,
                    spanId: retrieverId,
                    parentSpanId: rootId,
                    name: "vector.search_docs",
                    startTimeUnixNano: toNs(nowMs - 1350),
                    endTimeUnixNano: toNs(nowMs - 980),
                    attributes: [
                      { key: "openinference.span.kind", value: { stringValue: "RETRIEVER" } },
                      { key: "input.value", value: { stringValue: "OTLP setup documentation" } },
                      {
                        key: "output.value",
                        value: { stringValue: '[{"doc":"otlp-quickstart.md","score":0.97}]' },
                      },
                    ],
                    status: { code: 1 },
                  },
                  {
                    traceId,
                    spanId: llmId,
                    parentSpanId: rootId,
                    name: "openai.chat.completions",
                    startTimeUnixNano: toNs(nowMs - 950),
                    endTimeUnixNano: toNs(nowMs - 40),
                    attributes: [
                      { key: "openinference.span.kind", value: { stringValue: "LLM" } },
                      { key: "gen_ai.system", value: { stringValue: "openai" } },
                      { key: "gen_ai.request.model", value: { stringValue: "gpt-4o-mini" } },
                      { key: "gen_ai.request.temperature", value: { doubleValue: 0.2 } },
                      { key: "gen_ai.usage.input_tokens", value: { intValue: "128" } },
                      { key: "gen_ai.usage.output_tokens", value: { intValue: "42" } },
                      {
                        key: "input.value",
                        value: {
                          stringValue: JSON.stringify({
                            messages: [
                              { role: "system", content: "You are a helpful AI agent." },
                              { role: "user", content: "Verify live OTLP trace ingestion." },
                            ],
                          }),
                        },
                      },
                      {
                        key: "output.value",
                        value: {
                          stringValue:
                            "Connected! Your agent traces are now streaming into REA OEA.",
                        },
                      },
                    ],
                    status: { code: 1 },
                  },
                ],
              },
            ],
          },
        ],
      };

      const res = await fetch(`${otlpEndpoint}?projectId=${encodeURIComponent(projectId)}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Basic ${basicToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`HTTP ${res.status}: ${errText}`);
      }
      const data = (await res.json()) as { traceIds: string[]; acceptedSpans: number };
      setTestResult({
        traceId: data.traceIds[0] ?? traceId,
        acceptedSpans: data.acceptedSpans,
      });
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "Failed to send test trace");
    } finally {
      setSendingTest(false);
    }
  };

  const snippets: Record<IntegrationTab, { title: string; subtitle: string; code: string }> = {
    otel: {
      title: "Standard OpenTelemetry (LangChain, CrewAI, LlamaIndex, OpenAI Agents, Claude/ADK)",
      subtitle:
        "Export these environment variables in your agent process—any OTLP/HTTP JSON instrumentor will stream traces directly here.",
      code: `export OTEL_SERVICE_NAME="my-ai-agent"
export OTEL_EXPORTER_OTLP_PROTOCOL="http/json"
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT="${otlpEndpoint}"
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic ${basicToken},x-rea-project-id=${projectId}"`,
    },
    python: {
      title: "Python SDK (packages/sdk-python — zero dependencies)",
      subtitle: "Decorate sync or async agent functions with @client.observe() and flush spans.",
      code: `from rea_oea import ReaOeaClient

client = ReaOeaClient(
    base_url="${origin}",
    public_key="${publicKey}",
    secret_key="${secretKeyPlaceholder}",
    service_name="my-python-agent",
)

@client.observe(name="llm-call", span_type="LLM", model="gpt-4o-mini")
def call_model(prompt: str) -> str:
    return "Hello from your agent!"

@client.observe(name="agent-turn", span_type="AGENT", session_id="sess_01", user_id="usr_1")
def run_agent(query: str) -> str:
    return call_model(query)

run_agent("Summarize my weekly metrics")
client.flush()`,
    },
    typescript: {
      title: "TypeScript SDK (@rea-oea/sdk-ts — Node, Edge & Browser)",
      subtitle: "Wrap agent runs with client.trace() and nested tool/LLM calls with client.withSpan().",
      code: `import { ReaOeaClient } from "@rea-oea/sdk-ts";

const client = new ReaOeaClient({
  baseUrl: "${origin}",
  publicKey: "${publicKey}",
  secretKey: "${secretKeyPlaceholder}",
  serviceName: "my-ts-agent",
});

await client.trace(
  { name: "agent-turn", sessionId: "sess_01", userId: "usr_1", input: "Hello" },
  async (root) => {
    return client.withSpan(
      {
        name: "gpt-4o-mini",
        spanType: "LLM",
        traceId: root.traceId,
        parentSpanId: root.spanId,
        model: "gpt-4o-mini",
      },
      (span) => {
        span.setUsage({ inputTokens: 64, outputTokens: 24 });
        return "Agent response";
      },
    );
  },
);

await client.flush();`,
    },
    curl: {
      title: "Direct cURL OTLP Test",
      subtitle: "Paste into your terminal to push a single OTLP span immediately.",
      code: `curl -X POST "${otlpEndpoint}?projectId=${projectId}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Basic ${basicToken}" \\
  -d '{
    "resourceSpans": [{
      "resource": { "attributes": [{ "key": "service.name", "value": { "stringValue": "curl-agent" } }] },
      "scopeSpans": [{
        "spans": [{
          "traceId": "11112222333344445555666677778888",
          "spanId": "1111222233334444",
          "name": "my-agent-run",
          "startTimeUnixNano": "'$(date +%s)'000000000",
          "endTimeUnixNano": "'$(($(date +%s)+1))'000000000",
          "attributes": [
            { "key": "openinference.span.kind", "value": { "stringValue": "AGENT" } },
            { "key": "input.value", "value": { "stringValue": "Ping from terminal" } },
            { "key": "output.value", "value": { "stringValue": "Pong!" } }
          ],
          "status": { "code": 1 }
        }]
      }]
    }]
  }'`,
    },
  };

  return (
    <div className="space-y-6">
      {/* Step 1: Endpoint & Credentials */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-xs font-bold text-indigo-300">
                1
              </span>
              <h2 className="text-sm font-semibold text-white">OTLP Ingestion Endpoint &amp; API Keys</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Point any OpenTelemetry-compatible agent or REA OEA SDK at this endpoint.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={creatingKey}
              onClick={() => void handleCreateKey()}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {creatingKey ? "Generating…" : "+ Generate API Key"}
            </button>
            <Link
              href={`/projects/${projectId}/settings`}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Manage All Keys
            </Link>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                OTLP/HTTP Traces URL
              </span>
              <CopyButton text={otlpEndpoint} />
            </div>
            <div className="mt-1.5 break-all font-mono text-xs text-emerald-300">
              {otlpEndpoint}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Active Public Key
              </span>
              <CopyButton text={publicKey} />
            </div>
            <div className="mt-1.5 break-all font-mono text-xs text-indigo-300">{publicKey}</div>
          </div>
        </div>

        {newKeySecret && (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
            <div className="font-semibold text-amber-200">
              New API Key Created — copy your Secret Key now (shown once):
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded bg-slate-950 px-3 py-2 font-mono text-amber-100">
              <span className="break-all">{newKeySecret.secretKey}</span>
              <CopyButton text={newKeySecret.secretKey} label="Copy Secret" />
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Copyable SDK / OTEL Config */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-xs font-bold text-indigo-300">
            2
          </span>
          <h2 className="text-sm font-semibold text-white">Configure Your Agent</h2>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-b border-slate-800 pb-3">
          {(
            [
              ["otel", "OpenTelemetry Env Vars"],
              ["python", "Python SDK"],
              ["typescript", "TypeScript SDK"],
              ["curl", "cURL"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === key
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-800 bg-slate-950 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-100">
                {snippets[activeTab].title}
              </div>
              <div className="text-[11px] text-slate-400">{snippets[activeTab].subtitle}</div>
            </div>
            <CopyButton text={snippets[activeTab].code} label="Copy Snippet" />
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200">
            {snippets[activeTab].code}
          </pre>
        </div>
      </section>

      {/* Step 3: Live Verification */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-xs font-bold text-indigo-300">
                3
              </span>
              <h2 className="text-sm font-semibold text-white">Verify Live Trace Ingestion</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Send a real 3-span OTLP agent trace (AGENT → RETRIEVER → LLM) right now and watch it appear in your Traces view.
            </p>
          </div>

          <button
            type="button"
            disabled={sendingTest}
            onClick={() => void handleSendTestTrace()}
            className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
          >
            {sendingTest ? "Sending Test Trace…" : "Send Test Trace Now"}
          </button>
        </div>

        {testError && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            Ingestion failed: {testError}
          </div>
        )}

        {testResult && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100">
            <div>
              <strong>202 Accepted!</strong> Ingested {testResult.acceptedSpans} spans into trace{" "}
              <code className="font-mono text-emerald-300">{testResult.traceId}</code>.
            </div>
            <Link
              href={`/projects/${projectId}/traces/${testResult.traceId}`}
              className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
            >
              Inspect Trace in Waterfall →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
