import { NextResponse } from "next/server";
import { probeLiveBackends } from "@/lib/db-clients";
import { listTraces } from "@/lib/telemetry-repo";

export async function GET() {
  const [sample, backends] = await Promise.all([
    listTraces("proj_seed_default"),
    probeLiveBackends(),
  ]);
  return NextResponse.json({
    status: "ready",
    service: "rea-oea-web",
    dataSource: sample.dataSource,
    seededTracesAvailable: sample.traces.length,
    backends,
    timestamp: new Date().toISOString(),
  });
}
