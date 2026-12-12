import { NextRequest, NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { getAnalytics } from "@/lib/telemetry-repo";

export async function GET(request: NextRequest) {
  const auth = await verifyPublicApiAuth(request, request.nextUrl.searchParams.get("projectId") ?? undefined);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const summary = await getAnalytics(auth.projectId);
  return NextResponse.json(summary);
}
