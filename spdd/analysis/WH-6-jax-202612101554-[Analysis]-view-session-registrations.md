# SPDD Analysis: Organiser Can View Session Registrations (WH-6-jax)

## Original Business Requirement

### WH-6-jax — https://github.com/dsta-tw-agentic/workshophub/issues/226

**Type:** Story
**Status:** To Do
**Priority:** Medium

**Context**
Training organisers need visibility into who has registered for each session. They need to see confirmed registrations and the waitlist to prepare for delivery and communicate with participants.

This is a **trainee exercise story**. It is not implemented in the baseline template.

**Description**
As a training organiser, I want to view the list of registrations for a session so that I can see who is attending and who is waitlisted.

**Acceptance Criteria**

User interactions:
- Clicking on a session card navigates the user to a session detail page (e.g., /sessions/:id)
- The session detail page shows full session info (title, date, location, description) plus a "Registrations" section below
- The Registrations section has two subsections: Confirmed (N) and Waitlist (N)
- Each entry in both subsections shows: registrant name, email, and registration date
- When both sections are empty, the page shows "No registrations yet"
- Cancelled registrations are not shown
- The page is accessible to anyone without login (consistent with the no-auth training model)

API behaviour:
- GET /api/training-sessions/:id/registrations returns HTTP 200 with the full registration list
- The response includes separate arrays for confirmed and waitlisted registrations
- Each registration includes: id, name, email, status, createdAt
- Cancelled registrations are excluded from the response
- Returns HTTP 404 if the session does not exist

**Out of Scope**
- Authentication or role-based access control
- Export to CSV or other formats
- Editing or cancelling registrations via this view
- Pagination

**Suggested Tests**
- GET /api/training-sessions/1/registrations → 200 with confirmed and waitlisted arrays
- Cancelled registrations not included in response
- Returns 404 for unknown session
- Response includes name, email, status per registration

## Domain Concept Identification

#### Existing Concepts (from codebase)

- **TrainingSession**: the bookable unit, already fully modeled in `api/prisma/schema.prisma` and served via `trainingSessionService.ts` (`getAllSessions`, `getSessionById`) and `GET /api/training-sessions/:id`. All the data this story's "full session info" requirement needs (title, date, location, description) already exists and is already fetchable by id.
- **Registration**: already modeled with `trainingSessionId`, `name`, `email`, `status` (`confirmed | waitlisted | cancelled`), and `createdAt` — exactly the fields WH-6-jax's AC asks the new endpoint to expose (`id, name, email, status, createdAt`). No schema change is implied by this story at all; it is a pure *read* story layered on top of data two prior stories (WH-2/WH-3, WH-4-jax) already created.
- **registrationService.ts**: currently owns only write operations (`registerForSession`, `cancelRegistration`). This story introduces the first *read* operation on `Registration` data, which is a new but structurally obvious addition to the same service file, consistent with how `trainingSessionService.ts` separates read-only session queries from `registrationService.ts`'s write-heavy registration operations.
- **`routes/training-sessions.ts`**: already has `GET /:id` and the registration-mutating `POST`/`DELETE` endpoints; this story's new `GET /:id/registrations` sits naturally alongside them in the same file.
- **TrainingSessionCard.tsx / TrainingSessionsPage.tsx**: the existing list-of-sessions view. WH-6-jax's first AC ("Clicking on a session card navigates...") implies this card becomes clickable/navigable, which is a new interaction this component doesn't currently have (it only renders a registration form inline, with no link-out behavior).

#### New Concepts Required

- **Session detail page / view**: a new frontend page showing one session's full info plus its registrations, at a URL shape like `/sessions/:id` per the AC's own example. This is new frontend surface area with no existing equivalent — today there is only the single list page (`TrainingSessionsPage`), and `App.tsx` renders it unconditionally with no routing of any kind.
- **Client-side routing**: **this codebase has no routing library installed at all** (`app/package.json` has only `react` and `react-dom` as dependencies — no `react-router-dom` or equivalent). `App.tsx` statically renders `TrainingSessionsPage` with no `<Route>`, no URL-based view switching, nothing. Introducing a navigable "session detail page" at a distinct URL is the single largest new concept this story requires, and it is infrastructural, not just a new component.
- **`GET /:id/registrations` endpoint + grouped-by-status response shape**: a new read endpoint returning registrations partitioned into `confirmed` and `waitlisted` arrays, explicitly excluding `cancelled` ones. This is a new query shape (filter + group-by-status) not needed by any prior story — `registerForSession`/`cancelRegistration` only ever touch a single registration row at a time, never list/aggregate across a session's registrations by status.
- **Registration list rendering (frontend)**: a new UI concept — two labeled subsections ("Confirmed (N)" / "Waitlist (N)") each listing name/email/date per entry, with an empty-state message. Nothing in the existing frontend renders a list of entities with counts and subsections; `TrainingSessionsPage` renders a flat grid of session cards, not a nested list-of-lists.

