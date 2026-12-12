import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import { getPromptByNameAsync, promotePromptLabelAsync } from "@/lib/prompts-repo";

// Next.js already URL-decodes route params; a second decodeURIComponent can
// throw on names containing a literal '%'. Decode defensively.
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "prompts:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const label = searchParams.get("label") ?? undefined;
  const versionParam = searchParams.get("version");
  const version = versionParam ? Number(versionParam) : undefined;

  const found = await getPromptByNameAsync(auth.projectId, safeDecode(name), {
    label,
    version: Number.isFinite(version) ? version : undefined,
  });

  if (!found) {
    return NextResponse.json({ error: "Prompt not found" }, { status: 404 });
  }

  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === found.etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: found.etag,
        "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
      },
    });
  }

  return NextResponse.json(found.prompt, {
    headers: {
      ETag: found.etag,
      "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  const body = (await request.json()) as {
    projectId?: string;
    version?: number;
    label?: string;
  };

  if (typeof body.version !== "number" || !body.label) {
    return NextResponse.json(
      { error: "version (number) and label (string) are required" },
      { status: 400 },
    );
  }

  const auth = await authorizeRequest(request, {
    permission: body.label === "production" ? "prompts:promote_prod" : "prompts:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const updated = await promotePromptLabelAsync(
    auth.projectId,
    safeDecode(name),
    body.version,
    body.label,
  );
  if (!updated) {
    return NextResponse.json({ error: "Prompt version not found" }, { status: 404 });
  }
  return NextResponse.json({ prompt: updated });
}
