# SPDD Analysis: Employee Registration and Waitlist (WH-2 + WH-3)

## Original Business Requirement

### WH-2 — https://github.com/dsta-tw-agentic/workshophub/issues/117

**Type:** Story
**Status:** In Progress
**Priority:** Medium

**Context**
Employees can currently browse training sessions (WH-1). The next step is allowing them to register. Registration is the core transactional action of WorkshopHub — it increments the registered count on a session and records the employee's details.

This is a **trainee exercise story**. It is not implemented in the baseline template.

**Description**
As an employee, I want to register for an available training session so that I can secure my place before it fills up.

An employee submits their name and email to register. The system confirms the registration and shows the updated capacity. If the session is full, the employee cannot register (see WH-3 for the waitlist).

**Acceptance Criteria**
- A register button or form is visible on each session card (or session detail page)
- The employee provides their name and email to register
- On success, the registered count increments by 1
- On success, a confirmation message is shown to the employee
- If registered >= capacity, the register button is disabled or hidden
- POST /api/training-sessions/:id/registrations accepts { name, email } and returns HTTP 201 with registration details
- Returns HTTP 400 if required fields are missing
- Returns HTTP 409 if the session is full (see WH-3 for waitlist)
- Returns HTTP 404 if the session does not exist

**Out of Scope**
- Duplicate registration prevention
- Waitlist behaviour when full (WH-3)
- Cancellation (WH-4)
- Email notification (WH-8)
- Authentication or SSO

**Suggested Tests**
- POST /api/training-sessions/1/registrations { name, email } → 201
- POST /api/training-sessions/1/registrations {} → 400, missing fields
- POST /api/training-sessions/999/registrations → 404
- POST when session is full → 409
- registered count increments after successful registration

**Notes**
The Registration model will need to be added to the Prisma schema. Consider whether registered count is stored on the session row or computed from the registrations table.

Need to consider the race condition when creating a registration and incrementing the count.

---

### WH-3 — https://github.com/dsta-tw-agentic/workshophub/issues/118

**Type:** Story
**Status:** To Do
**Priority:** Medium

**Context**
After WH-2 is implemented, a session can fill up. When a session reaches capacity, subsequent employees who want to attend should be placed on a waitlist rather than being turned away. This ensures demand is captured and can be fulfilled if a registered employee cancels (WH-4 → WH-5).

This is a **trainee exercise story**. It is not implemented in the baseline template.

**Description**
As an employee, I want to join a waitlist for a full training session so that I can attend if a place becomes available.

When a session is full, an employee can join the waitlist. The system records their position and informs them they are waitlisted, not confirmed.

**Acceptance Criteria**
- When registered >= capacity, new registrations are added to the waitlist
- The waitlisted employee sees a message confirming they are waitlisted (not confirmed)
- The session card shows a "Join Waitlist" option when the session is full
- POST /api/training-sessions/:id/registrations returns HTTP 202 with { status: "waitlisted", position: N } when full
- Waitlisted registrations have status waitlisted in the database
- Confirmed registrations have status confirmed

**Out of Scope**
- Promotion from waitlist (WH-5)
- Cancellation (WH-4)
- Email notification (WH-8)
- Maximum waitlist size

**Suggested Tests**
- POST when session is full → 202 with status: "waitlisted"
- POST when session has space → 201 with status: "confirmed"
- Waitlisted count is tracked separately from registered count
- Position in waitlist is correct (1st, 2nd, etc.)

**Data Model Hint**
The Registration model should include a status field: confirmed | waitlisted | cancelled.

## Domain Concept Identification

#### Existing Concepts (from codebase)

