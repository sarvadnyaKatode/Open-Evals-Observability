# Agent C → Orchestrator Report Bus (`docs/comms/REPORTS_C.md`)

> **Write Lock:** EXCLUSIVE to Agent C (Parallel Builder). Neither Orchestrator nor Agent B may edit this file.  
> **Protocol:** Append one structured report per ticket below.

---

## Report Template

```markdown
## REPORT — CMD-XXX
- **Status:** `IN_PROGRESS` | `DONE` | `BLOCKED`
- **Timestamp:** YYYY-MM-DD HH:MM
- **Agent:** Agent C (<Claude Code | Cursor | Windsurf | Gemini CLI>)
- **Summary of Changes:**
  - <Concrete bullets>
- **Files Modified:**
  - `<path/to/file>`
- **Verification Commands Run:**
  - `<command>` — PASS / FAIL
- **Contract / Schema Requests for Orchestrator:**
  - <Any fields, tables, or ADRs needed in docs/contracts/*>
```

---

*(No reports submitted yet. Awaiting Agent C on `CMD-002`.)*
