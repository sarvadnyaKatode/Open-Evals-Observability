import { NextRequest, NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { listTraces } from "@/lib/telemetry-repo";
import type { SpanStatus } from "@/lib/types";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const auth = await verifyPublicApiAuth(request, searchParams.get("projectId") ?? undefined);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const status = (searchParams.get("status") as SpanStatus | "ALL" | null) ?? "ALL";
  const tag = searchParams.get("tag") ?? undefined;
  const search = searchParams.get("search") ?? undefined;
  const sessionId = searchParams.get("sessionId") ?? undefined;

  const result = await listTraces(auth.projectId, { status, tag, search, sessionId });
  return NextResponse.json(result);
}
