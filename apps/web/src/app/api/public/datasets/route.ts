import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import { addDatasetItemsAsync, listDatasetsAsync } from "@/lib/evals-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "evals:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ datasets: await listDatasetsAsync(auth.projectId) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    datasetId?: string;
    jsonl?: string;
    items?: Array<{
      input: Record<string, unknown>;
      expected_output?: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    }>;
  };

  const auth = await authorizeRequest(request, {
    permission: "evals:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const datasetId = body.datasetId ?? "dataset_support_rag_v1";

  const MAX_JSONL_BYTES = 5 * 1024 * 1024;
  const MAX_ITEMS = 5000;
  if (body.items !== undefined && !Array.isArray(body.items)) {
    return NextResponse.json({ error: "items must be an array" }, { status: 400 });
  }
  if (typeof body.jsonl === "string" && body.jsonl.length > MAX_JSONL_BYTES) {
    return NextResponse.json({ error: "jsonl payload exceeds maximum allowed size" }, { status: 413 });
  }

  let items = body.items ?? [];
  if (body.jsonl) {
    let parsedLines: Array<{
      input: Record<string, unknown>;
      expected_output?: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    }>;
    try {
      parsedLines = body.jsonl
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map(
          (line) =>
            JSON.parse(line) as {
              input: Record<string, unknown>;
              expected_output?: Record<string, unknown>;
              metadata?: Record<string, unknown>;
            },
        );
    } catch (err) {
      return NextResponse.json(
        { error: `Invalid JSONL payload: ${err instanceof Error ? err.message : "parse error"}` },
        { status: 400 },
      );
    }
    items = [...items, ...parsedLines];
  }

  if (items.length > MAX_ITEMS) {
    return NextResponse.json(
      { error: `Too many items: ${items.length} exceeds maximum of ${MAX_ITEMS}` },
      { status: 413 },
    );
  }

  const updated = await addDatasetItemsAsync(auth.projectId, datasetId, items);
  return NextResponse.json({ dataset: updated }, { status: 201 });
}
