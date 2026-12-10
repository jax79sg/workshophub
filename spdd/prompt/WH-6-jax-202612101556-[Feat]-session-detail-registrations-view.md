# View Session Registrations

## Requirements

Enable a training organiser to navigate to a dedicated session detail page that shows the session's full information plus its confirmed and waitlisted registrations — grouped and counted separately, with cancelled registrations excluded — so organisers can prepare for delivery and communicate with participants, without any login.

## Entities

```mermaid
classDiagram
direction TB

class TrainingSession {
    +Int id
    +String title
    +String description
    +DateTime date
    +String location
}

class Registration {
    +Int id
    +Int trainingSessionId
    +String name
    +String email
    +String status
    +DateTime createdAt
}

class RegistrationsResponseDTO {
    +Registration[] confirmed
    +Registration[] waitlisted
}

Registration "many" -- "1" TrainingSession : belongs to
TrainingSession --> RegistrationsResponseDTO : session's registrations grouped by status
```

**Conservative design note**: no schema change is required. `Registration` already has every field this story needs (`id`, `name`, `email`, `status`, `createdAt`). The new work is a read query (filter + partition by `status`) and new frontend surface area — no new tables, no new columns.

## Approach

1. **API design**:
   - Add `GET /api/training-sessions/:id/registrations` to the existing `training-sessions.ts` router, alongside the existing registration mutation endpoints.
   - Response contract: `200` + `{ confirmed: Registration[], waitlisted: Registration[] }` (both arrays, each possibly empty) on success; `404` + `{ error }` if the session does not exist. `cancelled` registrations are never included in either array.
   - The frontend's session detail page continues to use the existing `GET /api/training-sessions/:id` endpoint for session info — this story does not introduce a combined "session + registrations" response shape, avoiding duplication of already-working session-fetch logic.

2. **Technical implementation**:
   - Add a new read-only function `getRegistrationsForSession` to `registrationService.ts` (alongside the existing `registerForSession`/`cancelRegistration` write functions) — this is the service's first read operation, consistent with keeping all Prisma query logic for registrations in this one file.
   - Query implementation: a single `findMany({ where: { trainingSessionId, status: { in: ['confirmed', 'waitlisted'] } } })`, then partition the results in application code into `confirmed` and `waitlisted` arrays by `status` — this avoids two separate round-trips to the database for what is, from the caller's perspective, one logical "give me this session's active registrations" query.
   - **Resolved scope decision**: introduce `react-router-dom` as a new dependency to `app/package.json`. `App.tsx` is restructured to wrap its content in a `<BrowserRouter>` with two routes: `/` (the existing `TrainingSessionsPage`, unchanged) and `/sessions/:id` (the new `SessionDetailPage`). This makes the AC's `/sessions/:id` URL shape real and navigable (bookmarkable, shareable, browser back/forward works), rather than simulated via in-memory view state.
   - No global exception-handler middleware is introduced; the new route handler keeps its own inline `try/catch` with `console.error` + typed JSON error response, exactly as every other route in this file does.

