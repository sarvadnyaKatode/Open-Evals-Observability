import { PlaygroundClient } from "@/components/PlaygroundClient";

export const dynamic = "force-dynamic";

export default async function PlaygroundPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Prompt Playground</h1>
        <p className="text-xs text-slate-400">
          Side-by-side prompt replay across OpenAI, Anthropic, and local Ollama models.
        </p>
      </div>
      <PlaygroundClient
        projectId={projectId}
        initialState={{
          provider: "openai",
          model: "gpt-4o-mini",
          temperature: 0.2,
          maxTokens: 300,
          messages: [
            {
              role: "system",
              content:
                "You are a support specialist. Ground the answer in the policy excerpt and return valid JSON with answer and citation fields.",
            },
            {
              role: "user",
              content: "What is the refund window for annual subscriptions?",
            },
          ],
          variables: {},
        }}
      />
    </div>
  );
}
