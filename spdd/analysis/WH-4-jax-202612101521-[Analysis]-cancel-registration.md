# SPDD Analysis: Cancel Registration (WH-4-jax)

## Original Business Requirement

### WH-4-jax — https://github.com/dsta-tw-agentic/workshophub/issues/210

**Type:** Story
**Status:** To Do
**Priority:** Medium

**Context**
An employee may need to cancel their confirmed registration. This frees up a seat that can be offered to the first person on the waitlist (WH-5). Cancellation should update the registered count and trigger waitlist promotion.

This is a **trainee exercise story**. It is not implemented in the baseline template.

**Description**
As a registered employee, I want to cancel my registration so that I can release my place for someone else.

The employee cancels using their registration ID. The system marks the registration as cancelled, decrements the registered count, and shows the updated state in the UI.

**Acceptance Criteria**

User interactions:
- A "Cancel Registration" button is visible on the session card or registration confirmation page for an employee who has a confirmed registration
- Clicking "Cancel" shows a confirmation prompt: "Are you sure you want to cancel your registration for [Session Title]?"
- After confirming, the page shows a success message: "Your registration has been cancelled"
- The session card updates to reflect the new registered/capacity count (e.g., "11 / 20 registered (9 spots left)")
- If the employee has already cancelled, the Cancel button is not shown (or is disabled with label "Cancelled")

API behaviour:
- DELETE /api/training-sessions/:id/registrations/:registrationId returns HTTP 200 with { status: "cancelled" }
- On cancellation, the registration status changes to cancelled in the database
- On cancellation, the session's registered count decrements by 1
- Returns HTTP 404 if the registration does not exist
- Returns HTTP 409 if the registration is already cancelled
- After cancellation, waitlist promotion (WH-5) is triggered

**Out of Scope**
- Email confirmation of cancellation (WH-8)
- Cancellation by organiser
- Authentication — the registration ID serves as the identity token for training simplicity

**Suggested Tests**
- DELETE /api/.../registrations/1 → 200, status "cancelled"
- DELETE /api/.../registrations/999 → 404
- DELETE already-cancelled registration → 409
- registered count decrements after cancellation
- Waitlist promotion triggered after cancellation

## Domain Concept Identification

#### Existing Concepts (from codebase)

- **TrainingSession**: the bookable unit (`api/prisma/schema.prisma`), with a denormalized `registered` counter that is the single source of truth for capacity accounting. Served via `trainingSessionService.ts` and `routes/training-sessions.ts`. Cancellation must decrement this counter using the same discipline the existing registration path uses when incrementing it.
- **Registration**: already has a `status: String @default("confirmed")` field, introduced in the prior WH-2/WH-3 work, with values currently produced by the code limited to `"confirmed"` and `"waitlisted"`. WH-4-jax's own body text says "the registration status changes to cancelled" — `cancelled` was anticipated as a future value by the earlier WH-3 Data Model Hint (per `spdd/analysis/WH-2-WH-3-...md`) but no code path produces or consumes it yet. This is the central existing concept this story extends.
- **registerForSession() / registrationService.ts**: currently the only business-logic owner of `Registration` state transitions (create-as-confirmed, create-as-waitlisted). This is the natural home for a new "cancel" operation, per this repo's "no direct Prisma calls in routes" convention.
- **`POST /:id/registrations` route handler**: the existing registration endpoint in `api/src/routes/training-sessions.ts`, which this story's new `DELETE /:id/registrations/:registrationId` route sits directly alongside in the same router file.
- **TrainingSessionCard.tsx (frontend)**: currently shows a registration form, then an ephemeral `'success'` or `'waitlisted'` UI state held only in React component state (`useState`). Critically, **the registration ID returned by the server (`body.registration.id`) is read into the response but never stored anywhere** — not in component state, not in `localStorage`, not in a URL, nothing. This is a genuine gap this story must address, not an existing concept it can build on.

#### New Concepts Required

