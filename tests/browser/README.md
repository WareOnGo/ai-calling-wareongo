# Dashboard browser tests

This version-controlled Playwright harness drives the real app with deterministic synthetic PostgreSQL fixtures and signed test sessions. It includes its own dependency lockfile; generated screenshots, traces, reports and dependencies are ignored.

`db:up` also creates a separate local `wag_auth_test` database. Each browser test
reseeds its synthetic WAG roster alongside the CallOnGo fixtures. The app connects
to WAG as a read-only role with access to just the four authorization columns.
`47-wag-permissions.spec.ts` covers grant/revoke on an existing session, WAG
deactivation, missing/duplicate identities, inherited entry for WAG admins,
unchanged CallOnGo roles, bootstrap and local-account bypass attempts, and failed
WAG lookups. It also checks readiness, blocked assignment saves after revocation,
reopening through each workflow and preservation of existing work.
The volume browser tests use the synthetic performance roster. No deployed
roster or credentials are used.

Main preserves the employee My Work layout and editing contract. Its active checks
are `05-employee-work`, `11-ux-recovery`, `14-my-work-filters` and
`employee-preservation`. Tests for the deferred employee manual-call form and
completion redesign are retained in [deferred-employee](deferred-employee/README.md),
outside the active test directory. Admin and API manual-call coverage stays active.

`45-employee-perspective.spec.ts` covers the admin's employee dropdown,
assignment and detail scope, filter/saved-view continuity, pagination, returning
to editable own work, and desktop/mobile layouts in both themes. Pagination
checks verify that the updated list and first row actually enter the viewport,
with focus on that list's heading, for both admins and employees.

`46-admin-employee-edit.spec.ts` covers the beta board's editing pattern in My Work:
normal controls, confirmation on the first save per row, cancel/Escape retaining
drafts, Save changes/Discard draft, accurate Saved status and admin audit
attribution. It checks all five fields, conflict review, draft recovery, filter/refresh
continuity and resetting confirmation when changing employees or reloading.
The shared Save changes action confirms each dirty row in turn. Cancel/Escape
skips only the current row, while browser Back cancels all queued confirmations;
both retain unsaved drafts. Discarding a conflicted draft refreshes the employee's
latest changes.
It also checks employee-mode restrictions and desktop/mobile layouts in both themes.

`50-board-perspective.spec.ts` covers the beta board's admin employee selector:
matching the employee's cards and counts, scoped details/AI/activity, normal edit
controls with entry confirmation, Junk review, filter/saved-view continuity,
column paging, switching back to editable own work, role boundaries, and both
themes at desktop and mobile widths.

`51-board-employee-edit.spec.ts` covers one confirmation per entry, independent
confirmations for other cards, cancellation and focus, admin audit identity,
scoped notes/stages/follow-ups/calls/Junk decisions, retention through filters and
in-app refresh, reset on employee changes or reload, failed/stale saves and draft
preservation, role changes, and confirmation layouts in both themes.

`warehouse-contacts.spec.ts` also covers the Already added chip and disabled
updates in caller My Work and admin employee perspectives, for open listings and
completed AI follow-ups. It checks preserved notes/references, multiple matched
warehouse IDs, no write requests, and editable manual In DB flags without a
database match. Desktop/mobile captures cover both themes.

From the app root:

```bash
npm ci
npm ci --prefix tests/browser
cd tests/browser
npx playwright install chromium
EVAL_CONTAINER=bolna-fixes-pg PGPORT=55439 EVAL_DB_URL=postgres://postgres:bolna-fixes-test-only@127.0.0.1:55439/postgres npm run db:up
cd ../..
npm run test:stage -- build
npm run test:stage -- browser-production
```

For the `test:stage` wrapper, start the database using `EVAL_CONTAINER=bolna-fixes-pg PGPORT=55439 EVAL_DB_URL=postgres://postgres:bolna-fixes-test-only@127.0.0.1:55439/postgres` with the `db:up` command. Podman is required by fixture helpers. The wrapper uses port 3129 and fake provider credentials; it never takes a database URL from `.env.local`. A compatible local Chrome path can be supplied through `EVAL_CHROMIUM_PATH`; otherwise use installed Chromium.

Run one DB-mutating suite at a time. Ordinary browser tests reseed before each test. The two volume scenarios run separately after `npm run test:stage -- performance review`, with `npm run test:stage -- browser-volume-production`, and intentionally preserve that fixture.

On a machine with limited root-disk space, set `EVAL_DATA_DIR` to a dedicated
absolute fixture directory when starting `db:up`; the harness bind-mounts it as
the disposable PostgreSQL data directory. A directory under `/tmp` is ephemeral.