3. **Business logic**:
   - Core rule: the new endpoint's query must exclude `status = 'cancelled'` registrations entirely — they never appear in `confirmed` or `waitlisted`, and are not counted anywhere in the response or the UI.
   - `TrainingSessionCard.tsx` becomes a clickable link (via `react-router-dom`'s `Link`) to `/sessions/:id`, wrapping the card's existing content — the click target is the whole card, not a separate "View Registrations" button, since the AC frames this as "clicking on a session card," not a new explicit UI element.
   - The new `SessionDetailPage` performs two independent fetches on mount: the existing `GET /:id` (session info) and the new `GET /:id/registrations` (grouped registrations) — mirroring the existing `fetch`-based data-loading pattern already used in `TrainingSessionsPage.tsx`, not introducing a new data-fetching abstraction (no React Query, no SWR, no context provider).
   - No pagination, no CSV export, no editing/cancelling from this view, and no authentication/authorization check — all explicitly out of scope per the story.

## Structure

### Inheritance Relationships
1. No new interfaces or class hierarchies — `RegistrationsResponseDTO` is a plain object shape, not a class, consistent with every other response shape in this codebase.
2. No custom error/exception classes — failure continues to be expressed via standard Express response status codes, not thrown custom types.

### Dependencies
1. `routes/training-sessions.ts` calls `registrationService.getRegistrationsForSession`, alongside its existing calls to `registerForSession`/`cancelRegistration`.
2. `registrationService.ts` continues to depend only on the shared `lib/prisma.ts` singleton client — no new backend dependency introduced.
3. `app/package.json` gains a new dependency: `react-router-dom`.
4. `App.tsx` depends on `react-router-dom`'s `BrowserRouter`/`Routes`/`Route`; `TrainingSessionCard.tsx` depends on `react-router-dom`'s `Link`; the new `SessionDetailPage.tsx` depends on `react-router-dom`'s `useParams` (to read `:id` from the URL).
5. `SessionDetailPage.tsx` calls `fetch` against both `GET /api/training-sessions/:id` and `GET /api/training-sessions/:id/registrations` (new call, same `fetch`-based pattern already used elsewhere in this app).

### Layered Architecture
1. **Route layer** (`api/src/routes/training-sessions.ts`): parses `:id`, maps the service result to an HTTP status code and response body. Adds one new `router.get('/:id/registrations', ...)` handler; does not modify any existing handler.
2. **Service layer** (`api/src/services/registrationService.ts`): owns the grouped-query logic. All Prisma queries for this feature live here, per this repo's "no direct Prisma calls in routes" convention.
3. **Data access layer**: Prisma Client via `lib/prisma.ts`, against the existing `registrations` table — no schema migration needed.
4. **Frontend routing layer** (new, `app/src/App.tsx`): wraps the app in `<BrowserRouter>`, defines `/` and `/sessions/:id` routes.
5. **Frontend component/page layer**: `TrainingSessionCard.tsx` becomes a `Link`-wrapped card (existing registration form/cancel behavior inside the card is unchanged); new `app/src/pages/SessionDetailPage.tsx` fetches and renders session info plus the two registration subsections; new `app/src/components/RegistrationList.tsx` renders one labeled, counted subsection (reused twice, once for confirmed, once for waitlisted).
6. **Exception handling**: no dedicated handler layer; the new route handler retains its own inline `try/catch`, consistent with every existing route in `training-sessions.ts`.

## Operations

### Add Dependency — `app/package.json`
1. Responsibility: introduce client-side routing to the frontend for the first time.
2. Add `"react-router-dom"` to `dependencies` (a current stable 6.x release, matching this app's React 18 usage).
3. Constraints: do not add any other routing-adjacent package (no state management library, no data-fetching library) — only the routing primitive itself.

### Update Service — `api/src/services/registrationService.ts`
1. Interface Definition: add a new exported result type:
   ```ts
   export type RegistrationsForSession = {
     confirmed: Registration[]
     waitlisted: Registration[]
   }
   ```
2. Core Method: `getRegistrationsForSession(sessionId: number): Promise<RegistrationsForSession>`
   - Input Validation: none inside the service — `sessionId` numeric parsing stays in the route layer, matching the existing pattern. This function does not check whether the session exists; that check belongs to the route layer (see below), since an empty result for a nonexistent session is indistinguishable from an empty result for a session with no registrations, and the route needs to tell those apart via a separate session-existence check.
   - Business Logic:
     - Query: `prisma.registration.findMany({ where: { trainingSessionId: sessionId, status: { in: ['confirmed', 'waitlisted'] } }, orderBy: { createdAt: 'asc' } })`.
     - Partition the results in application code into two arrays by `status === 'confirmed'` vs `status === 'waitlisted'`.
     - Return `{ confirmed, waitlisted }`.
   - Exception Handling: no new handling introduced; Prisma errors propagate to the caller (the route's existing `try/catch`), as today.
3. Dependency Injection: none — imports the shared `prisma` singleton directly, matching every other function in this service.
4. Transaction Management: not applicable — this is a single read query with no concurrent-write concerns.

### Update Route — `api/src/routes/training-sessions.ts`
1. Responsibility: add a new `GET /:id/registrations` handler.
2. Methods:
   ```ts
   router.get('/:id/registrations', async (req: Request, res: Response) => {
     try {
       const id = parseInt(req.params.id, 10)
       if (isNaN(id)) {
         res.status(400).json({ error: 'Invalid session ID' })
         return
       }

       const session = await getSessionById(id)
       if (!session) {
         res.status(404).json({ error: 'Training session not found' })
         return
       }

       const registrations = await getRegistrationsForSession(id)
       res.json(registrations)
     } catch (error) {
       console.error('Error fetching registrations for training session:', error)
       res.status(500).json({ error: 'Failed to fetch registrations for training session' })
     }
   })
   ```
3. Constraints: reuse the existing `getSessionById` (already imported from `trainingSessionService`) to check session existence before querying registrations, rather than duplicating a session-existence check inside `registrationService.ts`; do not modify any existing route handler; place this new route after the existing `GET /:id` handler and before the registration-mutating `POST`/`DELETE` handlers, grouping all `GET` handlers together.

### Update Frontend Types — `app/src/types/index.ts`
1. Responsibility: add a `Registration` type mirroring the backend shape, for use by the new page and list component.
2. Add:
   ```ts
   export interface Registration {
     id: number
     trainingSessionId: number
     name: string
     email: string
     status: string
     createdAt: string
   }
   ```
3. Constraints: do not modify the existing `TrainingSession` interface; do not add a nested `registrations` field to it (the two are fetched independently, per Approach).

### Update Frontend Routing — `app/src/App.tsx`
1. Responsibility: introduce `BrowserRouter`-based routing with two routes.
2. Replace the current unconditional `<TrainingSessionsPage />` render with:
   ```tsx
   <BrowserRouter>
     <Routes>
       <Route path="/" element={<TrainingSessionsPage />} />
       <Route path="/sessions/:id" element={<SessionDetailPage />} />
     </Routes>
   </BrowserRouter>
   ```
3. Constraints: the existing header (`<h1>WorkshopHub</h1>` / tagline) and overall `.app`/`.app-header`/`.app-main` structure remain unchanged and render on both routes; only the routed content inside `.app-main` changes per route.

### Add Frontend Page — `app/src/pages/SessionDetailPage.tsx`
1. Responsibility: fetch and render one session's full info plus its grouped registrations.
2. Attributes/State: `session: TrainingSession | null`, `registrations: RegistrationsForSession | null` (mirroring the backend's `{ confirmed, waitlisted }` shape), `loading: boolean`, `error: string | null` — following the existing `loading`/`error` state pattern already used in `TrainingSessionsPage.tsx`.
3. Methods:
   - On mount (`useEffect`), read `:id` via `useParams<{ id: string }>()`, then run both fetches: `GET ${API_BASE}/api/training-sessions/${id}` and `GET ${API_BASE}/api/training-sessions/${id}/registrations`. On either failing with a non-OK response or thrown error, set `error` and stop (reusing the existing error-rendering pattern from `TrainingSessionsPage.tsx`).
   - Render logic: while `loading`, show a loading state identical in style to `TrainingSessionsPage`'s existing `page-state` class; on `error`, show the existing `page-state--error` pattern; once loaded, render the session's title/date/location/description (reusing `TrainingSessionCard.tsx`'s existing `formatDate`/`formatTime` helper functions — exported from that file or duplicated minimally if exporting is awkward — rather than inventing new date formatting), followed by a "Registrations" heading, then two `RegistrationList` instances (one for `confirmed`, one for `waitlisted`). If both `confirmed` and `waitlisted` are empty, render "No registrations yet" instead of the two subsections.
4. Constraints: do not add any registration/cancellation form or action on this page — this page is read-only, per the story's explicit "Editing or cancelling registrations via this view" being out of scope.

### Add Frontend Component — `app/src/components/RegistrationList.tsx`
1. Responsibility: render one labeled, counted subsection of registrations (reused for both confirmed and waitlisted).
2. Props: `{ label: string; registrations: Registration[] }` (e.g. called as `<RegistrationList label="Confirmed" registrations={registrations.confirmed} />`).
3. Render logic: a heading showing `${label} (${registrations.length})`, followed by a list where each entry shows `name`, `email`, and a formatted `createdAt` (reusing the same date-formatting helper as `SessionDetailPage`). If `registrations.length === 0`, render nothing extra beneath the heading (the "no registrations at all" case is handled one level up, in `SessionDetailPage`, not per-subsection) — this component does not special-case a single-empty-subsection display beyond showing "(0)" in its own heading.
4. Constraints: no new data types beyond the shared `Registration` type from `app/src/types/index.ts`; no styling decisions beyond matching this app's existing muted/neutral list conventions already used elsewhere (e.g. `.meta-item`/`.meta-label` treatment in `TrainingSessionCard.css`).

### Update Frontend Component — `app/src/components/TrainingSessionCard.tsx`
1. Responsibility: make the session title (or the whole card) a navigable link to its detail page.
2. Wrap the card's `<h3 className="session-card__title">` content in a `react-router-dom` `<Link to={`/sessions/${session.id}`}>`, keeping the existing registration form/cancel UI inside the card exactly as-is and unaffected by this change — the click target for navigation is the title link, not the entire card surface, so that clicks on the existing registration form's inputs/buttons inside the card do not accidentally trigger navigation.
3. Constraints: do not modify any existing registration/waitlist/cancel logic in this file; do not change the card's existing props (`session`, `onRegistered`, `onCancelled`) or any existing rendering behavior beyond wrapping the title in a link.

### Update Frontend Styling — new/updated CSS files
1. Add `app/src/pages/SessionDetailPage.css` (new file, following the existing per-page CSS-file convention already used by `TrainingSessionsPage.css`) with minimal styling for the detail page's layout (heading, session-info block, registrations section spacing) consistent with this app's existing muted/neutral visual language — no new color palette entries.
2. Add a small addition to `TrainingSessionCard.css` for the new title link (e.g. ensuring the link inherits the existing title's font styling rather than default anchor blue/underline styling), rather than introducing a separate link-specific stylesheet.

### Add Tests — new coverage for the registrations-list endpoint
1. `api/tests/unit/registrationService.test.ts`: add a `describe('getRegistrationsForSession', ...)` block with cases: (a) returns registrations partitioned into `confirmed`/`waitlisted` arrays; (b) excludes `cancelled` registrations from both arrays; (c) returns empty arrays for a session with no (non-cancelled) registrations.
2. `api/tests/integration/registrations.test.ts`: add cases for the new `GET /:id/registrations` endpoint: (a) returns `200` with correctly grouped confirmed/waitlisted arrays for a session with both kinds of registrations; (b) a cancelled registration does not appear in either array; (c) returns `404` for a nonexistent session; (d) a session with only cancelled registrations returns `200` with both arrays empty.

## Norms

1. **Service return pattern**: `getRegistrationsForSession` returns a plain typed object (`{ confirmed, waitlisted }`), not a discriminated union — unlike the write operations, there is no multi-outcome branching here (existence is checked at the route layer, not the service layer), so a union type would be unnecessary ceremony for a function with exactly one success shape.
2. **Prisma access**: all Prisma queries for this feature stay inside `api/src/services/registrationService.ts`; the new route never calls `prisma` directly.
3. **No `any`**: the new `RegistrationsForSession` type, the frontend `Registration` interface, and all new component props are explicitly typed.
4. **Error response shape**: unchanged — `{ error: string }` for 400/404 responses, matching every existing route in this file.
5. **Logging**: route-level `console.error(...)` on unexpected failures, matching the existing pattern in every handler in `training-sessions.ts`.
6. **Frontend data-fetching pattern**: plain `fetch` + `useState`/`useEffect`, matching the existing pattern in `TrainingSessionsPage.tsx` — no new data-fetching library is introduced for this one page.
7. **Frontend routing pattern**: once introduced, `react-router-dom`'s `Link`/`useParams`/`BrowserRouter` are this app's standard routing primitives going forward — any future page additions should follow the same pattern established here, not a parallel or competing navigation mechanism.
8. **CSS naming**: new per-page CSS files follow the existing `<PageName>.css` convention (`TrainingSessionsPage.css` → `SessionDetailPage.css`).

## Safeguards

1. **Functional constraints**: the new endpoint must return exactly `200` (with both arrays, possibly empty) or `404` (session not found) — no other status code is introduced by this story.
2. **Data filtering constraint**: `cancelled` registrations must never appear in either the `confirmed` or `waitlisted` array returned by the new endpoint, under any circumstance.
3. **Scope constraint**: this change must not implement authentication, authorization, CSV export, pagination, or any registration editing/cancelling capability from the new detail page — all explicitly out of scope. No registration-mutating UI is added to `SessionDetailPage.tsx` or `RegistrationList.tsx`.
4. **Backward-compatibility constraint**: the existing `GET /:id`, `POST /:id/registrations`, and `DELETE /:id/registrations/:registrationId` endpoints' behavior and response shapes are not modified by this change; `TrainingSessionsPage.tsx`'s existing list view and `TrainingSessionCard.tsx`'s existing registration/cancellation behavior are not modified beyond the added navigable title link.
5. **Routing-introduction constraint**: `react-router-dom` is the only new dependency introduced; it must not be used to introduce any other new navigation surface beyond the two specified routes (`/` and `/sessions/:id`) as part of this story.
6. **No-auth constraint**: no authentication or role-based check is added anywhere as part of this story, per the story's own explicit "accessible to anyone without login" requirement — consistent with every other page/endpoint in this app.
7. **Test constraint**: `make test` and `make lint` must pass after this change, including new unit and integration coverage for every branch of `getRegistrationsForSession` and the new endpoint (grouped correctly, cancelled excluded, 404 on missing session, empty-arrays case).
8. **Type constraint**: no `any` type is introduced anywhere in the changed or new TypeScript files.
9. **Navigation-click-target constraint**: the navigable link added to `TrainingSessionCard.tsx` must not wrap the existing registration form's inputs or buttons, to avoid accidental navigation when an employee is interacting with the registration/cancellation UI inside the same card.