- **TrainingSession**: the bookable unit (title, date, capacity, `registered` counter, location, deliveryMode, status). Lives in `api/prisma/schema.prisma`, served via `trainingSessionService.ts` and `routes/training-sessions.ts`. The `registered` field is a denormalized counter, not derived from a count query — WH-2's partial implementation treats it as the single source of truth for "is this session full."
- **Registration** (partially implemented on this branch): a join-like record of one employee's registration against one `TrainingSession` (`trainingSessionId`, `name`, `email`, `createdAt`). Currently has **no `status` field** — every row is implicitly "confirmed." Created by `registerForSession()` in `api/src/services/registrationService.ts`.
- **TrainingSessionCard** (frontend): presentational component that already renders capacity, a "Full" badge, and — on this branch — an inline registration form with idle/submitting/success/error states. `isFull` is computed client-side as `registered >= capacity` and currently just shows "This session is full." with no waitlist affordance.
- **registered count** (on `TrainingSession`): incremented today via a single conditional `UPDATE ... SET registered = registered + 1 WHERE id = ? AND registered < capacity` guard inside `registerForSession`, specifically to close the race condition WH-2's own notes call out. This atomic-update pattern is the one non-obvious architectural decision already made on this branch and is load-bearing for WH-3's design.

#### New Concepts Required

- **Registration.status** (WH-3): an enum-like field (`confirmed | waitlisted | cancelled`) that does not exist yet. Introducing it changes what a `Registration` row *means* — today every row is an implicit confirmed registration; after WH-3, `Registration` becomes a record that can represent three different employee states against one session.
- **Waitlist position**: a derived/conceptual ordering of waitlisted registrations for a given session (1st, 2nd, …), used only for the API response (`{ status: "waitlisted", position: N }`) and the "Join Waitlist" UI copy. WH-3 doesn't ask for a stored `position` column — it's explicitly computable (e.g., ordinal among `waitlisted` rows for that session, ordered by `createdAt`).
- **waitlisted count**: WH-3's suggested tests call for "waitlisted count is tracked separately from registered count." This is a new conceptual counter, distinct from `TrainingSession.registered`. It is not in the current schema and its storage strategy (column vs. computed) is an open strategic decision below.

#### Key Business Rules

