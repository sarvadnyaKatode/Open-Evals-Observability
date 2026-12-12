import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/rbac-repo";
import { executePlaygroundReplay, type PlaygroundState } from "@/lib/prompts-repo";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | (Partial<PlaygroundState> & { projectId?: string })
    | null;
  if (!body || !body.messages || !Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json({ error: "messages array is required" }, { status: 400 });
  }

  // Playground replays can burn configured LLM provider keys, so they
  // require playground:run RBAC permission or valid API key auth.
  const auth = await authorizeRequest(request, {
    permission: "playground:run",
    projectId: body.projectId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const result = await executePlaygroundReplay({
    spanId: body.spanId,
    provider: body.provider ?? "openai",
    model: body.model ?? "gpt-4o-mini",
    temperature: typeof body.temperature === "number" ? body.temperature : 0.2,
    maxTokens: typeof body.maxTokens === "number" ? body.maxTokens : 300,
    messages: body.messages,
    variables: body.variables ?? {},
  });

  return NextResponse.json(result);
}
