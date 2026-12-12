# REA OEA — Repository Map

> **Rule:** Keep this file under ~80 lines. Update it whenever a new package, app, contract, or major directory is added so incoming agents can orient in one read.

```text
REA OEA/
├── AGENTS.md                       # Canonical multi-agent rules (source of truth)
├── CLAUDE.md -> AGENTS.md          # Symlink for Claude Code
├── GEMINI.md -> AGENTS.md          # Symlink for Gemini CLI
├── .cursor/rules/00-harness.mdc    # Cursor alwaysApply shim
├── .windsurfrules                  # Windsurf shim
├── .gitignore                      # Ignores refs/, build artifacts, .env
│
├── docs/
│   ├── STATUS.md                   # Live phase & module status board
│   ├── HANDOFF.md                  # Append-only session handoff log (read last 2)
│   ├── ADR.md                      # Architecture Decision Records
│   ├── REPO_MAP.md                 # This file
│   ├── REA_OEA_BLUEPRINT.md        # [Phase 1] Master index & cross-cutting invariants
│   ├── specs/                      # [Phase 1] 6 sliced subsystem specifications
│   │   ├── 01-telemetry-ingestion.md
│   │   ├── 02-dual-engine-storage.md
│   │   ├── 03-async-queue-pipeline.md
│   │   ├── 04-evaluation-engine.md
│   │   ├── 05-prompt-playground.md
│   │   └── 06-frontend-api.md
│   ├── contracts/                  # [Phase 1] Machine-checkable DDLs & golden fixtures
│   ├── fixtures/                   # [Phase 1/2] Realistic seed data & eval fixtures (Agent E)
│   ├── tasks/                      # [Phase 2] Scoped single-session task packets (M0–M6)
│   └── comms/                      # Parallel agent bus (COMMANDS.md, REPORTS.md, REPORTS_C/D/E.md)
│
├── prompts/                        # Saved Phase 1 & Phase 2 prompts
├── refs/                           # [Local only, git-ignored] phoenix, langfuse, opik
│
├── apps/                           # [Phase 2: M0+] web (Next.js), worker (OTLP + BullMQ)
└── packages/                       # [Phase 2: M0+] shared, sdk-ts, sdk-python
```
