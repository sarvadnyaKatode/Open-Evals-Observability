import { ReaOeaClient } from "../src/index.js";

// Defaults target a local `pnpm db:seed`-seeded stack: OTLP goes to the
// worker (:4318), scores/prompts to the web app (:3000), authenticated with
// the well-known seed key (dev only — overridden by REA_OEA_* env vars).
async function main() {
  const client = new ReaOeaClient({
    baseUrl: process.env.REA_OEA_BASE_URL ?? "http://localhost:4318",
    apiBaseUrl: process.env.REA_OEA_API_BASE_URL ?? "http://localhost:3000",
    publicKey:
      process.env.REA_OEA_PUBLIC_KEY ?? "pk-rea-seed00000000000000000001",
    secretKey:
      process.env.REA_OEA_SECRET_KEY ?? "sk-rea-seed0000000000000000000000000001",
    serviceName: "support-agent-example",
  });

  let traceId = "";
  await client.trace(
    { name: "customer-support-turn", sessionId: "sess_demo_1", userId: "usr_demo" },
    async (root) => {
      traceId = root.traceId;
      return client.withSpan(
        {
          name: "gpt-4o-mini-answer",
          spanType: "LLM",
          traceId: root.traceId,
          parentSpanId: root.spanId,
          model: "gpt-4o-mini",
          input: "What is the refund window?",
        },
        (span) => {
          span.setUsage({ inputTokens: 48, outputTokens: 16 });
          return "Annual subscriptions qualify for a full refund within 14 days.";
        },
      );
    },
  );

  await client.flush();
  await client.score({ traceId, name: "user_satisfaction", value: 1 });
}

void main();
