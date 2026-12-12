import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import {
  createProjectApiKey,
  getProjectSettings,
  revokeProjectApiKey,
  sanitizeApiKeyRecord,
} from "@/lib/settings-repo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "settings:read", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const settings = getProjectSettings(projectId);
  return NextResponse.json({ apiKeys: settings.api_keys.map(sanitizeApiKeyRecord) });
}

export async function POST(request: Request) {
  const body = (await request.json()) as { projectId?: string; name?: string };
  const projectId = body.projectId ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "api_keys:manage", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { record, secretKeyOnce } = createProjectApiKey(
    projectId,
    body.name ?? "Agent Ingestion Key",
  );
  return NextResponse.json(
    {
      apiKey: sanitizeApiKeyRecord(record),
      secretKey: secretKeyOnce,
    },
    { status: 201 },
  );
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") ?? "proj_seed_default";
  const auth = await authorizeRequest(request, { permission: "api_keys:manage", projectId });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const keyId = searchParams.get("keyId");
  if (!keyId) {
    return NextResponse.json({ error: "keyId query parameter is required" }, { status: 400 });
  }
  const ok = revokeProjectApiKey(projectId, keyId);
  if (!ok) {
    return NextResponse.json({ error: "API key not found" }, { status: 404 });
  }
  return NextResponse.json({ revoked: true, keyId });
}
