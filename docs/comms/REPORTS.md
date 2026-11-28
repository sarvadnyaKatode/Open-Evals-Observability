# Builder → Orchestrator Report Bus (`docs/comms/REPORTS.md`)

> **Write Lock:** EXCLUSIVE to Agent B (Parallel Builder). Orchestrator must NEVER edit this file.  
> **Protocol:** Append one structured report per ticket below.

---

## Report Template

```markdown
## REPORT — CMD-XXX
- **Status:** `IN_PROGRESS` | `DONE` | `BLOCKED`
- **Timestamp:** YYYY-MM-DD HH:MM
- **Agent:** <Claude Code | Cursor | Windsurf>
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

*(No reports submitted yet. Awaiting Agent B on `CMD-001`.)*