- **Capacity closes confirmed registration, not registration itself** (WH-2 + WH-3 together): `registered >= capacity` no longer means "reject the request" — it means "route to waitlist instead." WH-2's 409 "full" response becomes, after WH-3 lands, a 202 "waitlisted" response. These two stories are not independent; WH-3 structurally overrides one of WH-2's own acceptance criteria.
- **`registered` only counts confirmed registrations**: the atomic increment guard (`registered < capacity`) must continue to gate only the confirmed path. Waitlist joins must never increment `registered`, or capacity accounting breaks.
- **No duplicate-registration prevention** (explicit in both stories' Out of Scope): the same email can register multiple times, confirmed or waitlisted, in this pair of stories. This is a known, intentional gap, not an oversight.
- **Waitlisting still requires a valid, existing session**: WH-3 is additive to WH-2's 404/400 validation — a waitlist join request against a nonexistent session must still 404, and missing name/email must still 400.
- **Position is relative to the waitlist only**, not the full capacity — "1st on the waitlist" means first among `waitlisted` rows, independent of how many are already confirmed.

## Strategic Approach

#### Solution Direction

Both stories extend the same vertical slice already under construction on this branch: `routes/training-sessions.ts` → `registrationService.ts` → Prisma → `training_sessions` / `registrations` tables → `TrainingSessionCard.tsx`. WH-3 does not introduce a new layer or a new API surface — it changes the *behavior* of the single existing endpoint (`POST /:id/registrations`) and the *shape* of the `Registration` row, consistent with the "no direct Prisma calls in routes" and "query logic lives in services" conventions already followed by the existing code.

Recommended sequencing: finish WH-2 first as currently scoped (confirmed-only, 409 on full), then layer WH-3's status field and waitlist branch into `registerForSession` as a second pass, since WH-3 explicitly depends on WH-2 ("After WH-2 is implemented…") and its data-model hint is additive to the registration row, not a schema overhaul.

#### Key Design Decisions

- **Where does `status` live, and how does the atomic-capacity-check interact with it?** → Add `status: String @default("confirmed")` to `Registration` (mirroring the existing string-enum style already used for `TrainingSession.status`, rather than introducing a Prisma native enum, which nothing else in this schema uses). Recommendation: keep the existing raw-SQL conditional `UPDATE` as the capacity gate; branch on its result (`affected === 0` → session exists but full → create a `waitlisted` registration instead of returning early) rather than reshaping that proven race-condition fix.
- **How is waitlist position computed?** → Compute at read/response time via `prisma.registration.count({ where: { trainingSessionId, status: 'waitlisted', createdAt: { lte: thisRegistration.createdAt } } })` (or count-then-add-one before create, inside the same flow) rather than storing a `position` column. Trade-off: storing `position` would need renumbering on every promotion/cancellation (out of scope here, but WH-5 will need it) — a computed position avoids introducing state that WH-3 doesn't ask for and that WH-4/WH-5 would immediately have to maintain. Recommendation: compute it; revisit only if WH-5's promotion logic later proves a stored column cheaper.
- **Should "waitlisted count" be a new column on `TrainingSession`, or derived?** → Derive it (`registration.count({ where: { trainingSessionId, status: 'waitlisted' } })`) rather than adding a second denormalized counter. Trade-off: a stored counter would need the same atomic-update discipline as `registered` to stay race-free, doubling the surface area that needs the capacity-guard treatment; a derived count only needs to be correct at read time and has no write-side race to manage, since nothing currently caps waitlist size (explicitly out of scope). Recommendation: derive, matching the "Suggested Tests" wording ("tracked separately") without implying storage.
- **Does the existing WH-2 409 behavior survive WH-3?** → No — WH-3's AC that "new registrations are added to the waitlist" when full is a direct supersession of WH-2's AC that returns 409 when full. The `RegistrationResult` discriminated union in `registrationService.ts` (`'created' | 'not_found' | 'full'`) needs a new `'waitlisted'` variant, and the route's `switch` needs a new case mapping to 202 — the `'full'`/409 path becomes dead code once WH-3 ships, unless a product decision is made to keep 409 as a fallback for some other scenario (none exists in either story). Recommendation: treat WH-3 as *replacing* the full-session behavior, not adding a parallel path, since both stories can't both be "complete" with session-full returning both 409 and 202 at the same time for the same input.

#### Alternatives Considered

- **Storing waitlist position as a persisted column**: rejected for this scope — adds write complexity (renumbering) for a value WH-3's AC only requires in a response payload, and the promotion story (WH-5) that would actually need stable ordering is explicitly out of scope here.
- **Separate `Waitlist` table/model instead of a `status` field on `Registration`**: rejected — WH-3's own "Data Model Hint" explicitly specifies a `status` field on `Registration`, and a separate table would fragment the "one employee, one row per registration attempt" model that WH-2's tests and the existing `Registration` relation already assume.
- **Keeping WH-2's 409 "full" response alongside a new 202 "waitlisted" response for different conditions**: rejected — there's no remaining condition in either story under which "full and rejected" vs. "full and waitlisted" would both be correct responses to the same capacity state; this would just be inconsistent behavior depending on which code path happens to run.

## Risk & Gap Analysis

#### Requirement Ambiguities

- **WH-2's 409 AC directly conflicts with WH-3's 202 AC** for the identical trigger condition (`registered >= capacity`). Neither issue acknowledges this explicitly (WH-3 only says "After WH-2 is implemented," not "this supersedes WH-2's AC"). Needs confirmation: is the 409 behavior intended to be fully replaced, or should 409 persist for some other scenario (e.g., a `maximumWaitlistSize` not yet defined)?
- **"Join Waitlist" as a distinct UI action vs. the same form**: WH-3's AC says "The session card shows a 'Join Waitlist' option when the session is full" — distinct wording from WH-2's "register button." It's unclear whether this should be a visibly different button/label when full (reusing the same name/email form underneath) or a materially different flow (e.g., no form, just an email). The current `TrainingSessionCard.tsx` on this branch renders a static "This session is full." message with no form at all when full — that needs to become an actionable waitlist form, but the exact call-to-action copy/UX isn't specified.
- **"Confirmed" terminology is new to the frontend**: WH-2's success message is "You're registered! Check your email for details." WH-3 needs a parallel message for the waitlisted case; no copy is specified in either issue.

#### Edge Cases

- **Exact-capacity boundary concurrency**: two simultaneous requests when exactly one spot remains — the existing atomic `UPDATE ... WHERE registered < capacity` already handles this correctly for the confirmed path (only one of the two succeeds, the other falls through to "full"/to-be-waitlisted). WH-3 must preserve this guarantee rather than re-checking capacity with a separate read-then-write.
- **Waitlist position when registrations are concurrent**: two employees joining the waitlist simultaneously could both compute the same position if position is read-before-write without re-querying after the `create`. Needs to count existing waitlisted rows *before* this request's row is counted, or count *after* creation including itself — either is fine as long as it's consistent and doesn't require a second round-trip race.
- **A session with `capacity` of 0 or negative** (not addressed by either story) — would immediately route every registration to waitlist; not a new risk introduced by WH-3, since WH-2's existing guard already handles `registered < capacity` correctly for this case, but worth noting as inherited behavior.
- **Cancelled registrations and capacity**: WH-3 lists `cancelled` as a valid status value (per the Data Model Hint) even though cancellation itself (WH-4) is out of scope. This means the schema change should accommodate a future `cancelled` value, but no code path in this pair of stories needs to produce or consume it yet — a schema-only forward-compatibility concern.

#### Technical Risks

- **Race condition on waitlist creation duplicating the WH-2 fix's rigor**: WH-2's own notes flagged the registration/count race explicitly and the current implementation already solves it for confirmed registrations via a conditional atomic `UPDATE`. WH-3 must not reintroduce a race by, e.g., doing a separate `SELECT COUNT` to decide "full" and then a separate `INSERT` for the waitlist row — the existing pattern (branch on the atomic update's affected-row count) should be reused directly in the waitlist path, not re-derived.
- **Breaking existing WH-2 tests**: `api/tests/integration/registrations.test.ts` and `api/tests/unit/registrationService.test.ts` currently assert `409` for "returns 409 when the session is full." Implementing WH-3 as designed will make this assertion false (it becomes 202) — these tests will need deliberate, acknowledged updates, not silent breakage. This is the one place where "don't touch other stories' seeded behavior" tension is real: the fix *is* the correct completion of the two-story arc, but it necessarily changes already-passing WH-2 tests.
- **No duplicate-prevention means waitlist position can be gamed/inflated** by the same person registering repeatedly — explicitly out of scope per both stories, but worth flagging since it directly affects the "position is correct" acceptance test's real-world meaningfulness.

#### Acceptance Criteria Coverage

| AC# | Description | Addressable? | Gaps/Notes |
|-----|-------------|--------------|------------|
| WH-2.1 | Register button/form visible on each session card | Yes | Already implemented on this branch (`TrainingSessionCard.tsx`). |
| WH-2.2 | Employee provides name and email to register | Yes | Already implemented. |
| WH-2.3 | On success, registered count increments by 1 | Yes | Already implemented via atomic `UPDATE`. |
| WH-2.4 | On success, confirmation message shown | Yes | Already implemented ("You're registered!"). |
| WH-2.5 | If registered >= capacity, register button disabled/hidden | Partial | Currently shows a static "full" message with no action at all; WH-3 requires this exact state to instead offer "Join Waitlist" — so this AC's literal "disabled or hidden" framing needs to be read as "disabled/hidden *for confirmed registration*," not "no action available." |
| WH-2.6 | POST .../registrations returns 201 with registration details | Yes | Already implemented. |
| WH-2.7 | Returns 400 if required fields missing | Yes | Already implemented. |
| WH-2.8 | Returns 409 if session is full | Conflicts with WH-3 | Currently implemented exactly as written, but WH-3's AC for the same trigger condition specifies 202, not 409 — see Requirement Ambiguities. Treat WH-3 as the superseding spec for this one AC. |
| WH-2.9 | Returns 404 if session does not exist | Yes | Already implemented. |
| WH-3.1 | When full, new registrations added to waitlist | Yes, pending status field | Requires `Registration.status` column and branching logic in `registerForSession`. |
| WH-3.2 | Waitlisted employee sees "waitlisted, not confirmed" message | Yes | New frontend copy needed; no existing waitlist UI state. |
| WH-3.3 | Session card shows "Join Waitlist" option when full | Yes | Requires replacing the current static "full" message with an actionable form/button. |
| WH-3.4 | POST returns 202 with `{ status: "waitlisted", position: N }` when full | Yes | New service return variant + route case; position computed via count query. |
| WH-3.5 | Waitlisted registrations have status `waitlisted` in DB | Yes | Requires schema migration (`status` column, default `confirmed`). |
| WH-3.6 | Confirmed registrations have status `confirmed` | Yes | Default value covers this; existing confirmed-path rows need the default applied. |
