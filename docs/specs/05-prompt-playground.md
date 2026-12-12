# Spec 05: Prompt Management & Playground Loop

**Status:** `Draft — CMD-002`
**Authored By:** Agent B (Parallel Builder)
**Primary References Analysed:** `./refs/langfuse` (packages/shared/src/domain/prompts.ts, server/ingestion/types.ts, server/ingestion/modelMatch.ts, utils/prompts.ts)
**Related Contracts:** `docs/contracts/postgres.sql`

---

## 1. Overview

The Prompt Management system provides:
1. **Versioned Prompt Registry** — immutable, numbered prompt versions with environment labels.
2. **SDK Client-Side Caching** — TTL-based local cache with stale-while-revalidate + Redis L2 layer.
3. **Trace-to-Playground Replay** — reconstruct any production LLM span as an interactive playground session.
4. **Playground Execution Loop** — iterate on prompts with live LLM calls, record results as traces.

---

## 2. Versioned Prompt Registry

### 2.1 Prompt Version Data Model (Postgres)

```
prompts (
  id               UUID PK DEFAULT gen_random_uuid(),
  project_id       TEXT NOT NULL,
  name             TEXT NOT NULL,           -- human-readable prompt name, URL-safe
  version          INT  NOT NULL,           -- monotonically increasing, 1-based per (project_id, name)
  type             TEXT NOT NULL DEFAULT 'text',  -- "text" | "chat"
  prompt           JSONB NOT NULL,          -- see §2.2
  config           JSONB,                   -- model config: { model, temperature, max_tokens, ... }
  labels           TEXT[] DEFAULT '{}',     -- mutable tags: ["production", "staging", "latest"]
  tags             TEXT[] DEFAULT '{}',     -- immutable categorization tags
  commit_message   TEXT,                    -- optional change note
  is_active        BOOLEAN,                 -- NULL = no active state; true = current active version
  created_by       TEXT NOT NULL,           -- user_id of author
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now(),
  UNIQUE (project_id, name, version)
)
```

### 2.2 Prompt Content Shape (`prompt` JSONB field)

#### Text Prompt (`type = "text"`)
```json
"Annual plans are eligible for a full refund within {{refund_days}} days."
```
The `prompt` field stores the raw string as a JSON string value.

#### Chat Prompt (`type = "chat"`)
```json
[
  { "role": "system",    "content": "You are a helpful support agent. Context: {{context}}" },
  { "role": "user",      "content": "{{user_message}}" },
  { "role": "assistant", "content": "{{#if few_shot_answer}}{{few_shot_answer}}{{/if}}" }
]
```
The `prompt` field stores an array of message objects.

Message object schema:
```typescript
{
  role:    "system" | "user" | "assistant" | "tool"
  content: string | ContentPart[]    // ContentPart = { type: "text"|"image_url", ... }
  name?:   string                    // for "tool" role: tool name
}
```

### 2.3 Variable Interpolation (`{{var}}` Mustache)

Variables use `{{variable_name}}` syntax (double-brace Mustache):
- Simple replacement: `{{refund_days}}`
- Conditional block: `{{#if condition}}...{{/if}}`
- Loop: `{{#each items}}{{this}}{{/each}}`

**Validation at save time:**
- Extract all `{{variable}}` names from prompt text.
- Store variable names in `config.variables: string[]` for SDK discovery.
- Reject prompts with unclosed `{{` or reserved names (`__project_id__`, `__prompt_name__`).

**SDK-side interpolation** (happens in SDK before sending to LLM, not server-side):
```python
# Python SDK
prompt = langfuse.get_prompt("support-answer-synthesizer")
compiled = prompt.compile(context=retrieved_docs, user_message=query)
# → returns interpolated string or message array
```

### 2.4 Environment Labels (`labels`)

Labels are **mutable** (can change without creating a new version). Standard labels:

| Label | Meaning |
|---|---|
| `production` | Currently serving production traffic |
| `staging` | Staging / QA environment |
| `latest` | Most recently created version (auto-managed) |
| `shadow` | Receiving shadow traffic for A/B comparison |

A prompt version can carry multiple labels simultaneously (e.g., `["production", "latest"]`).
SDK lookup by label: `GET /api/public/prompts/{name}?label=production` → returns the version with that label.

### 2.5 Version Immutability Contract

- **Prompt content and type are immutable after creation.**
- Creating a new version increments `version` by 1.
- Labels and `is_active` are mutable and do not increment the version.
- `commit_message` is immutable after creation.
- Deleting a prompt version is **forbidden** if it has the `production` label (enforced at API layer).

### 2.6 Config Field (Model Defaults)

The `config` JSONB field stores default model settings for playground execution:
```json
{
  "model":       "gpt-4o-mini",
  "provider":    "openai",
  "temperature": 0.2,
  "max_tokens":  512,
  "top_p":       1.0,
  "stop":        [],
  "variables":   ["context", "user_message"]
}
```

---

## 3. SDK Client-Side Caching Contract