#### Key Business Rules

- **Cancelled registrations are never exposed through this view**: both the API response and (implicitly, since the API excludes them) the UI must treat `status = 'cancelled'` registrations as invisible to the organiser here — this governs the query filter on the new read endpoint.
- **Confirmed and waitlisted are always presented as separate, explicitly counted groups**, not a single merged list with a status column — "Confirmed (N)" and "Waitlist (N)" are the AC's own framing, meaning the grouping is a first-class part of the response/view, not just a display nicety layered on a flat list.
- **No authentication gate**: per the story's own "accessible to anyone without login" AC and its Out of Scope note, this view must be reachable by anyone who can reach the app at all — consistent with every other endpoint and page in this codebase, none of which have auth today.
- **The session itself must exist for this view to be meaningful**: a 404 on an unknown session id governs both the new registrations endpoint and, implicitly, the detail page's own session-info fetch (which already 404s via the existing `GET /:id` endpoint).

## Strategic Approach

#### Solution Direction

This story has two genuinely separate halves that need to be reasoned about differently: (1) a straightforward backend read endpoint, directly analogous to existing patterns in this codebase, and (2) a frontend change that requires introducing client-side routing infrastructure for the first time — which is a materially bigger architectural decision than anything WH-2/WH-3/WH-4-jax required, since those only touched an existing single-page view. The backend half should follow the exact same `routes → service → Prisma` layering already established; the frontend half requires a genuine strategic choice (see Key Design Decisions) about how literally to take "navigates... to /sessions/:id."

#### Key Design Decisions

