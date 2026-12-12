import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import {
  completeAnnotationItemAsync,
  enqueueAnnotationTraceAsync,
  listAnnotationQueue,
  skipAnnotationItemAsync,
} from "@/lib/evals-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "evals:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ items: listAnnotationQueue(auth.projectId) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    action?: "enqueue" | "grade";
    projectId?: string;
    itemId?: string;
    score?: number;
    label?: string;
    comment?: string;
    traceId?: string;
    traceName?: string;
    traceStatus?: "OK" | "ERROR" | "UNSET";
    input?: string | null;
    output?: string | null;
  };

  const auth = await authorizeRequest(request, {
    permission: "annotations:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (body.action === "enqueue") {
    if (!body.traceId) {
      return NextResponse.json({ error: "traceId is required to enqueue" }, { status: 400 });
    }
    const item = await enqueueAnnotationTraceAsync(auth.projectId, {
      trace_id: body.traceId,
      trace_name: body.traceName ?? "trace",
      trace_status: body.traceStatus ?? "OK",
      input: body.input ?? null,
      output: body.output ?? null,
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  if (!body.itemId || typeof body.score !== "number" || !body.label) {
    return NextResponse.json(
      { error: "itemId, score, and label are required" },
      { status: 400 },
    );
  }

  const updated = await completeAnnotationItemAsync(auth.projectId, body.itemId, {
    score: body.score,
    label: body.label,
    comment: body.comment,
  });

  if (!updated) {
    return NextResponse.json({ error: "Annotation item not found" }, { status: 404 });
  }
  return NextResponse.json({ item: updated });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    itemId?: string;
    status?: "SKIPPED";
  };

  const auth = await authorizeRequest(request, {
    permission: "annotations:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!body.itemId || body.status !== "SKIPPED") {
    return NextResponse.json(
      { error: "itemId and status='SKIPPED' are required" },
      { status: 400 },
    );
  }

  const updated = await skipAnnotationItemAsync(auth.projectId, body.itemId);
  if (!updated) {
    return NextResponse.json({ error: "Annotation item not found" }, { status: 404 });
  }
  return NextResponse.json({ item: updated });
}
