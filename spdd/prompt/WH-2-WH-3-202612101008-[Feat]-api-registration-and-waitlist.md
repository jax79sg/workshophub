# Employee Registration with Full-Session Waitlisting

## Requirements

Enable an employee to register for a training session and, when that session is at capacity, automatically join a waitlist instead of being turned away — so demand for popular sessions is captured and the organiser has a ranked list of employees to promote if a confirmed registrant later cancels.

## Entities

```mermaid
classDiagram
direction TB

class TrainingSession {
    +Int id
    +String title
    +String description
    +DateTime date
    +Int capacity
    +Int registered
    +String location
    +String deliveryMode
    +String status
    +DateTime createdAt
    +DateTime updatedAt
}

class Registration {
    +Int id
    +Int trainingSessionId
    +String name
    +String email
    +String status
    +DateTime createdAt
}

class RegisterRequestDTO {
    +String name
    +String email
}

class RegisteredResponseDTO {
    +Registration registration
    +TrainingSession session
}

class WaitlistedResponseDTO {
    +String status
    +Int position
    +Registration registration
}

TrainingSession "1" -- "many" Registration : has registrations for
RegisterRequestDTO --> Registration : creates
Registration --> RegisteredResponseDTO : maps to (status=confirmed)
Registration --> WaitlistedResponseDTO : maps to (status=waitlisted)
```

**Conservative design note**: `Registration.status` is a plain `String` field with a `"confirmed"` default — mirroring the existing `TrainingSession.status` convention already in the schema — not a Prisma native enum, since nothing else in this codebase uses one. `position` is never persisted; it is computed at response time from a count query. No new table is introduced for the waitlist — confirmed and waitlisted rows live in the same `Registration` table, distinguished only by `status`, per WH-3's own Data Model Hint.

## Approach

1. **API design**:
   - Keep the single existing endpoint `POST /api/training-sessions/:id/registrations` as the one entry point for both confirmed registration and waitlisting — the request shape (`{ name, email }`) does not change between the two outcomes; only the response status code and body shape differ.
   - Response contract: `201` + `{ registration, session }` when confirmed (unchanged from the current WH-2 implementation); `202` + `{ status: "waitlisted", position, registration }` when the session is full at request time.
   - `409` is removed as a response for "session full" — WH-3 supersedes that WH-2 behavior. `409` is simply never returned by this endpoint going forward; `400`/`404` validation is unchanged and layered underneath both outcomes.

2. **Technical implementation**:
   - Extend the existing `registerForSession` service function rather than introducing a parallel waitlist service — both outcomes share the same not-found/validation preconditions and the same atomic capacity-check primitive.
   - Reuse the existing atomic conditional `UPDATE training_sessions SET registered = registered + 1 WHERE id = ? AND registered < capacity` as the sole arbiter of "is there a confirmed spot right now." Its result (`affected === 1` vs `affected === 0`) decides the branch — no separate read-then-decide step is introduced, preserving the race-condition fix WH-2's notes already called for.
   - Error handling follows this codebase's existing pattern: no global exception-handler middleware exists or is introduced; each route handler keeps its own `try/catch` with `console.error` + typed JSON error response, exactly as `routes/training-sessions.ts` already does for every other route. Prisma errors bubble up to the route's existing `catch` block.

3. **Business logic**:
   - Core rule: `registered < capacity` (checked atomically) determines confirmed vs. waitlisted; a session that does not exist is checked only once that atomic update reports `affected === 0` (identical to current behavior).
   - Waitlist position is 1-indexed and counts only rows with `status = 'waitlisted'` for that session, ordered by `createdAt` — the newly created row is included in its own position count.
   - No duplicate-registration prevention, no waitlist size cap, no cancellation/promotion logic — all explicitly out of scope for WH-2/WH-3 and must not be added.

## Structure

### Inheritance Relationships
1. No new interfaces or class hierarchies are introduced — `RegistrationResult` remains a discriminated union type (TypeScript union, not a class hierarchy), extended with one new member.
2. No custom error/exception classes are introduced; this codebase expresses failure as typed result variants returned from services, not thrown exceptions, and that pattern is preserved.

### Dependencies
1. `routes/training-sessions.ts` calls `registrationService.registerForSession`.
2. `registrationService.ts` depends on the shared `lib/prisma.ts` singleton client — no new dependency is introduced.
3. `TrainingSessionCard.tsx` calls `fetch` directly against `POST /api/training-sessions/:id/registrations` (existing pattern, unchanged) and now must branch its local UI state on the response's `status` field in addition to `response.ok`.

