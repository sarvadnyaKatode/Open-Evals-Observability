import { NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { ingestOtlpPayload } from "@/lib/otlp-ingest";

export async function POST(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    // A caller-supplied project is only a claim: it must match the project
    // that owns the presented secret (403 on mismatch). Without an
    // Authorization header the permissive default applies (see auth.ts);
    // set REA_ENFORCE_API_KEY=true to require a key on every ingest.
    const claimedProjectId =
      searchParams.get("projectId") ?? request.headers.get("x-rea-project-id") ?? undefined;
    const auth = await verifyPublicApiAuth(request, claimedProjectId ?? undefined);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const projectId = auth.projectId;

    const payload = (await request.json()) as Parameters<typeof ingestOtlpPayload>[1];
    if (!payload || !Array.isArray(payload.resourceSpans)) {
      return NextResponse.json(
        { error: "Expected OTLP JSON payload with resourceSpans array" },
        { status: 400 },
      );
    }

    const result = ingestOtlpPayload(projectId, payload);
    return NextResponse.json(
      {
        partialSuccess: {},
        projectId,
        ...result,
      },
      { status: 202 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid OTLP payload" },
      { status: 400 },
    );
  }
}

export async function GET() {
  return NextResponse.json({
    endpoint: "/api/public/otel/v1/traces",
    protocol: "OTLP/HTTP JSON",
    auth: "Basic base64(publicKey:secretKey) or Bearer <secretKey>",
    status: "ready",
  });
}