The SDK caches prompt versions locally to avoid a network round-trip on every LLM call. The cache architecture mirrors the model-match cache (Spec 01 §6.2) with 3 layers.

### 3.1 Cache Layers

```
SDK Call: get_prompt("support-answer-synthesizer", label="production")
  ↓
L1: In-process LRU cache (SDK-local, in-memory)
    Key:   "{projectId}:{promptName}:{label_or_version}"
    TTL:   configurable (default: 60 seconds)
    Max:   configurable (default: 500 entries)
    ↓ MISS or STALE
L2: Optional Redis cache (shared across SDK instances in same deployment)
    Key:   "prompt-cache:{projectId}:{promptName}:{label}"
    TTL:   configurable (default: 300 seconds)
    ↓ MISS
L3: REST API: GET /api/public/prompts/{name}?label={label}
    Response: PromptVersion (full object)
    ↑ SET L2 and L1 on success
```

### 3.2 Stale-While-Revalidate (SWR) Pattern

When a cache entry is **stale** (past TTL) but the background refresh has not completed:
1. **Return the stale value immediately** (no blocking wait).
2. **Trigger a background refresh** in a non-blocking async task.
3. **Update the cache** when the refresh completes.
4. **Log a warning** if the stale value is older than `max_stale_age` (default: 10 × TTL).

```python
# SDK pseudocode
def get_prompt(name, label="production"):
    cached = l1_cache.get(key)
    if cached and not cached.is_expired:
        return cached.value
    if cached and cached.is_stale:
        trigger_background_refresh(key)   # non-blocking
        return cached.value               # return stale immediately
    # Cache miss: synchronous fetch
    return fetch_from_api(name, label)
```

### 3.3 Fallback Behavior on Network Failure

| Scenario | Behaviour |
|---|---|
| Network timeout (< 2s) | Return stale cached value if available; log warning. |
| No cached value + network failure | Raise `PromptNotFoundError` with descriptive message. |
| 404 from API | Raise `PromptNotFoundError`; do not cache. |
| 5xx from API | Retry once after 500ms; then return stale or raise. |

Fallback chain: `L1 stale → L2 stale → raise PromptNotFoundError`.

### 3.4 Cache Invalidation

Server-side invalidation triggers when a prompt's label changes (e.g., new version promoted to `production`):
1. Server increments a Redis epoch key: `prompt-epoch:{projectId}:{promptName}` → new random token.
2. SDK cache key includes the epoch; on mismatch the entry is treated as a miss.
3. SDK polls the epoch key with a low-cost `GET` every `TTL/2` seconds (background heartbeat).

Alternatively: webhook delivery (via `entity-change-queue`) notifies SDK instances to clear their local cache.

### 3.5 SDK Cache Key Format
```
"prompt:{projectId}:{promptName}:{labelOrVersion}:{epoch}"
```

Example: `"prompt:proj_abc:support-answer-synthesizer:production:a3b2c1"`

---

## 4. REST API for Prompt Management

### 4.1 Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/public/prompts` | Bearer | List all prompt names (not versions) |
| `GET` | `/api/public/prompts/{name}` | Bearer | Get prompt; `?version=N` or `?label=production` |
| `POST` | `/api/public/prompts` | Bearer | Create new version |
| `PATCH` | `/api/public/prompts/{name}/{version}/labels` | Bearer | Update labels on a version |
| `DELETE` | `/api/public/prompts/{name}/{version}` | Bearer | Delete version (forbidden if `production` label) |

### 4.2 GET `/api/public/prompts/{name}` Query Parameters

| Param | Type | Default | Description |
|---|---|---|---|
| `version` | `integer` | — | Exact version number |
| `label` | `string` | `"production"` | Label to resolve (e.g. `"staging"`, `"latest"`) |
| `fallback` | `string` | `null` | Fallback label if primary label not found |

Resolution order:
1. If `version` is specified → return that exact version.
2. If `label` is specified → return the version with that label (most recently labelled if multiple).
3. If `fallback` is specified and primary label not found → resolve fallback label.
4. If nothing matches → `404`.

### 4.3 POST `/api/public/prompts` Request Body
```typescript
{
  name:          string            // prompt name (must match /^[a-zA-Z0-9_-]+$/)
  type:          "text" | "chat"
  prompt:        string | ChatMessage[]   // content
  config?:       PromptConfig             // model defaults
  labels?:       string[]                 // initial labels
  tags?:         string[]
  commitMessage?: string
}
```

Response: `201 Created` with full `PromptVersion` object including assigned `version` number.

---

## 5. Trace-to-Playground Replay Contract

Any LLM span in a production trace can be replayed in the Playground with one click.

### 5.1 Replay Extraction Logic

Given a `span_id` of an LLM span, the replay controller:

1. **Fetch span** from ClickHouse: `SELECT * FROM spans WHERE span_id = ? AND project_id = ?`.
2. **Extract model config** from span attributes:
   ```
   model         ← span.model_name
   provider      ← span.model_provider
   temperature   ← span.model_parameters.temperature
   max_tokens    ← span.model_parameters.max_tokens
   top_p         ← span.model_parameters.top_p
   stop          ← span.model_parameters.stop
   ```
