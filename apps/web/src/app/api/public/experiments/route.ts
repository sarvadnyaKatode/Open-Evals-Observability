import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import { listExperimentsAsync, triggerExperimentRunAsync } from "@/lib/evals-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "evals:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ experiments: await listExperimentsAsync(auth.projectId) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    datasetId?: string;
    name?: string;
    model?: string;
    promptVersion?: string;
    repetitions?: number;
  };

  const auth = await authorizeRequest(request, {
    permission: "evals:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const run = await triggerExperimentRunAsync(auth.projectId, {
    datasetId: body.datasetId ?? "dataset_support_rag_v1",
    name: body.name ?? `Experiment ${new Date().toISOString().slice(11, 19)}`,
    model: body.model,
    promptVersion: body.promptVersion,
    repetitions: body.repetitions,
  });

  return NextResponse.json({ experiment: run }, { status: 201 });
}
