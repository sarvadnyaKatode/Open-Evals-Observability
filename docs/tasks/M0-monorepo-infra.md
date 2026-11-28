# Task Packet M0: Monorepo, Docker Compose & Shared Tooling

**Status:** `Pending`  
**Prerequisites:** Phase 1 complete (`docs/REA_OEA_BLUEPRINT.md`, `docs/specs/*`, `docs/contracts/*`)

---

## Read Only These Files First
- `AGENTS.md`
- `docs/REA_OEA_BLUEPRINT.md`
- `docs/specs/02-dual-engine-storage.md`

## In Scope
- Initialize Turborepo + `pnpm` workspace (`apps/web`, `apps/worker`, `packages/shared`, `packages/sdk-ts`, `packages/sdk-python`).
- Configure root `tsconfig.base.json` (`strict: true`), ESLint/Prettier, Vitest, and turbo pipelines (`build`, `dev`, `lint`, `typecheck`, `test`).
- Create `docker-compose.yml` and `.env.example` booting PostgreSQL, ClickHouse, Redis, and MinIO locally with healthchecks and zero external cloud dependencies.
- Add lightweight package-local `AGENTS.md` files for `apps/web/`, `apps/worker/`, and `packages/shared/`.

## Out of Scope
- Do **not** implement application business logic, UI views, or OTLP parsing yet.

## Acceptance Gate
- `docker compose up -d` boots Postgres, ClickHouse, Redis, and MinIO to healthy state.
- `pnpm typecheck` and `pnpm lint` pass with zero errors.
- Update `docs/REPO_MAP.md`, `docs/STATUS.md`, and append to `docs/HANDOFF.md`.
