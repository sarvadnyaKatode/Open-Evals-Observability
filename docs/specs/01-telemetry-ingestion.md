# Spec 01: Telemetry & Ingestion Protocol (OpenTelemetry / OpenInference / GenAI)

**Status:** `Pending Phase 1`  
**Primary References:** `./refs/phoenix`, `./refs/langfuse`, `./refs/opik`  
**Related Contracts:** `docs/contracts/otlp-trace.sample.json`, `docs/contracts/normalized-span.expected.json`

---

## Sections to Populate in Phase 1
1. **OTLP Transport & Parsing:** gRPC and HTTP (`application/x-protobuf` & `application/json`) envelope decoding, auth header (`Authorization: Basic/Bearer` with `pk-rea-*` / `sk-rea-*`), and resource attribute extraction.
2. **Attribute Normalization Matrix:** Exact precedence rules mapping `gen_ai.*` and OpenInference (`llm.model_name`, `input.value`, `output.value`, token counts, tool calls, retrieval documents, prompts/completions) into internal span types (`LLM`, `TOOL`, `CHAIN`, `RETRIEVER`, `AGENT`, `GUARDRAIL`).
3. **Tree & Session Reconstruction:** How `trace_id`, `span_id`, `parent_span_id`, `session.id`, and `user.id` reconstruct nested execution trees and multi-turn sessions (including out-of-order span arrivals).
4. **Error, Status & Cost Extraction:** Mapping OTLP status codes, exception events, and model-name matching to token/USD cost calculation.
