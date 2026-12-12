import { NextRequest, NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { listSessions } from "@/lib/telemetry-repo";

export async function GET(request: NextRequest) {
  const auth = await verifyPublicApiAuth(request, request.nextUrl.searchParams.get("projectId") ?? undefined);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const result = await listSessions(auth.projectId);
  return NextResponse.json(result);
}