- **Does this story require adding `react-router-dom` (or similar), or can "navigate to a detail page" be satisfied without a routing library?** → This is the single most consequential decision in this story. Two real options exist:
  1. **Add a routing library** (e.g. `react-router-dom`): satisfies the AC's URL example (`/sessions/:id`) literally — the URL actually changes, it's bookmarkable/shareable, browser back/forward works. Trade-off: introduces a new dependency and a new architectural pattern (routes, route params, possibly a router-aware navigation call in the card) to a codebase that has had zero routing needs until now; every other story so far has been a single-page interaction.
  2. **Simulate "navigation" with in-memory view state** (e.g., `App.tsx` holds a `selectedSessionId` state and conditionally renders either the list page or a detail view, with no URL change at all): satisfies "clicking navigates to a detail view showing registrations" without any new dependency, but does **not** satisfy the literal URL shape the AC describes, and a reload or shared link would not land the organiser on the detail view.
  - Recommendation: add a minimal routing library. The AC explicitly writes a URL path as its own example, which is a strong signal this is intended as real navigation, not just a UI state toggle — and "organiser prepares for delivery and communicates with participants" (the story's own stated motivation) plausibly includes wanting to share or bookmark a link to a specific session's registration list, which only a real URL supports. This should be confirmed with the user before implementation, since it is a new standing dependency for the whole frontend, not a decision scoped to this story alone.
- **Where does the grouping logic (confirmed vs. waitlisted) live — service layer or route layer?** → Recommendation: in the service layer (a new function in `registrationService.ts`, e.g. one that queries all non-cancelled registrations for a session and returns them pre-grouped), consistent with this repo's "no direct Prisma calls in routes, service owns query logic" convention already enforced everywhere else in this codebase.
- **Does the new endpoint also need to re-fetch and return the session's own info, or just registrations?** → The AC separates "full session info" (already covered by the existing `GET /:id`) from "Registrations section" with its own endpoint (`GET /:id/registrations`). Recommendation: keep them as two separate calls from the frontend (reusing the existing session-detail endpoint, adding only the new registrations endpoint), rather than inventing a combined "session + registrations" response shape — this avoids duplicating session-fetching logic that already exists and works.

#### Alternatives Considered

- **Returning a single flat array with a `status` field and letting the frontend group it**: rejected as the primary design — the AC explicitly frames confirmed/waitlist as two separate API arrays ("The response includes separate arrays for confirmed and waitlisted registrations"), so pre-grouping server-side is the literal spec, not just an implementation convenience.
- **Adding routing only for this one page via a hand-rolled URL-hash scheme instead of a library**: rejected — `react-router-dom` (or an equally standard minimal router) is the conventional, low-risk way to introduce routing to a Vite + React app, and a hand-rolled scheme would be a one-off pattern nothing else in the codebase would follow, working against this repo's general preference for recognizable, standard patterns over bespoke ones.
- **Embedding the registrations list inside the existing `TrainingSessionsPage` as an expandable section per card (no navigation at all)**: rejected — this directly contradicts the AC's explicit "navigates the user to a session detail page" framing, which describes a distinct page/route, not an in-place expansion of the existing list view.

## Risk & Gap Analysis

#### Requirement Ambiguities

- **Is `/sessions/:id` a literal required URL path, or just an illustrative example?** The AC text says "(e.g., /sessions/:id)" — the "e.g." hedges this as an example, not a hard contract. This is the ambiguity underlying the single biggest design decision above (whether routing is required at all) and should be confirmed with the user rather than assumed either way.
- **Does the session detail page need its own distinct visual design, or does it reuse `TrainingSessionCard`'s existing layout/styling for the "full session info" portion?** The AC says "shows full session info (title, date, location, description)" — all fields `TrainingSessionCard` already displays — but doesn't say whether this should visually resemble the existing card or be a new layout. Low-risk ambiguity, but worth a quick confirmation to avoid redesigning something that already exists and works.
- **"Registration date" display format** — the AC asks for "registration date" per entry but doesn't specify format; the existing `formatDate`/`formatTime` helpers in `TrainingSessionCard.tsx` set a precedent (`en-SG` locale, long format) that should probably be reused for consistency, but this isn't explicitly stated as a requirement.

#### Edge Cases

- **A session with confirmed registrations but zero waitlisted (or vice versa)**: the AC's "When both sections are empty, the page shows 'No registrations yet'" only covers the *both-empty* case — it doesn't say what a single empty subsection (e.g., "Waitlist (0)") should look like. Likely just render "Confirmed (3)" / "Waitlist (0)" with the Waitlist subsection showing no entries, but this should be made explicit rather than assumed.
- **A session that exists but has only cancelled registrations** (no confirmed, no waitlisted): per the AC, cancelled ones are entirely excluded from the response — so this session would correctly show "No registrations yet" even though cancellation history exists. This is consistent with the stated rule, but worth flagging since it means "No registrations yet" doesn't necessarily mean "nobody has ever tried to register."
- **Very large registration lists**: pagination is explicitly out of scope, so a session with hundreds of registrations would render everything inline — not a blocker for this story, but worth noting as inherited scope (the story accepts this trade-off explicitly).

#### Technical Risks

- **Introducing routing is a cross-cutting change, not a contained one**: adding `react-router-dom` means `App.tsx`'s structure changes (wrapping in a `<BrowserRouter>`, defining `<Routes>`), which touches the app's root composition — every future page this app ever gains will now go through this new routing layer. This is a one-time architectural shift this story would be responsible for introducing, and its blast radius is larger than this story's own scope might suggest at first glance.
- **No existing precedent for a "detail" vs. "list" page split** in this frontend — `types/index.ts`'s `TrainingSession` interface has no nested `registrations` field, so the detail page's data-fetching pattern (probably two separate `fetch` calls: session by id, then registrations by id) needs to be established fresh, following the existing `fetch`-based pattern in `TrainingSessionsPage.tsx` rather than introducing a new data-fetching abstraction.
- **Grouped-query correctness**: the new service function must query by `trainingSessionId` and correctly exclude `status = 'cancelled'`, then partition by `confirmed`/`waitlisted` — a single Prisma query with two separate `findMany` calls (or one `findMany` filtered to non-cancelled, partitioned in application code) are both reasonable; the REASONS Canvas phase should pick one rather than leave it open, since it affects whether "N" counts in the UI are query-derived or computed client-side.

#### Acceptance Criteria Coverage

| AC# | Description | Addressable? | Gaps/Notes |
|-----|-------------|--------------|------------|
| WH-6.1 | Clicking a session card navigates to a session detail page (e.g., /sessions/:id) | Partial | Hinges entirely on the routing-library decision above; needs confirmation before implementation can proceed cleanly. |
| WH-6.2 | Session detail page shows full session info | Yes | All needed fields already served by the existing `GET /:id` endpoint. |
| WH-6.3 | Registrations section has Confirmed (N) and Waitlist (N) subsections | Yes | Directly addressed by the new grouped-response endpoint. |
| WH-6.4 | Each entry shows name, email, registration date | Yes | All fields already exist on `Registration`. |
| WH-6.5 | Both-empty state shows "No registrations yet" | Yes | Straightforward frontend conditional. |
| WH-6.6 | Cancelled registrations not shown | Yes | Enforced by the new endpoint's query filter. |
| WH-6.7 | Page accessible without login | Yes | No auth exists anywhere in this app; nothing new needed. |
| WH-6.8 | GET /:id/registrations returns 200 with full list | Yes | New route + service function, directly analogous to existing endpoint patterns. |
| WH-6.9 | Response includes separate confirmed/waitlisted arrays | Yes | Core shape of the new endpoint. |
| WH-6.10 | Each registration includes id, name, email, status, createdAt | Yes | Matches the existing `Registration` model's fields exactly — no transformation needed beyond the status filter. |
| WH-6.11 | Cancelled registrations excluded from response | Yes | Same query filter as WH-6.6. |
| WH-6.12 | Returns 404 if session does not exist | Yes | Mirrors the existing `GET /:id`'s not-found handling pattern exactly. |
