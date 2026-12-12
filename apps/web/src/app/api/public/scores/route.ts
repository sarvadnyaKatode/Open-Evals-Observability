import { NextResponse } from "next/server";
import { verifyPublicApiAuth } from "@/lib/auth";
import { createScoreAsync, listScoresAsync } from "@/lib/evals-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await verifyPublicApiAuth(request, projectId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ scores: await listScoresAsync(auth.projectId) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    traceId?: string;
    trace_id?: string;
    spanId?: string | null;
    span_id?: string | null;
    name?: string;
    value?: number;
    stringValue?: string | null;
    string_value?: string | null;
    dataType?: "NUMERIC" | "BOOLEAN" | "CATEGORICAL";
    source?: "API" | "EVAL" | "ANNOTATION";
    comment?: string | null;
  };

  const auth = await verifyPublicApiAuth(request, body.projectId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const traceId = body.trace_id ?? body.traceId;
  if (!traceId || !body.name || typeof body.value !== "number") {
    return NextResponse.json(
      { error: "trace_id, name, and numeric value are required" },
      { status: 400 },
    );
  }

  const score = await createScoreAsync(auth.projectId, {
    trace_id: traceId,
    span_id: body.span_id ?? body.spanId ?? null,
    name: body.name,
    value: body.value,
    string_value: body.string_value ?? body.stringValue ?? null,
    data_type: body.dataType ?? "NUMERIC",
    source: body.source ?? "API",
    comment: body.comment ?? null,
  });

  return NextResponse.json({ score }, { status: 201 });
}
