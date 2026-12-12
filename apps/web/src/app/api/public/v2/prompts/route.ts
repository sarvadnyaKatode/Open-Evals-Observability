import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import {
  createPromptVersionAsync,
  listPromptsAsync,
  type ChatMessage,
} from "@/lib/prompts-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "prompts:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ prompts: await listPromptsAsync(auth.projectId) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    name?: string;
    type?: "text" | "chat";
    template?: string | ChatMessage[];
    config?: Record<string, unknown>;
    labels?: string[];
    tags?: string[];
    commit_message?: string;
  };

  const isProdLabel = (body.labels ?? []).includes("production");
  const auth = await authorizeRequest(request, {
    permission: isProdLabel ? "prompts:promote_prod" : "prompts:write",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!body.name || !body.template) {
    return NextResponse.json(
      { error: "name and template are required" },
      { status: 400 },
    );
  }

  const created = await createPromptVersionAsync(auth.projectId, {
    name: body.name,
    type: body.type,
    template: body.template,
    config: body.config,
    labels: body.labels,
    tags: body.tags,
    commit_message: body.commit_message,
  });

  return NextResponse.json({ prompt: created }, { status: 201 });
}
