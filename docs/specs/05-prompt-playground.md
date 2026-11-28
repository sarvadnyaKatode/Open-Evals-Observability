# Spec 05: Prompt Management & Playground Loop

**Status:** `Pending Phase 1`  
**Primary References:** `./refs/langfuse`, `./refs/phoenix`  
**Related Contracts:** `docs/contracts/postgres.sql`

---

## Sections to Populate in Phase 1
1. **Versioned Prompt Registry:** Immutable prompt versions (text & chat message arrays), environment labels (`production`, `staging`), and `{{var}}` mustache interpolation rules.
2. **SDK Client-Side Caching:** Local TTL cache contract, stale-while-revalidate background refresh, fallback behavior on network failure.
3. **Trace-to-Playground Replay:** Extracting model config, system/user messages, and tool definitions from any production span to replay and compare outputs interactively.
