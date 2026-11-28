# Spec 03: Asynchronous Ingestion & Queue Pipeline

**Status:** `Pending Phase 1`  
**Primary References:** `./refs/langfuse`, `./refs/opik`  
**Related Contracts:** `docs/contracts/otlp-trace.sample.json`

---

## Sections to Populate in Phase 1
1. **Non-Blocking Ingestion Flow:** API gateway validation -> raw payload blob upload to S3/MinIO -> lightweight job pointer enqueued in Redis/BullMQ -> immediate `200`/`202` response.
2. **Batch Worker Processing:** Concurrency, batch size/flush interval thresholds, payload hydration from MinIO, normalization, cost enrichment, and bulk ClickHouse inserts.
3. **Reliability & Idempotency:** Deduplication keys, retry backoff, Dead Letter Queue (DLQ) handling, and large multi-modal payload offloading rules.