### Layered Architecture
1. **Route layer** (`api/src/routes/training-sessions.ts`): parses `:id` and request body, maps `RegistrationResult.status` to an HTTP status code and response body. Adds one new `switch` case (`'waitlisted'` → 202) and removes the `'full'`/409 case.
2. **Service layer** (`api/src/services/registrationService.ts`): owns the capacity-check-then-branch logic and the waitlist-position computation. All Prisma queries for this feature live here, per this repo's "no direct Prisma calls in routes" convention.
3. **Data access layer**: Prisma Client via `lib/prisma.ts`, against the existing `training_sessions` and `registrations` SQLite tables.
4. **Frontend component layer** (`app/src/components/TrainingSessionCard.tsx`): renders the registration form when spots remain, and — new in this change — renders an actionable "Join Waitlist" form (not a static message) when the session is full, then renders a distinct "waitlisted" confirmation state after a 202 response.
5. **Exception handling**: no dedicated handler layer; each route retains its own inline `try/catch`, consistent with every existing route in `training-sessions.ts`.

## Operations

### Update Schema — `api/prisma/schema.prisma`
1. Responsibility: add the `status` column needed to distinguish confirmed from waitlisted registrations.
2. Attributes:
   - `status: String` with `@default("confirmed")` on the `Registration` model.
