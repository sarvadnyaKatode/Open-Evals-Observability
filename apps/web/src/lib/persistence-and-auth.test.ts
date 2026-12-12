import { describe, expect, it, vi } from "vitest";
import { SEED_PROJECT_ID, SEED_PUBLIC_KEY, SEED_SECRET_KEY } from "@rea-oea/shared";
import { verifyPublicApiAuth } from "./auth";
import { enqueueAnnotationTrace, skipAnnotationItem } from "./evals-repo";
import { executePlaygroundReplay } from "./prompts-repo";
import { createProjectApiKey, sanitizeApiKeyRecord } from "./settings-repo";

describe("API key auth, Anthropic replay, and annotation queue skip/enqueue", () => {
  it("enforces Bearer/Basic pk-rea-*/sk-rea-* auth when provided or REA_ENFORCE_API_KEY=true", async () => {
    const prev = process.env.REA_ENFORCE_API_KEY;
    try {
      process.env.REA_ENFORCE_API_KEY = "true";
      const missing = await verifyPublicApiAuth(new Request("http://localhost/api/public/scores"));
      expect(missing).toEqual({
        ok: false,
        status: 401,
        error: "Missing Authorization header",
      });

      const validBearer = await verifyPublicApiAuth(
        new Request("http://localhost/api/public/scores", {
          headers: { authorization: `Bearer ${SEED_SECRET_KEY}` },
        }),
        SEED_PROJECT_ID,
      );
      expect(validBearer).toEqual({ ok: true, projectId: SEED_PROJECT_ID });

      const basicCreds = Buffer.from(`${SEED_PUBLIC_KEY}:${SEED_SECRET_KEY}`).toString("base64");
      const wrongProj = await verifyPublicApiAuth(
        new Request("http://localhost/api/public/scores", {
          headers: { authorization: `Basic ${basicCreds}` },
        }),
        "proj_other",
      );
      expect(wrongProj).toEqual({
        ok: false,
        status: 403,
        error: "API key does not belong to requested project",
      });
    } finally {
      if (prev === undefined) delete process.env.REA_ENFORCE_API_KEY;
      else process.env.REA_ENFORCE_API_KEY = prev;
    }
  });

  it("supports live Anthropic replay when ANTHROPIC_API_KEY is configured", async () => {
    const prevKey = process.env.ANTHROPIC_API_KEY;
    try {
      process.env.ANTHROPIC_API_KEY = "sk-ant-test";
      const mockFetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            content: [{ text: "Annual plans are refundable within 14 days." }],
            usage: { input_tokens: 111, output_tokens: 19 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as unknown as typeof fetch;

      const res = await executePlaygroundReplay(
        {
          provider: "anthropic",
          model: "claude-3-5-sonnet",
          temperature: 0.1,
          maxTokens: 200,
          messages: [
            { role: "system", content: "Be concise." },
            { role: "user", content: "Refund policy?" },
          ],
          variables: {},
        },
        { fetchFn: mockFetch },
      );

      expect(res.mode).toBe("live");
      expect(res.provider).toBe("anthropic");
      expect(res.output).toBe("Annual plans are refundable within 14 days.");
      expect(res.promptTokens).toBe(111);
      expect(res.completionTokens).toBe(19);
    } finally {
      if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prevKey;
    }
  });

  it("enqueues traces and skips annotation queue items cleanly", () => {
    const queued = enqueueAnnotationTrace(SEED_PROJECT_ID, {
      trace_id: "9bf92f3577b34da6a3ce929d0e0e4739",
      trace_name: "support_agent.custom_check",
      trace_status: "ERROR",
      input: '{"query":"help"}',
      output: '{"error":"timeout"}',
    });
    expect(queued.status).toBe("PENDING");

    const skipped = skipAnnotationItem(SEED_PROJECT_ID, queued.id);
    expect(skipped?.status).toBe("SKIPPED");
  });

  it("authenticates file-store keys, rejects bad secrets, and gates the seed key in production", async () => {
    const projectId = `proj_auth_test_${Date.now()}`;
    const { record, secretKeyOnce } = createProjectApiKey(projectId, "Auth Test Key");

    // Sanitized records must never carry credential material.
    expect(sanitizeApiKeyRecord(record)).not.toHaveProperty("secret_hash");

    const ok = await verifyPublicApiAuth(
      new Request("http://localhost/api/public/scores", {
        headers: { authorization: `Bearer ${secretKeyOnce}` },
      }),
      projectId,
    );
    expect(ok).toEqual({ ok: true, projectId });

    const wrongProject = await verifyPublicApiAuth(
      new Request("http://localhost/api/public/scores", {
        headers: { authorization: `Bearer ${secretKeyOnce}` },
      }),
      "proj_someone_else",
    );
    expect(wrongProject.ok).toBe(false);
    expect(wrongProject).toMatchObject({ ok: false, status: 403 });

    const badSecret = await verifyPublicApiAuth(
      new Request("http://localhost/api/public/scores", {
        headers: { authorization: "Bearer sk-rea-00000000000000000000000000000000" },
      }),
      projectId,
    );
    expect(badSecret).toEqual({ ok: false, status: 401, error: "Invalid API key" });

    // In production the well-known seed secret must not authenticate,
    // while a real issued key still does.
    try {
      vi.stubEnv("NODE_ENV", "production");
      const seedInProd = await verifyPublicApiAuth(
        new Request("http://localhost/api/public/scores", {
          headers: { authorization: `Bearer ${SEED_SECRET_KEY}` },
        }),
        SEED_PROJECT_ID,
      );
      expect(seedInProd.ok).toBe(false);

      const issuedInProd = await verifyPublicApiAuth(
        new Request("http://localhost/api/public/scores", {
          headers: { authorization: `Bearer ${secretKeyOnce}` },
        }),
        projectId,
      );
      expect(issuedInProd).toEqual({ ok: true, projectId });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
