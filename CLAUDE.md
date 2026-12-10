# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

WorkshopHub is an internal training-session registration system, used as the **baseline codebase for a 3-day AI-assisted software delivery training**. The app itself (browse/register for training sessions) is the teaching vehicle — trainees extend it workshop by workshop. Several features are intentionally left unimplemented, and a few vulnerabilities are intentionally seeded, as exercises. Keep this training context in mind: don't "complete" trainee exercises or "fix" seeded issues unless explicitly asked to in the current task.

## Commands

```bash
make setup          # pnpm install, generate Prisma client, push schema, seed DB (run once after clone)
make dev            # frontend (5173) + backend (3001) together, via `pnpm run dev` / concurrently
make test           # all tests (pnpm --filter @workshophub/api test)
make lint           # ESLint across app + api
make format-check   # Prettier check across app + api
make build          # build frontend then backend
make reset-db       # force-reset schema + reseed (use when DB state is broken)
make smoke-test     # curl-based checks against a running app (health, list, single, 404)
make security       # local Gitleaks + Trivy
make prod-up / prod-down / prod-logs   # docker-compose.prod.yml, port 8080
```

Running a single test or a subset directly (from `api/`):

```bash
cd api
pnpm exec jest tests/unit/trainingSessionService.test.ts
pnpm exec jest -t "returns 404"
pnpm run test:unit          # tests/unit only, no DB required
pnpm run test:integration   # tests/integration only, needs seeded DB
```

There is no root-level single-test shortcut — `make test` always runs the full API suite (the frontend has no test script yet).

Database/Prisma (from `api/`, or via `make`):

```bash
pnpm exec prisma generate        # regenerate client after schema.prisma changes
pnpm exec prisma db push         # apply schema.prisma to SQLite without a migration
pnpm exec prisma db seed         # re-run api/prisma/seed.ts
```

## Architecture

**pnpm workspace, two packages**, driven by a `Makefile` that wraps `pnpm --filter` calls — always prefer `make <target>` or the root `pnpm run <script>` over running `pnpm` inside `app/`/`api/` directly, so both packages stay in sync:

- `app/` — `@workshophub/app`: React 18 + TypeScript + Vite 5. Plain `fetch`-based data access (no router, no state library). Structure: `pages/` (route-level views) → `components/` (presentational) → `types/` (shared TS types mirroring API shapes).
- `api/` — `@workshophub/api`: Node 24 + Express + TypeScript, Prisma ORM over SQLite.
  - `src/app.ts` — Express app wiring: CORS, JSON body parsing, route mounting, and a catch-all that also serves `app/dist` as static files when present (so the API can serve the built frontend in prod) plus a global error handler.
  - `src/server.ts` — process entry point (binds `APP_PORT`).
  - `src/routes/` — thin HTTP layer; routes parse/validate request params and delegate to `services/`.
  - `src/services/` — Prisma query logic (e.g. `trainingSessionService.ts`). New business logic belongs here, not inline in routes.
  - `src/lib/prisma.ts` — shared `PrismaClient` singleton; use this import rather than constructing a new `PrismaClient` per file (the `admin.ts` route currently does the latter — don't copy that pattern for new routes).
  - `api/prisma/schema.prisma` — single `TrainingSession` model today; `api/prisma/seed.ts` populates sample data. Schema changes: edit `schema.prisma`, then `prisma generate` + `prisma db push` (no migration files are used in dev; the prod entrypoint also just runs `db push` on container start, so additive schema changes are picked up automatically on redeploy — see `docker-entrypoint.sh`).
  - `api/tests/unit/` — service-level tests, no DB required. `api/tests/integration/` — Supertest-based route tests against the real seeded SQLite DB. `api/tests/setup.ts` sets `DATABASE_URL`/`NODE_ENV=test` before any module loads (via Jest `setupFiles`).

**Request flow**: HTTP request → `routes/*.ts` (validation, status codes) → `services/*.ts` (Prisma queries) → `lib/prisma.ts` client → SQLite file at `DATABASE_URL`.

**Dev vs. prod are deliberately separated by port** (5173/3001 dev, 8080 combined prod) so both can run simultaneously without conflict. In prod, the Express server serves the built static frontend itself — there's no separate frontend server/container.

**CI**: both GitHub Actions (`.github/workflows/`) and an equivalent GitLab CI pipeline (`.gitlab-ci.yml`) exist side by side, kept in sync intentionally (`pr-check.yml` / `mr-check` stage run install → prisma generate/push/seed → test → lint → format). `build-and-prod` / the `build` stage only runs `make build` on push to `main` — it does not start a production container in CI. The `security` workflow runs Gitleaks and Trivy but both are currently disabled (`if: false`) as part of the workshop progression — trainees re-enable them in Workshop 8.

## Important: seeded issues and intentionally missing features

This codebase has deliberately planted problems used for later workshops. Do not silently fix or implement these unless the current task is specifically about them:

- **Trainee exercise features (not implemented by design)**: employee registration for a session, duplicate-registration prevention, waitlist when full, cancellation, waitlist promotion, organiser view of registrations, registration-deadline enforcement, notifications, audit logging. These are tracked as stories (e.g. WH-2, WH-3, WH-4, WH-8) — implement them only when a task asks for that specific story.
- **Seeded vulnerabilities** (used for a security-audit exercise in Workshop 8): `GET /api/training-sessions/search` uses `prisma.$queryRawUnsafe` with unsanitized string interpolation (SQL injection); the global error handler in `api/src/app.ts` always returns `stack`/`error.message` regardless of environment; `GET /api/admin/sessions` has no auth check. Leave these as-is unless a task explicitly targets security fixes.

## Conventions

- Always go through `make`/root `pnpm run` scripts rather than invoking `pnpm`/`jest`/`eslint` directly inside `app/` or `api/`, unless running a scoped single test.
- Husky runs on `pre-push` (test + lint) — expect pushes to fail CI-equivalent checks if these aren't passing locally first.
- `.env` is gitignored and copied from `.env.example` by `make setup`; `DATABASE_URL` is relative to `api/prisma/schema.prisma`, resolving to `api/database/workshophub.sqlite`.

## Team norms

- **No `any`** anywhere in `app/` or `api/` TypeScript — type params, return values, and external data (request bodies, Prisma results) explicitly instead.
- **No direct Prisma calls in `routes/`** — routes stay HTTP-only (parse params, call a `services/` function, map the result to a status code/response). All query logic lives in `src/services/`. (`admin.ts` currently violates this with an inline `PrismaClient` — don't extend that pattern; fix it if you touch that file.)
- All changes must pass `make test` and `make lint` before being considered done. Treat these as the completion bar for any task, not just a pre-push formality.

## MCP permissions

<!-- Placeholder: document which MCP servers (e.g. github, slack, rea) are approved for use in this repo, what scopes/tokens they run with, and any restrictions on which tools within them may be invoked autonomously vs. require confirmation. -->

## AGENT_BOUNDARY

<!-- Placeholder: define the boundary of what an agent may do autonomously in this repo (e.g. file/dir scope, allowed commands, git operations, deployment actions) versus what always requires explicit human approval. -->