- **Registration.status = "cancelled"**: a new valid value for the existing `status` field — no schema change needed (the column is already a plain `String`), but a new state transition (`confirmed → cancelled`) must be implemented. Per WH-4-jax's AC, only a *confirmed* registration can be cancelled this way (the Suggested Tests and ACs talk about "registered count decrements," implying this path acts on confirmed registrations specifically — cancelling a waitlisted registration is a related-but-distinct case not explicitly covered, see Risk & Gap Analysis below).
- **Registration identity persistence (client-side)**: WH-4-jax's own Out of Scope note says "the registration ID serves as the identity token for training simplicity" — meaning the frontend needs *some* way to remember "this browser registered with registration ID N" across the success state, so a Cancel button can later target that specific registration. This concept does not exist anywhere in the current frontend and must be introduced (e.g., persisting the registration ID returned by the POST response, most simply in component state kept alive as long as the card is mounted, or in `localStorage` keyed by session id if it must survive a page reload — the requirement doesn't specify which).
- **Waitlist promotion trigger (hook point only, not the promotion logic itself)**: WH-4-jax's AC says "After cancellation, waitlist promotion (WH-5) is triggered" — WH-5 is explicitly a separate story and its promotion logic is out of scope here, but WH-4-jax's own cancellation operation must leave a well-defined extension point (e.g., a clear place in `registerForSession`'s sibling cancel function where WH-5 can later hook in) rather than architecting cancellation in a way that makes promotion awkward to bolt on later.

#### Key Business Rules

- **Cancelling a confirmed registration must decrement `TrainingSession.registered`** symmetrically to how creating one increments it — using the same atomic-update discipline the existing `registerForSession` uses for the increment, to avoid reintroducing a race condition on the decrement side.
- **A registration can only be cancelled once**: the 409 "already cancelled" AC means the cancel operation must check current `status` before transitioning, and this check-then-transition must itself be race-safe (two concurrent cancel requests for the same registration ID must not both succeed and double-decrement `registered`).
- **No authentication boundary**: per the story's own Out of Scope, "the registration ID serves as the identity token" — meaning *anyone* who knows a registration ID (not just the employee who created it) can cancel it via this endpoint. This is an explicit, accepted simplification for the training exercise, not an oversight to "fix."
- **Cancellation is scoped to a specific session + registration pair**: the route is `DELETE /api/training-sessions/:id/registrations/:registrationId`, implying the registration must belong to the session in the URL — a registration ID that exists but belongs to a *different* session is a new, unaddressed edge case (see Risk & Gap Analysis).

## Strategic Approach

#### Solution Direction

Extend the same vertical slice already established by WH-2/WH-3: add a `DELETE /:id/registrations/:registrationId` route in the existing `api/src/routes/training-sessions.ts` router, delegate the actual state transition to a new function in `registrationService.ts` (sibling to `registerForSession`, not folded into it — cancellation is a distinct operation with a distinct result shape), and extend `TrainingSessionCard.tsx` to track its own confirmed registration's ID after a successful POST so a Cancel button has something to act on. This keeps the "no direct Prisma in routes," "service owns Prisma queries," and "discriminated-union service results" conventions from the WH-2/WH-3 REASONS Canvas fully intact, since this story is structurally the same shape of change applied to the opposite direction (decrement instead of increment).

#### Key Design Decisions

- **Does cancellation need the same atomic-SQL discipline as registration's capacity check?** → Yes. Recommendation: decrement `registered` via a conditional atomic `UPDATE training_sessions SET registered = registered - 1 WHERE id = ? AND registered > 0` (mirroring the existing `WHERE registered < capacity` guard pattern), combined with an atomic status-transition guard on the `Registration` row itself (e.g. `UPDATE registrations SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'`, checking affected-row count) to make the 409 "already cancelled" check itself race-safe, rather than doing a separate `findUnique` read followed by a non-atomic `update`. Trade-off: this requires two atomic statements instead of one (registration-status transition + session-counter decrement), versus WH-2/WH-3's single atomic statement; recommendation is to accept this, since they guard genuinely independent invariants (one row can't be cancelled twice; the counter can't go negative), and trying to collapse them into one raw SQL statement would couple two tables' invariants into a single hand-rolled query that's harder to reason about than it's worth for this codebase's scale.
- **Where does the client persist the registration ID so a Cancel button can appear?** → Recommendation: extend `TrainingSessionCard.tsx`'s existing component state (it already holds `registrationState`, `waitlistPosition`, etc. as `useState`) to also hold the confirmed registration's `id` from the POST response, and render the Cancel button only in that `'success'` state, scoped to this component instance's lifetime. Trade-off: this means the Cancel button only persists for as long as the card remains mounted (e.g., disappears on page reload) — a `localStorage`-backed alternative would survive reloads, but the requirement text doesn't ask for reload-survival, and introducing persistent client storage is a larger architectural decision (new localStorage key scheme, hydration logic) that the story's Suggested Tests don't exercise. Recommendation: start with component state; flag reload-survival as an explicit open question for the user rather than silently deciding it (see Risk & Gap Analysis).
- **Does the waitlist-promotion trigger point need any code in this story, or is it purely a comment/seam?** → Recommendation: implement cancellation as a self-contained operation that returns a discriminated-union result (e.g., `{ status: 'cancelled'; registration: Registration }` / `{ status: 'not_found' }` / `{ status: 'already_cancelled' }`), and leave the actual promotion call as an explicit, clearly-marked extension point in the service function (not a vague inline comment, but a structurally obvious place — e.g., the point immediately after a successful cancellation where WH-5 would call a yet-to-exist `promoteFromWaitlist(sessionId)`). Do not implement any stub/no-op promotion logic now — that would be speculative code for a story explicitly out of scope here, which this repo's own conventions (and the general principle of not building for hypothetical future requirements) argue against. Recommendation: no promotion logic, just a service function shaped so WH-5 can be added without restructuring WH-4-jax's cancellation path.
- **Should cancelling a waitlisted registration use the same endpoint/logic?** → The story's ACs and body text only discuss cancelling a *confirmed* registration (talks about decrementing `registered`, not the waitlist count). Recommendation: the cancel operation should still locate the registration regardless of its current status (so a 404-vs-409 distinction can be made correctly), but only a `status = 'confirmed'` registration transitions successfully via *this* story's logic; a `waitlisted` registration being "cancelled" is a related but materially different operation (it would need to decrement the waitlist count/renumber remaining positions, not the session's `registered` field) that isn't covered by WH-4-jax's ACs at all — flagging this as an ambiguity rather than silently extending scope.

#### Alternatives Considered

- **Folding cancellation into `registerForSession` as another branch of the existing function**: rejected — that function's name and existing three-way result type (`created | waitlisted | not_found`) are specifically about the *creation* flow; conflating cancellation into it would make the function do two conceptually separate things (create vs. destroy) and bloat its result union unnecessarily. A sibling function is more consistent with single-responsibility already observed in this codebase's services.
- **Persisting registration identity via `localStorage` from the start**: rejected for this pass — adds a non-trivial amount of new frontend infrastructure (storage keying, hydration on mount, handling multiple sessions' registrations) that nothing in WH-4-jax's ACs or Suggested Tests actually requires; component-level state is the minimal solution that satisfies every stated AC.
- **Doing the capacity-decrement and status-transition as a single combined raw-SQL statement (joining both tables)**: rejected — SQLite's `UPDATE ... FROM` join-update semantics are less universally straightforward than two sequential guarded statements, and this codebase doesn't currently use any multi-table raw SQL; two atomic single-table statements is more consistent with the existing style and easier to reason about for a training-exercise codebase.

## Risk & Gap Analysis

#### Requirement Ambiguities

- **"Confirmation prompt" and "success message" are UI-layer requirements with no backend equivalent** — the ACs describe `window.confirm`-style browser interaction ("Are you sure you want to cancel...") which is a frontend-only concern; the DELETE endpoint itself has no notion of a confirmation step. This needs to be understood as two separate layers (API: unconditional DELETE; frontend: gate the DELETE call behind a confirm dialog) rather than something the API needs to model.
- **Does the Cancel button need to survive a page reload?** As identified in Strategic Approach, the story doesn't say. If an employee registers, then closes and reopens the browser tab, should they still see a "Cancel Registration" option? The current frontend has no mechanism for this at all (registration state is pure `useState`), and the story's Suggested Tests don't test for it — but the AC "A 'Cancel Registration' button is visible... for an employee who has a confirmed registration" phrased generally *could* imply persistence across visits. This is the single most consequential ambiguity in this story and should be confirmed with the user before implementation.
- **Cancelling a waitlisted (not confirmed) registration**: the story's title and most ACs are framed around confirmed registrations specifically, but a "Cancel Registration" affordance *could* reasonably also apply to someone on the waitlist who wants to withdraw. The body text's `/api/.../registrations/:registrationId` DELETE doesn't restrict by status in its described behavior, yet the ACs only describe the confirmed-registration decrement effect. This should be clarified: does WH-4-jax cover withdrawing from a waitlist too, or is that entirely out of scope pending a future story?

#### Edge Cases

- **Registration ID belongs to a different session than the one in the URL**: `DELETE /api/training-sessions/:id/registrations/:registrationId` takes both a session id and a registration id — if the registration exists but under a *different* session, the story's ACs don't specify whether this is a 404 (registration not found *for this session*) or some other response. The existing `registerForSession` pattern treats "not found" uniformly; cancellation should likely do the same (treat a registration not belonging to the given session as 404), but this needs confirming.
- **Concurrent double-cancel of the same registration**: two near-simultaneous DELETE requests for the same registration ID — only one should succeed (200) and the other should get 409, not both succeeding and double-decrementing `registered`. This directly parallels the race condition WH-2's own notes already flagged for registration creation, and the same atomic-guard discipline must be applied symmetrically here.
- **Cancelling a registration when the session's `registered` count is already somehow 0** (e.g., due to prior data inconsistency) — the proposed atomic guard `WHERE registered > 0` would cause the decrement to silently fail (`affected === 0`) even though the registration's own status transition succeeded; this inconsistency case isn't addressed by the story and should be a noted technical risk rather than silently handled by, e.g., clamping to zero.
- **Session no longer exists but the registration row does** (orphaned registration, no cascading delete is in place per the schema) — not addressed by the story; existing `getSessionById`/`registerForSession` patterns don't define this either, so this is inherited ambiguity, not new.

#### Technical Risks

- **Reintroducing a registration/counter race condition symmetric to the one WH-2 already fixed**: the single highest-priority technical risk. The cancellation path must not do a non-atomic "read registration, check status, write cancelled, then separately decrement session.registered" sequence — each of those steps needs the same atomic-guard treatment the confirmed-registration creation path already uses, or two concurrent cancellations (or a cancel racing a new registration) could corrupt the `registered` counter.
- **Frontend state-loss between registering and cancelling**: since there is currently no persistence of the registration ID anywhere in the frontend, implementing the Cancel button naively (e.g., not capturing `body.registration.id` from the POST response at all) would make this story's primary UI requirement silently impossible to satisfy — this is not a hypothetical risk but a concrete gap in the current `TrainingSessionCard.tsx` that must be explicitly fixed as part of this story's scope, not assumed to already work.
- **No authentication means the 409/404 semantics are the only real guardrails**: since "the registration ID serves as the identity token," any client that knows or guesses a registration ID can cancel it. This is explicitly accepted scope per the story, but worth flagging as inherited risk, not something this story should attempt to mitigate.

#### Acceptance Criteria Coverage

| AC# | Description | Addressable? | Gaps/Notes |
|-----|-------------|--------------|------------|
| WH-4.1 | "Cancel Registration" button visible for an employee with a confirmed registration | Partial | Requires the frontend to first capture and retain the registration ID from the POST response — does not exist today. Reload-survival ambiguity noted above affects how fully this can be satisfied. |
| WH-4.2 | Clicking Cancel shows a confirmation prompt | Yes | Pure frontend concern (e.g. `window.confirm` or a custom modal), independent of backend design. |
| WH-4.3 | Success message "Your registration has been cancelled" shown after confirming | Yes | New frontend UI state, analogous to existing `'success'`/`'waitlisted'` states. |
| WH-4.4 | Session card updates to reflect new registered/capacity count | Yes | Mirrors the existing `onRegistered` callback pattern used for increments in `TrainingSessionsPage.tsx`; needs a symmetric decrement callback. |
| WH-4.5 | Cancel button hidden/disabled if already cancelled | Yes | Addressable once the frontend tracks cancellation state locally after a successful DELETE response. |
| WH-4.6 | DELETE .../registrations/:id returns 200 with `{ status: "cancelled" }` | Yes | New route + service function, directly analogous to the existing POST handler's structure. |
| WH-4.7 | Registration status changes to `cancelled` in DB | Yes | `status` column already exists and accepts arbitrary string values; just a new value and a new atomic transition. |
| WH-4.8 | Session's registered count decrements by 1 | Yes | Requires the atomic-decrement guard discussed in Strategic Approach. |
| WH-4.9 | Returns 404 if registration does not exist | Yes | Straightforward `findUnique`-style existence check, mirroring `registerForSession`'s not-found handling. |
| WH-4.10 | Returns 409 if registration is already cancelled | Yes, pending race-safety | Needs the atomic status-transition guard (not a naive read-then-write) to be correct under concurrency, per Technical Risks above. |
| WH-4.11 | After cancellation, waitlist promotion (WH-5) is triggered | Partial — by design | WH-5's actual promotion logic is explicitly out of scope; this story is only responsible for leaving a clean extension point, not performing promotion. Full "triggering" cannot be verified end-to-end until WH-5 exists. |
