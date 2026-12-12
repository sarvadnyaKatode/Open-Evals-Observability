import asyncio
import json
import os
import sys
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../src")))

from rea_oea import ReaOeaClient  # noqa: E402


class _FakeResponse:
    def __init__(self, status: int, body: dict, headers: dict | None = None) -> None:
        self.status = status
        self._raw = json.dumps(body).encode("utf-8")
        self.headers = headers or {"Content-Type": "application/json"}

    def read(self) -> bytes:
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


class ReaOeaPythonSdkTests(unittest.TestCase):
    def test_observe_flush_score_prompts_and_experiments(self) -> None:
        recorded = []
        prompt_hits = {"count": 0}

        def fake_urlopen(req, timeout=10):  # noqa: ARG001
            url = req.full_url
            body = json.loads(req.data.decode("utf-8")) if req.data else None
            recorded.append((req.get_method(), url, body))
            if url.endswith("/api/public/otel/v1/traces"):
                return _FakeResponse(202, {"status": "accepted"})
            if url.endswith("/api/public/scores"):
                return _FakeResponse(201, {"score": {"id": "sc_1"}})
            if "/api/public/v2/prompts/support-answer" in url:
                prompt_hits["count"] += 1
                return _FakeResponse(
                    200,
                    {
                        "name": "support-answer",
                        "version": 3,
                        "type": "chat",
                        "labels": ["production"],
                        "template": [
                            {"role": "system", "content": "Policy: {{context}}"},
                            {"role": "user", "content": "Q: {{question}}"},
                        ],
                        "config": {"model": "gpt-4o-mini"},
                    },
                    headers={"ETag": '"v3-etag"'},
                )
            return _FakeResponse(404, {"error": "not found"})

        client = ReaOeaClient(
            base_url="http://localhost:4318",
            public_key="demo-pub",
            secret_key="demo-val",
            prompt_cache_ttl_sec=0.05,
            prompt_cache_stale_sec=2.0,
        )

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            @client.observe(name="llm-step", span_type="LLM", model="gpt-4o-mini")
            def call_llm(question: str) -> str:
                return f"Answer for {question}"

            @client.observe(name="agent-turn", span_type="AGENT", session_id="sess_py_1", user_id="u1")
            async def run_agent(question: str) -> str:
                return call_llm(question)

            out = asyncio.run(run_agent("Refund window?"))
            self.assertIn("Refund window?", out)

            flushed = client.flush()
            self.assertEqual(flushed, 2)

            otlp_req = [r for r in recorded if r[1].endswith("/api/public/otel/v1/traces")][0]
            spans = otlp_req[2]["resourceSpans"][0]["scopeSpans"][0]["spans"]
            self.assertEqual(len(spans), 2)
            self.assertEqual(spans[0]["traceId"], spans[1]["traceId"])

            client.score(trace_id=spans[0]["traceId"], name="faithfulness", value=0.98)
            self.assertTrue(any(r[1].endswith("/api/public/scores") for r in recorded))

            p1 = client.get_prompt("support-answer", label="production")
            compiled = p1.compile(context="14-day refund", question="Refund?")
            self.assertEqual(compiled[0]["content"], "Policy: 14-day refund")
            self.assertEqual(prompt_hits["count"], 1)

            client.get_prompt("support-answer", label="production")
            self.assertEqual(prompt_hits["count"], 1)

            time.sleep(0.08)
            client.get_prompt("support-answer", label="production")
            time.sleep(0.08)
            self.assertGreaterEqual(prompt_hits["count"], 2)

            exp = client.run_experiment(
                name="py-exp",
                dataset=[{"input": "q1", "expected": "ok"}, {"input": "q2", "expected": "ok"}],
                repetitions=2,
                task=lambda q: f"ok:{q}",
                evaluator=lambda out_val, exp_val: (exp_val in out_val, 1.0),
            )
            self.assertEqual(exp["pass_rate"], 1.0)
            self.assertEqual(exp["pass_at_k"], 1.0)
            self.assertEqual(exp["pass_power_k"], 1.0)

    def test_flush_requeues_spans_on_failure(self) -> None:
        attempts = {"count": 0}
        flushed_counts = []

        def flaky_urlopen(req, timeout=10):  # noqa: ARG001
            body = json.loads(req.data.decode("utf-8")) if req.data else {}
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise OSError("connection reset")
            spans = body["resourceSpans"][0]["scopeSpans"][0]["spans"]
            flushed_counts.append(len(spans))
            return _FakeResponse(202, {"status": "accepted"})

        client = ReaOeaClient(
            base_url="http://localhost:4318",
            public_key="pk-rea-test",
            secret_key="sk-rea-test",
        )

        @client.observe(name="retry-me", span_type="CHAIN")
        def work() -> str:
            return "done"

        with patch("urllib.request.urlopen", side_effect=flaky_urlopen):
            self.assertEqual(work(), "done")
            with self.assertRaises(OSError):
                client.flush()
            # Retry must resend the same span instead of dropping it.
            self.assertEqual(client.flush(), 1)
            self.assertEqual(flushed_counts, [1])
            self.assertEqual(client.flush(), 0)


if __name__ == "__main__":
    unittest.main()