3. **Extract messages** from `span.input`:
   - If `span.input` is a JSON array with `role` keys → parse as `ChatMessage[]`.
   - If `span.input` is a plain string → wrap as `[{ role: "user", content: span.input }]`.
   - If `span.prompt_name` is set → fetch the linked prompt version; overlay messages from prompt template.
4. **Extract tool definitions** (if any) from `span.attributes["llm.tools"]` or `span.attributes["tool_definitions"]`.
5. **Build PlaygroundState**:
   ```typescript
   PlaygroundState {
     sourceSpanId:   string
     sourceTraceId:  string
     promptName?:    string
     promptVersion?: number
     model:          string
     provider:       "openai" | "anthropic" | "ollama" | string
     modelParams: {
       temperature:  number
       max_tokens:   number
       top_p:        number
       stop?:        string[]
     }
     messages:       ChatMessage[]
     tools?:         ToolDefinition[]
     variables:      Record<string, string>  // extracted {{var}} values from production call
   }
   ```

### 5.2 Playground Execution Loop

```
User edits messages/model/params in Playground UI
      │
      ▼
POST /api/trpc/prompts.runPlayground
  → Validates PlaygroundState (Zod)
  → Enqueues PlaygroundJob to BullMQ (or executes inline for quick models)
  → Streams response via SSE: GET /api/playground/stream/{jobId}

PlaygroundJob Worker:
  → Calls LLM provider API with messages + params
  → Records execution as an internal trace:
      span.name = "playground.run"
      span.tags = ["playground"]
      span.attributes["playground.source_span_id"] = sourceSpanId
  → Pushes streamed tokens to SSE channel
  → Returns { output, usage, traceId, cost_usd }
```

### 5.3 SSE Stream Event Types
```typescript
// Token chunk (streamed)
{ type: "chunk",   data: { delta: string } }

// Final result
{ type: "complete", data: { output: string; usage: TokenUsage; traceId: string; cost_usd: number } }

// Error
{ type: "error",   data: { message: string; code: string } }
```

### 5.4 Save-to-Prompt Flow

After a successful playground run, the user can save the modified messages as a new prompt version:
```
POST /api/public/prompts
  body: {
    name:    <existing or new name>,
    type:    "chat",
    prompt:  <edited messages>,
    config:  <current model params>,
    commitMessage: "Refined from trace {traceId}"
  }
→ Creates version N+1 with no labels (user manually promotes to staging/production)
```

### 5.5 Side-by-Side Comparison Mode

Up to 4 playground columns can run simultaneously:
- Each column has its own model/params.
- All columns share the same `messages` and `variables`.
- Runs are parallelised (Promise.all / concurrent BullMQ jobs).
- Results displayed side-by-side with per-column token count + cost.

---

## 6. Prompt Webhook on Label Change

When a prompt's `production` label is transferred to a new version:
1. Server publishes `EntityChangeEvent` to `entity-change-queue`:
   ```typescript
   {
     entityType: "prompt-version",
     projectId:  string,
     promptId:   string,            // new production version ID
     action:     "PROMOTE",
     prompt:     PromptDomain,
     user:       { id, name, email }
   }
   ```
2. Worker processes `entity-change-job` → delivers webhook to configured URLs.
3. Webhook payload (`WebhookOutboundEnvelope`):
   ```typescript
   {
     type:   "prompt-version",
     prompt: PromptDomain,          // see §2.1 schema
     action: "PROMOTE",
     user:   { id, name, email }
   }
   ```
4. SDK instances subscribed to webhooks clear their L1 cache entry immediately on receipt.

---

## 7. Contract Requests for Orchestrator

> The following must be reflected in `docs/contracts/postgres.sql`:

**`prompts` table** — per §2.1, including:
- `UNIQUE (project_id, name, version)` constraint
- GIN index on `labels` and `tags` arrays for label-based lookup
- `config JSONB` column for model defaults and variable list

**Additional Redis key patterns** (document in `docs/contracts/` as a comment or README):
- `prompt-cache:{projectId}:{name}:{label}` → serialized `PromptDomain` JSON, TTL 300s
- `prompt-epoch:{projectId}:{name}` → epoch token string, TTL 7 days (rotated on label change)

**`prompt_events` table** (audit log for prompt creation/label changes):
```
prompt_events (
  id          UUID PK DEFAULT gen_random_uuid(),
  project_id  TEXT NOT NULL,
  prompt_id   UUID REFERENCES prompts(id),
  prompt_name TEXT NOT NULL,
  version     INT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('CREATE','LABEL_ADD','LABEL_REMOVE','DELETE')),
  labels_before TEXT[],
  labels_after  TEXT[],
  user_id     TEXT,
  created_at  TIMESTAMPTZ DEFAULT now()
)
```
