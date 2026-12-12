import { NextRequest, NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { getTraceDetail } from "@/lib/telemetry-repo";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ traceId: string }> },
) {
  const { traceId } = await context.params;
  const auth = await verifyPublicApiAuth(request, request.nextUrl.searchParams.get("projectId") ?? undefined);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const detail = await getTraceDetail(auth.projectId, traceId);
  if (!detail) {
    return NextResponse.json({ error: "Trace not found" }, { status: 404 });
  }
  return NextResponse.json(detail);
}
