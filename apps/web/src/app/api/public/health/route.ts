import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "rea-oea-web",
    timestamp: new Date().toISOString(),
  });
}
