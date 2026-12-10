# Cancel Confirmed Registration

## Requirements

Enable an employee to cancel their own confirmed registration for a training session — releasing their seat, decrementing the session's registered count, and leaving a clean extension point for a later waitlist-promotion story to fill that seat.

## Entities

```mermaid
classDiagram
direction TB

class TrainingSession {
    +Int id
    +String title
    +Int capacity
    +Int registered
}

class Registration {
    +Int id
    +Int trainingSessionId
    +String name
    +String email
    +String status
    +DateTime createdAt
}

class CancelledResponseDTO {
    +String status
    +Registration registration
}

Registration "many" -- "1" TrainingSession : belongs to
Registration --> CancelledResponseDTO : maps to (status=cancelled)
```

**Conservative design note**: no schema change is required. `Registration.status` is already a plain `String` column (per the WH-2/WH-3 work); `"cancelled"` is simply a new value written to the existing column. No new table, no new column, no enum is introduced.

## Approach

1. **API design**:
   - Add `DELETE /api/training-sessions/:id/registrations/:registrationId` to the existing `training-sessions.ts` router, alongside the existing `POST /:id/registrations`.
   - Response contract: `200` + `{ status: "cancelled", registration }` on success; `404` + `{ error }` if the registration does not exist or does not belong to the session in the URL; `409` + `{ error }` if the registration is already cancelled.
   - Per this story's explicit scope: cancelling a `waitlisted` registration is **not** handled by this endpoint's success path — a waitlisted registration is treated as "not eligible to cancel via this operation" and surfaces as `409` (same status-mismatch family as "already cancelled"), since only a `confirmed → cancelled` transition is in scope. Waitlist withdrawal is a distinct, unaddressed capability left for a future story.

2. **Technical implementation**:
   - Add a new sibling function `cancelRegistration` to `registrationService.ts` (not folded into `registerForSession`) — cancellation is a structurally distinct operation (destroy vs. create) with its own discriminated-union result type.
   - Use two sequential atomic guarded statements, mirroring the existing atomic-increment pattern used by `registerForSession`:
     1. An atomic conditional status transition on the `Registration` row itself: `UPDATE registrations SET status = 'cancelled' WHERE id = ? AND trainingSessionId = ? AND status = 'confirmed'`, checked via its affected-row count.
     2. Only if that succeeds, an atomic conditional decrement on the session: `UPDATE training_sessions SET registered = registered - 1 WHERE id = ? AND registered > 0`.
   - No global exception-handler middleware is introduced; the new route handler keeps its own inline `try/catch` with `console.error` + typed JSON error response, exactly as every other route in this file does.

