import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import {
  getProjectSettings,
  sanitizeProjectSettings,
  updateProjectSettings,
} from "@/lib/settings-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "settings:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ settings: sanitizeProjectSettings(getProjectSettings(projectId)) });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as {
    projectId?: string;
    name?: string;
    retention_days?: number;
    high_throughput?: boolean;
    llm_connection?: {
      provider: "openai" | "anthropic" | "ollama";
      base_url?: string;
      default_model?: string;
      api_key?: string;
    };
  };

  const projectId = body.projectId ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "settings:write", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const updated = updateProjectSettings(projectId, {
    name: body.name,
    retention_days: body.retention_days,
    high_throughput: body.high_throughput,
    llm_connection: body.llm_connection,
  });

  return NextResponse.json({ settings: sanitizeProjectSettings(updated) });
}