Provider dispatch responses, wallet reads and failure paths are mocked. Nothing here establishes that live calls, OAuth setup or production migrations are ready. `npm run report --prefix tests/browser` opens the generated HTML report.

## Visual design audit

Run `npm run render:dashboard` from this directory with the same environment
settings as the browser suite. The command runs `31-render-dashboard.spec.ts` and
prints a searchable HTML gallery plus a JSON manifest under `shots/dashboard-*`.
`EVAL_RENDER_DIR` selects a fixed output directory. It covers every page type and
filter, assignment, history, details, queue and manual-call states at desktop and
mobile widths in both themes. Only synthetic eval data appears in the images.
The queue captures include no eligible contacts, a ready summary, outcome
choices, contact inspection and the final confirmation. `33-queue-ux.spec.ts`
also checks queued-only selections, language/outcome changes, a paginated
contact review, completed ownership details and compact balance recovery.
`34-assignment-details-menus.spec.ts` checks multiple-caller selection and
allocation counts, detail tabs and history pagination, and actual hit testing
of Views/Columns menus at the viewport edges. The gallery includes each new
detail section and the split-caller and saved-view states in both themes.

`35-pagination-batches.spec.ts` covers centered pagination, preserved repeated
filters, grouped batch details and live completion updates. `36-team-pages.spec.ts`
checks the separate Performance/Access control routes, member search and route
permissions. `37-navigation-loading.spec.ts` holds database reads while navigating
to Batches and its details, and watches rendered frames for unwanted home cards.
The gallery includes the account menu and both Team pages, plus the add-member
form. Provider sync requests are stubbed in browser contexts; completion,
stopped batches, retries, incomplete snapshots and reservation release are tested
against fake provider responses in `tests/integration/batch-live.test.ts`.

`13-assignment-view.spec.ts` checks completed-assignment attribution, inactive
caller fallback and replacement by a new active owner. `20-handoff-ai.spec.ts`
checks the shared result palette, AI summary precedence, empty history actions,
focus return and contrast at both widths in both themes. `26-review-regressions.spec.ts`
verifies that My Work changes appear as read-only Call Analytics values, retaining
the same onboarding filters and export data.

`40-ai-details-cards.spec.ts` checks the same AI card in Raw Dataset, Call Analytics
and both assignment channels. It verifies the Details panel opens on AI activity,
counts match the scope, other tabs remain accessible, normal Details still opens
Overview, keyboard focus returns, and retries and employee access work. The main
gallery also captures each table's AI entry point. To build and render against the
existing disposable stage database from the application checkout:

```sh
npm run test:stage -- build
EVAL_RENDER_DIR=../bolna-eval/shots/ai-details npm run test:stage -- render-dashboard 40-ai-details-cards.spec.ts
```

The sibling `bolna-eval` harness also provides `npm run render:dashboard`; its
wrapper uses `APP_DIR` to run this checkout's scenarios. Thus the renderer stays
versioned with the implementation it checks. The wrapper defaults to the
`bolna-visual-overhaul` worktree for this review.

`41-contact-cards.spec.ts` verifies the combined Contact column across Raw Dataset,
Call Analytics, Assignments, My Work, AI/manual batch members and Team evidence.
It checks opening Details from the card surface and phone text, independent copying, keyboard focus, search highlights,
inbound caller numbers, missing values, long names and migration of the old Raw
Dataset Contact-type visibility preference. The main gallery renders the shared
card in both themes and widths; `12-loading-layout.spec.ts` checks matching skeletons.

`42-ai-call-timeline.spec.ts` renders the AI timeline in both themes at desktop
and mobile widths. It checks the fixed identity header, compact timeline without
duplicate summaries, normalized phone selection, deduplication across executions,
distinct repeat calls, inline recordings, one-click transcripts, batch filtering,
empty results and retry recovery. Integration tests
also cover deduplication before pagination and the employee visibility boundary.

```bash
EVAL_RENDER_DIR=../bolna-eval/shots/ai-timeline npm run test:stage -- render-dashboard 40-ai-details-cards.spec.ts 42-ai-call-timeline.spec.ts
```

Review the actual images as well as the checks. Use
[the design SOP](../../docs/DESIGN_SOP.md) for consistency, contrast, whitespace,
density and interaction review. A gallery's visible-control count is a useful
inspection aid, not an automated usability score.

`43-transcripts-assignees.spec.ts` captures chat transcripts, assignee cards and
assignment batch modals at desktop and mobile widths in both themes. It checks
speaker order, multilingual text, attribution and completion dates in IST,
recorded batch membership, legacy fallback, pagination, retry and focus return.
The batch preview endpoint is also checked for admin-only access.
