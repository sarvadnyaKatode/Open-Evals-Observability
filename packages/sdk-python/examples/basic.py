import os

from rea_oea import ReaOeaClient

# Defaults target a local `pnpm db:seed`-seeded stack: OTLP goes to the
# worker (:4318), scores/prompts to the web app (:3000), authenticated with
# the well-known seed key (dev only — overridden by REA_OEA_* env vars).
client = ReaOeaClient(
    base_url=os.environ.get("REA_OEA_BASE_URL", "http://localhost:4318"),
    api_base_url=os.environ.get("REA_OEA_API_BASE_URL", "http://localhost:3000"),
    public_key=os.environ.get("REA_OEA_PUBLIC_KEY", "pk-rea-seed00000000000000000001"),
    secret_key=os.environ.get(
        "REA_OEA_SECRET_KEY", "sk-rea-seed0000000000000000000000000001"
    ),
    service_name="support-agent-py-example",
)


@client.observe(name="gpt-4o-mini-answer", span_type="LLM", model="gpt-4o-mini")
def synthesize(question: str) -> str:
    return f"Annual plans are refundable within 14 days. ({question})"


@client.observe(name="support-agent", span_type="AGENT", session_id="sess_py_demo", user_id="usr_1")
def handle_turn(question: str) -> str:
    return synthesize(question)


if __name__ == "__main__":
    print(handle_turn("What is the refund window?"))
    client.flush()