3. Constraints: do not add a Prisma `enum` type (no other model in this schema uses one); do not add a `position` column (computed, not stored); do not touch the `TrainingSession` model.
4. Follow-up: run `pnpm exec prisma generate` and `pnpm exec prisma db push` after the edit (per this repo's documented workflow — no migration files are used in dev).

### Update Service — `api/src/services/registrationService.ts`
1. Interface Definition: extend the `RegistrationResult` union with a new variant:
   ```ts
   | { status: 'waitlisted'; registration: Registration; position: number }
   ```
   Keep `'created'` and `'not_found'`; remove `'full'` entirely (no code path should be able to produce it anymore).
2. Core Method: `registerForSession(sessionId: number, name: string, email: string): Promise<RegistrationResult>`
   - Input Validation: unchanged — validation of `name`/`email` presence stays in the route layer, as today.
   - Business Logic:
     - Run the existing atomic `UPDATE training_sessions SET registered = registered + 1 WHERE id = ${sessionId} AND registered < capacity` via `$executeRaw`, unchanged.
     - If `affected === 1` (confirmed path): create the `Registration` with `status: 'confirmed'` (or rely on the schema default — pass it explicitly for clarity), fetch the updated session via `findUniqueOrThrow`, return `{ status: 'created', registration, session }` — unchanged from today's behavior.
     - If `affected === 0`: look up the session via `findUnique`.
       - If the session does not exist: return `{ status: 'not_found' }` — unchanged.
       - If the session exists (it's genuinely full): create the `Registration` with `status: 'waitlisted'`. Then count waitlisted rows for this session (`registration.count({ where: { trainingSessionId: sessionId, status: 'waitlisted' } })`) to determine `position` — since the just-created row is itself `waitlisted`, this count equals its 1-indexed position directly, with no off-by-one adjustment needed. Return `{ status: 'waitlisted', registration, position }`.
   - Exception Handling: no new handling introduced; Prisma errors propagate to the caller (the route's existing `try/catch`), as today.
3. Dependency Injection: none — continues to import the shared `prisma` singleton directly, matching every other service in this codebase.
4. Transaction Management: no explicit transaction wrapper is introduced. The atomic `UPDATE` is the sole concurrency-safety mechanism for the confirmed path (unchanged from today); the waitlist path's `create` + `count` is not safety-critical in the same way, since there is no capacity limit on the waitlist to race against — two concurrent waitlist joins may read slightly stale counts of each other, but each still gets a unique, correctly-ordered position because `count` is taken after that row's own `create` completes.

### Update Route — `api/src/routes/training-sessions.ts`
1. Responsibility: map the extended `RegistrationResult` to HTTP responses.
2. Methods: within the existing `router.post('/:id/registrations', ...)` handler, update the `switch (result.status)` block:
   - Remove the `case 'full':` branch (409) entirely.
   - Add `case 'waitlisted':` → `res.status(202).json({ status: 'waitlisted', position: result.position, registration: result.registration })`.
   - Keep `case 'not_found':` (404) and `case 'created':` (201, body unchanged) exactly as they are.
3. Constraints: do not introduce a new middleware or exception-handling layer; keep the existing inline `try/catch` wrapping the whole handler.

### Update Frontend Component — `app/src/components/TrainingSessionCard.tsx`
1. Responsibility: replace the current static "This session is full." message with an actionable waitlist join form, and add a distinct waitlisted-confirmation UI state.
2. Attributes/State:
   - Extend `RegistrationState` from `'idle' | 'submitting' | 'success' | 'error'` to include `'waitlisted'`.
3. Methods:
   - `handleSubmit`: after a successful (`response.ok`) call, branch on `body.status`:
     - `body.status === 'waitlisted'` → set `registrationState` to `'waitlisted'`, and retain `body.position` in local state for display.
     - otherwise (confirmed, i.e. 201) → existing `'success'` path, unchanged, still calls `onRegistered(session.id)` to bump the local `registered` count in `TrainingSessionsPage`.
     - Do **not** call `onRegistered` on the waitlisted path — a waitlist join must never increment the session's displayed `registered` count.
   - Render logic: when `isFull` is true, render the existing form (not a static paragraph) with its submit button labelled "Join Waitlist" instead of "Register"; on `registrationState === 'waitlisted'`, render a message such as "You're on the waitlist (position {position}). We'll notify you if a spot opens up." instead of the current unconditional "This session is full." paragraph.
4. Constraints: keep the same name/email fields and `required` validation already present; no new form fields are introduced (position is server-computed, never user-entered).

### Update Frontend Styling — `app/src/components/TrainingSessionCard.css`
1. Responsibility: style the new waitlisted confirmation message, following the existing pattern used for `.registration-success`.
2. Add a `.registration-waitlisted` class with styling consistent with the existing `.registration-success`/`.registration-error` treatment (same font sizing/spacing conventions already in this file) — exact color is a presentation choice, not a functional requirement; reuse the existing muted/neutral tone used elsewhere in the card rather than introducing a new palette entry.

### Update Tests — existing suites that assert the now-removed 409 behavior
1. `api/tests/integration/registrations.test.ts`: update "returns 409 when the session is full" to instead assert `202` with `response.body.status === 'waitlisted'` and `response.body.position === 1` for the first waitlisted registration against a capacity-1 session.
2. `api/tests/unit/registrationService.test.ts`: update "returns full when the session exists but has no capacity left" to mock the waitlisted path instead (`mockExecuteRaw` returns `0`, `mockFindUnique` returns the full session, `mockRegistrationCreate` returns a registration with `status: 'waitlisted'`, a new `registration.count` mock returns `1`) and assert `{ status: 'waitlisted', registration, position: 1 }`.
3. Add a new integration test: second registration against a capacity-1 session (after one confirmed registration) returns `202` with `position: 2`.
4. Add a new unit test: `registration.count` mocked to return `2` when a waitlisted registration is the second one queued, asserting `position: 2` is returned unchanged from the count (no off-by-one adjustment).

## Norms

1. **Service return pattern**: continue using discriminated-union result types (`{ status: '...' } & payload`) returned from service functions instead of throwing custom exceptions — this is the existing pattern in `registrationService.ts` and must be preserved, not replaced with a throw/catch exception model.
2. **Prisma access**: all Prisma queries for this feature stay inside `api/src/services/registrationService.ts`; routes never call `prisma` directly, per this repo's existing convention (already enforced everywhere except the known, intentionally-untouched `admin.ts` exception).
3. **No `any`**: all new/changed types (the extended `RegistrationResult` union, the frontend `RegistrationState` type, response body shapes) must be explicitly typed — no `any` anywhere in `app/` or `api/` TypeScript, per this repo's team norms.
4. **Error response shape**: unchanged — `{ error: string }` for 400/404 responses, matching every existing route in this file. No new generic/global error-response DTO is introduced for this feature.
5. **Logging**: route-level `console.error(...)` on unexpected failures, matching the existing pattern in every handler in `training-sessions.ts` — no new logging framework or structured logger is introduced.
6. **Frontend state naming**: extend the existing `RegistrationState` union type in place rather than introducing a second, parallel state variable for the waitlist flow.
7. **CSS naming**: follow the existing BEM-ish class convention already used in `TrainingSessionCard.css` (`.registration-success`, `.registration-error` → `.registration-waitlisted`).

## Safeguards

1. **Functional constraints**: the endpoint must return exactly one of `201` (confirmed), `202` (waitlisted), `400` (missing name/email), or `404` (session not found) — `409` must never be returned by this endpoint after this change ships.
2. **Concurrency constraint**: the atomic conditional `UPDATE ... WHERE registered < capacity` must remain the single source of truth for whether a confirmed spot exists; no code path may re-check capacity via a separate `SELECT` before deciding to create a confirmed registration, to avoid reintroducing the race condition WH-2's own notes identified.
3. **Data integrity constraint**: a waitlisted registration must never increment `TrainingSession.registered` — only the atomic `UPDATE`'s success path (which already guards this) may do so.
4. **Business rule constraint**: `position` returned in the API response must always equal the 1-indexed count of `status = 'waitlisted'` rows for that session at the moment the registration is created — it is never persisted and must never be user-supplied or client-computed.
5. **Backward-compatibility constraint**: the `201` confirmed-path response body shape (`{ registration, session }`) must remain unchanged; existing consumers of a successful confirmed registration must not need to change.
6. **Scope constraint**: this change must not implement duplicate-registration prevention, waitlist size limits, cancellation, promotion from waitlist, or email notification — all are explicitly out of scope per WH-2 and WH-3 and belong to WH-4/WH-5/WH-8.
7. **Test constraint**: `make test` and `make lint` must pass after this change, including the two existing tests that must be deliberately updated (not left failing) because WH-3 supersedes WH-2's 409 acceptance criterion for the full-session case.
8. **Type constraint**: no `any` type is introduced anywhere in the changed TypeScript files, per this repo's team norms.
9. **API constraint**: the request body contract (`{ name: string, email: string }`) is unchanged between the confirmed and waitlisted outcomes — the caller cannot and should not indicate which outcome they expect; the server alone decides based on current capacity.