3. **Business logic**:
   - Core rule: a registration transitions `confirmed → cancelled` exactly once; the atomic `WHERE status = 'confirmed'` guard on the first statement is the sole arbiter of whether this is the first-ever cancel of this registration (no separate read-then-decide).
   - A registration ID that does not exist for the given session (either it doesn't exist at all, or it exists under a different `trainingSessionId`) is treated as `404` — the service looks up the registration scoped by both `id` and `trainingSessionId` together, never by `id` alone.
   - A registration that exists for the session but whose current status is anything other than `confirmed` (i.e., `waitlisted` or already `cancelled`) is treated as `409` — the status-transition guard naturally returns zero affected rows for both cases, and the service distinguishes them only for error-message clarity, not for differing HTTP status codes.
   - No promotion logic is implemented in this story. The service function returns its discriminated-union result and stops; the point immediately after a successful cancellation is the designated (commented) extension point where a future `promoteFromWaitlist(sessionId)` call belongs — no stub, no no-op call is added speculatively.
   - On the frontend, the registration ID returned by a successful `POST /:id/registrations` response must be captured into the card's existing component state (it is currently read and discarded) so a "Cancel Registration" button has something to act on. Per this story's resolved scope, this persistence is **session-lifetime only** (plain component state, not `localStorage`) — the Cancel button does not survive a page reload.

## Structure

### Inheritance Relationships
1. No new interfaces or class hierarchies — `cancelRegistration`'s result is a new discriminated union (TypeScript union, not a class hierarchy), structurally parallel to but independent from `RegistrationResult`.
2. No custom error/exception classes — this codebase expresses failure as typed result variants returned from services, and that pattern is preserved for cancellation.

### Dependencies
1. `routes/training-sessions.ts` calls `registrationService.cancelRegistration`, alongside its existing call to `registrationService.registerForSession`.
2. `registrationService.ts` continues to depend only on the shared `lib/prisma.ts` singleton client — no new dependency introduced.
3. `TrainingSessionCard.tsx` calls `fetch` with `method: 'DELETE'` against `/api/training-sessions/:id/registrations/:registrationId` (new call, same `fetch`-based pattern already used for the existing `POST`).

### Layered Architecture
1. **Route layer** (`api/src/routes/training-sessions.ts`): parses `:id` and `:registrationId`, maps `CancelResult.status` to an HTTP status code and response body. Adds one new `router.delete(...)` handler; does not modify the existing `POST` handler's logic.
2. **Service layer** (`api/src/services/registrationService.ts`): owns the two-statement atomic cancel-and-decrement logic. All Prisma queries for this feature live here, per this repo's "no direct Prisma calls in routes" convention.
3. **Data access layer**: Prisma Client via `lib/prisma.ts`, against the existing `training_sessions` and `registrations` SQLite tables — no schema migration needed.
4. **Frontend component layer** (`app/src/components/TrainingSessionCard.tsx`): after a successful confirmed registration, renders a "Cancel Registration" button; clicking it shows a browser `window.confirm` prompt, then calls the DELETE endpoint and renders a "cancelled" confirmation state on success.
5. **Exception handling**: no dedicated handler layer; the new route handler retains its own inline `try/catch`, consistent with every existing route in `training-sessions.ts`.

## Operations

### Update Service — `api/src/services/registrationService.ts`
1. Interface Definition: add a new exported result type:
   ```ts
   export type CancelResult =
     | { status: 'cancelled'; registration: Registration }
     | { status: 'not_found' }
     | { status: 'not_cancellable' }
   ```
2. Core Method: `cancelRegistration(sessionId: number, registrationId: number): Promise<CancelResult>`
   - Input Validation: none inside the service — `sessionId`/`registrationId` numeric parsing stays in the route layer, matching the existing pattern.
   - Business Logic:
     - Run an atomic conditional update: `UPDATE registrations SET status = 'cancelled' WHERE id = ${registrationId} AND trainingSessionId = ${sessionId} AND status = 'confirmed'` via `$executeRaw`.
     - If `affected === 0`: look up the registration via `findUnique({ where: { id: registrationId } })` to distinguish the reason (for error-message purposes only — both still map to the same HTTP status at the route layer per the Approach section):
       - If no registration exists, or it exists but its `trainingSessionId` does not match `sessionId`: return `{ status: 'not_found' }`.
       - Otherwise (it exists under this session but wasn't in `'confirmed'` status — i.e. `waitlisted` or already `cancelled`): return `{ status: 'not_cancellable' }`.
     - If `affected === 1`: run the atomic conditional decrement: `UPDATE training_sessions SET registered = registered - 1 WHERE id = ${sessionId} AND registered > 0` via `$executeRaw` (its result is not branched on — a `registered` count that is already 0 at this point indicates a pre-existing data inconsistency outside this story's scope, and the decrement is a best-effort no-op rather than a hard failure, since the registration's own cancellation has already succeeded and must not be rolled back for this reason).
     - Fetch the now-cancelled registration via `findUniqueOrThrow({ where: { id: registrationId } })` and return `{ status: 'cancelled', registration }`.
     - *(Extension point for WH-5, not implemented here)*: immediately after the successful decrement, this is where a future `promoteFromWaitlist(sessionId)` call belongs.
   - Exception Handling: no new handling introduced; Prisma errors propagate to the caller (the route's existing `try/catch`), as today.
3. Dependency Injection: none — imports the shared `prisma` singleton directly, matching `registerForSession` and every other service in this codebase.
4. Transaction Management: no explicit transaction wrapper. The first atomic `UPDATE` (status transition) is the sole concurrency-safety mechanism preventing a double-cancel; the second atomic `UPDATE` (counter decrement) only runs once the first has already succeeded, so it cannot itself be double-applied for the same registration.

### Update Route — `api/src/routes/training-sessions.ts`
1. Responsibility: add a new `DELETE /:id/registrations/:registrationId` handler, mapping `CancelResult` to HTTP responses.
2. Methods:
   ```ts
   router.delete('/:id/registrations/:registrationId', async (req: Request, res: Response) => {
     try {
       const id = parseInt(req.params.id, 10)
       const registrationId = parseInt(req.params.registrationId, 10)
       if (isNaN(id) || isNaN(registrationId)) {
         res.status(400).json({ error: 'Invalid session or registration ID' })
         return
       }

       const result = await cancelRegistration(id, registrationId)

       switch (result.status) {
         case 'not_found':
           res.status(404).json({ error: 'Registration not found' })
           return
         case 'not_cancellable':
           res.status(409).json({ error: 'Registration is already cancelled or not confirmed' })
           return
         case 'cancelled':
           res.status(200).json({ status: 'cancelled', registration: result.registration })
           return
       }
     } catch (error) {
       console.error('Error cancelling registration:', error)
       res.status(500).json({ error: 'Failed to cancel registration' })
     }
   })
   ```
3. Constraints: do not introduce a new middleware or exception-handling layer; keep the existing inline `try/catch` pattern; do not modify the existing `POST /:id/registrations` handler.

### Update Frontend Component — `app/src/components/TrainingSessionCard.tsx`
1. Responsibility: capture the confirmed registration's ID, and add a "Cancel Registration" affordance with a confirmation prompt and a cancelled confirmation state.
2. Attributes/State:
   - Extend `RegistrationState` from `'idle' | 'submitting' | 'success' | 'waitlisted' | 'error'` to include `'cancelling'` and `'cancelled'`.
   - Add a new state variable `const [registrationId, setRegistrationId] = useState<number | null>(null)`.
3. Methods:
   - `handleSubmit`: in the confirmed (non-waitlisted) success branch, additionally call `setRegistrationId(body.registration.id)` before `setRegistrationState('success')`.
   - New `handleCancel` function:
     - Show a confirmation prompt via `window.confirm(\`Are you sure you want to cancel your registration for ${session.title}?\`)`; if the user declines, do nothing.
     - If confirmed: set `registrationState` to `'cancelling'`, call `DELETE ${API_BASE}/api/training-sessions/${session.id}/registrations/${registrationId}`.
     - On a `200` response: set `registrationState` to `'cancelled'`, and call a new `onCancelled(session.id)` prop (mirroring the existing `onRegistered` prop) so the parent page can decrement its local `registered` count.
     - On a non-OK response (or a thrown network error): set `registrationState` back to `'success'` (not `'error'`) with the response's error message in the existing `errorMessage` state — deliberately staying in the "registered, cancel available" view rather than falling through to the `'error'` state, since that state renders the registration form again, which would incorrectly suggest the employee is no longer registered and would hide their Cancel button.
   - Render logic: in the `'success'` state (which also now covers a failed-cancel outcome, per above) and the `'cancelling'` state, render a "Cancel Registration" button beneath the existing success message (disabled while `registrationState === 'cancelling'`, label "Cancelling…" during that state), followed by `errorMessage` rendered inline (reusing the existing `.registration-error` class) if a prior cancel attempt failed; in the `'cancelled'` state, render "Your registration has been cancelled." instead of the success message, with no Cancel button and no form.
4. Constraints: the Cancel button and `registrationId` are scoped to this component instance's lifetime (plain `useState`, not `localStorage`) — they do not survive a page reload, per this story's resolved scope. No new form fields are introduced.

### Update Frontend Page — `app/src/pages/TrainingSessionsPage.tsx`
1. Responsibility: add a symmetric decrement callback, mirroring the existing `handleRegistered` increment callback.
2. Methods: add `handleCancelled(sessionId: number)` that maps over `sessions` and sets `registered: session.registered - 1` for the matching session id (structurally identical to `handleRegistered`, but subtracting instead of adding). Pass it to `TrainingSessionCard` as the new `onCancelled` prop.
3. Constraints: do not modify `handleRegistered` or any other existing behavior in this file.

### Update Frontend Styling — `app/src/components/TrainingSessionCard.css`
1. Responsibility: style the new "Cancel Registration" button and the "cancelled" confirmation message, following the existing conventions in this file.
2. Add a `.registration-cancel-button` class styled as a secondary/muted action (visually distinct from the primary blue `.registration-form button`, e.g. an outlined or neutral-background treatment) so it doesn't compete visually with the primary registration CTA elsewhere in the card. Add a `.registration-cancelled` class styled consistently with the existing `.registration-waitlisted` treatment (same font sizing/spacing, muted tone) rather than introducing a new color.

### Add Tests — new coverage for the cancel path
1. `api/tests/unit/registrationService.test.ts`: add a `describe('cancelRegistration', ...)` block with cases: (a) successful cancellation of a confirmed registration returns `{ status: 'cancelled', registration }` and decrements via the atomic update; (b) a registration ID that doesn't exist returns `{ status: 'not_found' }`; (c) a registration ID belonging to a different session returns `{ status: 'not_found' }`; (d) a registration already `cancelled` returns `{ status: 'not_cancellable' }`; (e) a `waitlisted` registration returns `{ status: 'not_cancellable' }`.
2. `api/tests/integration/registrations.test.ts`: add cases for the new `DELETE` endpoint: (a) cancelling a just-created confirmed registration returns `200` with `status: "cancelled"` and the session's `registered` count has decremented by 1; (b) cancelling a non-existent registration ID returns `404`; (c) cancelling the same registration twice returns `409` on the second call; (d) cancelling a registration ID that exists but belongs to a different session returns `404`.

## Norms

1. **Service return pattern**: `cancelRegistration` returns a discriminated-union result type, consistent with `registerForSession` — no thrown custom exceptions.
2. **Prisma access**: all Prisma queries for this feature stay inside `api/src/services/registrationService.ts`; the new route never calls `prisma` directly.
3. **No `any`**: the new `CancelResult` union, the extended `RegistrationState` type, and all new response/request shapes are explicitly typed.
4. **Error response shape**: unchanged — `{ error: string }` for 400/404/409 responses, matching every existing route in this file.
5. **Logging**: route-level `console.error(...)` on unexpected failures, matching the existing pattern in every handler in `training-sessions.ts`.
6. **Frontend state naming**: extend the existing `RegistrationState` union type in place (add `'cancelling'`/`'cancelled'`) rather than introducing a second, parallel state variable.
7. **CSS naming**: follow the existing BEM-ish class convention already used in `TrainingSessionCard.css` (`.registration-success`, `.registration-waitlisted` → `.registration-cancelled`; new `.registration-cancel-button`).
8. **Symmetry with existing callback pattern**: `onCancelled` on `TrainingSessionCard` and `handleCancelled` on `TrainingSessionsPage` mirror the existing `onRegistered`/`handleRegistered` pair exactly in shape and naming style.

## Safeguards

1. **Functional constraints**: the new endpoint must return exactly one of `200` (cancelled), `400` (invalid IDs), `404` (registration not found for this session), or `409` (not cancellable — already cancelled or not confirmed).
2. **Concurrency constraint**: the atomic conditional `UPDATE registrations SET status = 'cancelled' ... WHERE status = 'confirmed'` must remain the single source of truth for whether this is the first cancellation of a given registration; no code path may re-check status via a separate `SELECT` before deciding to transition, to avoid a double-cancel race symmetric to the one WH-2 already guarded against on the creation path.
3. **Data integrity constraint**: the session's `registered` counter must only be decremented once per successful cancellation, and only after the registration's own status transition has already succeeded — never the other way around, and never independently of a successful status transition.
4. **Non-negative counter constraint**: the decrement `UPDATE ... WHERE registered > 0` must never allow `registered` to go below zero; if it is already zero at decrement time (a pre-existing data inconsistency), the decrement is a silent no-op and does not fail or roll back the already-successful registration cancellation.
5. **Scope constraint**: this change must not implement waitlist promotion (WH-5), waitlist withdrawal/cancellation, organiser-initiated cancellation, or email notification (WH-8) — all explicitly out of scope. The only code addition related to WH-5 is a clearly marked, uncalled extension-point comment in the service function.
6. **Session-scoping constraint**: a registration ID must be looked up together with the session ID in the URL; a registration that exists but belongs to a different session must be treated identically to a nonexistent registration (`404`), never exposed or acted upon via the wrong session's URL.
7. **Backward-compatibility constraint**: the existing `POST /:id/registrations` endpoint's behavior, response shapes, and the existing `RegistrationResult`/`registerForSession` code are not modified by this change.
8. **Frontend persistence constraint**: the registration ID and Cancel affordance are held in plain component state only — no `localStorage`, `sessionStorage`, cookies, or URL state are introduced; the Cancel button does not need to, and must not be implemented to, survive a page reload.
9. **Test constraint**: `make test` and `make lint` must pass after this change, including new unit and integration coverage for every branch of `cancelRegistration` (cancelled, not_found via nonexistent id, not_found via wrong-session id, not_cancellable via already-cancelled, not_cancellable via waitlisted).
10. **Type constraint**: no `any` type is introduced anywhere in the changed TypeScript files.
11. **API constraint**: no authentication or authorization check is added to the new endpoint — per this story's explicit scope, the registration ID itself is the only identity check, and any caller who knows a valid registration ID for a session can cancel it.
