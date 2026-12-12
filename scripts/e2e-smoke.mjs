#!/usr/bin/env node
/**
 * End-to-end smoke check for REA OEA Web + Worker APIs.
 * Usage:
 *   node scripts/e2e-smoke.mjs [webBaseUrl] [workerBaseUrl]
 */

const webBase = (process.argv[2] ?? process.env.REA_OEA_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const workerBase = (process.argv[3] ?? process.env.REA_OEA_WORKER_URL ?? "http://localhost:4318").replace(/\/+$/, "");

async function check(label, url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${label} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  console.log(`PASS [${res.status}] ${label}`);
  return text;
}

async function main() {
  await check("Web /api/public/health", `${webBase}/api/public/health`);
  await check("Web /api/public/ready", `${webBase}/api/public/ready`);
  await check("Web /api/public/traces", `${webBase}/api/public/traces?projectId=proj_seed_default`);
  await check("Web /api/public/sessions", `${webBase}/api/public/sessions?projectId=proj_seed_default`);
  await check("Web /api/public/analytics", `${webBase}/api/public/analytics?projectId=proj_seed_default`);
  await check("Web /api/public/datasets", `${webBase}/api/public/datasets?projectId=proj_seed_default`);
  await check("Web /api/public/experiments", `${webBase}/api/public/experiments?projectId=proj_seed_default`);
  await check(
    "Web /api/public/v2/prompts/support-answer-synthesizer",
    `${webBase}/api/public/v2/prompts/support-answer-synthesizer?label=production`,
  );
  await check("Web /api/public/scores (POST)", `${webBase}/api/public/scores`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      projectId: "proj_seed_default",
      trace_id: "4bf92f3577b34da6a3ce929d0e0e4736",
      name: "smoke_check",
      value: 1,
      source: "API",
    }),
  });
  await check("Web /api/public/playground/run (POST)", `${webBase}/api/public/playground/run`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      provider: "openai",
      model: "gpt-4o-mini",
      temperature: 0.2,
      maxTokens: 128,
      messages: [{ role: "user", content: "What is the refund window?" }],
    }),
  });
  await check("Web UI /projects/proj_seed_default/traces", `${webBase}/projects/proj_seed_default/traces`);
  await check("Web UI /projects/proj_seed_default/datasets", `${webBase}/projects/proj_seed_default/datasets`);
  await check("Web UI /projects/proj_seed_default/prompts", `${webBase}/projects/proj_seed_default/prompts`);
  await check("Web UI /projects/proj_seed_default/playground", `${webBase}/projects/proj_seed_default/playground`);

  // Optional worker health check if worker is running
  try {
    await check("Worker /health", `${workerBase}/health`);
  } catch {
    console.log(`SKIP Worker not listening at ${workerBase} (start apps/worker to test OTLP ingestion live)`);
  }

  console.log("\nAll REA OEA smoke checks passed.");
}

main().catch((err) => {
  console.error("Smoke check failed:", err.message);
  process.exit(1);
});
