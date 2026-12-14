# Focuzzz

Focuzzz brings a study timer, task planner, calendar and learning roadmaps into one English and Arabic workspace. Start with the [UI guide](docs/UI_ARCHITECTURE.md), [design system](docs/DESIGN_SYSTEM.md), [brand assets](docs/BRAND_GUIDELINES.md), [API integration notes](docs/API_INTEGRATION.md) and [test report](docs/TESTING.md).

The web product has been renamed. The existing mobile API at `https://pathly-sandy.vercel.app/api/v1`, package identifiers, environment variables, auth cookies and deployment settings retain their original names. Use a local Supabase project for development and tests.

![Focuzzz workspace](docs/screens/dashboard.png)

## Learning workspace

An English-default (with Arabic RTL support) learning workspace for data and AI learners. This repository implements the learner workspace and the Phase 3 Data Engineering curriculum & editorial studio: guest exploration of published roadmaps and local Pomodoro sessions, dark/light theme support, authentication, a 14-skill hands-on Data Engineering pipeline track with downloadable datasets and Arabic video lessons, the personal task planner, server-timed focus sessions & streaks, and a curator/admin release studio.

## Run locally

The roadmap’s module names, skill titles, explanations, learning outcomes, exercises, and answer checks follow the interface language from a database-backed bilingual model. Its videos retain their original Arabic titles and audio. New browsers start in light mode. The header toggles light and dark modes. Open **Settings → Appearance & language** to follow the device instead.

Use Node.js 22.18 or later, Python 3.11+, and Docker with Linux containers. Start Docker, then run these commands from the repository root.

```sh
npm ci
npm run setup:local
npm run dev
```

Open [Focuzzz on this computer](http://127.0.0.1:3000) (or `http://127.0.0.1:3101` if running the local production server). First-time visitors land directly on an English, left-to-right workspace where they can browse published roadmaps and start a local Pomodoro without creating an account. Use the language toggle (**العربية** / **English**) to switch between Arabic RTL and English LTR, and open [/design-system](http://127.0.0.1:3000/design-system) in development to inspect components and download the editable brand files.

The setup command starts PostgreSQL, Supabase Auth, PostgREST and their gateway. On a clean startup it applies all migrations (including the editorial schema and 14-skill Data Engineering Release 2) and seeds the catalog. It writes the local API URL and public application key to `.env.local` if that file does not already exist. The API uses port `55321` and PostgreSQL uses `55322`. Stop the stack with `npx supabase stop`.

### Upgrading an existing local database without reset

If you already have an existing local database with learners, tasks, focus history, or completed skills, apply forward migrations without resetting:

```sh
npx supabase migration up --local
npx supabase gen types typescript --local --schema public > src/infrastructure/supabase/database.types.ts
```

Migration `20261209000200_curriculum_and_editorial.sql` backfills existing Release 1 data non-destructively and creates the editorial workflow tables and RPCs. Migration `20261209000300_seed_orders_pipeline_v2.sql` preserves canonical skill IDs (`relational-tables`, `sql-insert`, `sql-select`) and publishes Release 2 cleanly on top of existing learner progress.

Phase 4 adds two further non-destructive forward migrations:

- `20261209000400_personal_roadmaps.sql` — Private learner roadmap snapshots (`/my-roadmap`, `/my-roadmap/:id`), custom steps, private prerequisites, per-step plain-text notes, private YouTube attachments, canonical/custom progress isolation, and optimistic revision locking.
- `20261209000500_study_rooms.sql` — Private invite-only study rooms (`/rooms`, `/rooms/:roomId`, up to 50 members), SHA-256 hashed invites, rules versioning, role moderation (`owner`, `admin`, `member`), bounded chat with rate limiting, and `study_sessions.room_id` integration preserving the single global live session rule.

Phase 5 (Sprint S6 — Competition, Study Buddies & Analytics) adds one forward migration:

- `20261211000100_competition_buddies_analytics.sql` — Room daily/weekly leaderboards (competition ranking `1, 1, 3`, room-local midnight query boundaries, wellbeing hide toggle), immutable `weekly_results` + `weekly_result_entries` Hall of Fame snapshots with idempotent `finalize_due_room_weeks()` system recap chat messages, rules re-acceptance enforcement (`ROOM-02`), single-use SHA-256 hashed buddy invites (`friend_invites`, `friendships`, opt-in `buddy_sharing`, `user_blocks`), in-app `notifications`, and effective-dated `user_preferences` / `goal_history`.

Phase 6 (Sprint S7 — Release Readiness, Safety & Operations) adds one forward migration:

- `20261211000200_release_readiness.sql` — Profile bio & controlled avatar storage (`profile_avatars`, 2 MB JPEG/PNG/WebP with EXIF stripping and `can_view_avatar` access control), broken-video `resource_reports` + `/studio` curator queue, `room_reports`, message soft-deletion, member muting, owner room archiving, JSON personal data export (`export_my_data`), and controlled account erasure/anonymization (`delete_my_account`).

## Try the learner journey

1. **Guest mode (`/`)**: Click **Explore roadmaps** to browse published skills and prerequisites, open Arabic video lessons (labeled by language), download the project CSVs/starter code, inspect **Check your answer**, add browser-local tasks, or click **Start focus** to run a local countdown that survives navigation and page refresh without creating server-side tracking records.
2. **Optional account (`Create account` / `Sign in`)**: New accounts start in English unless you switched to Arabic first. If you sign up while a guest timer is active, you can finish that countdown locally without retroactively crediting anonymous minutes.
3. **Today’s plan (`/`) & My tasks (`/tasks`)**: Add tasks, mark them complete, edit priority or estimate, switch between List and Board, reorder today’s tasks, move an open task to tomorrow, move overdue tasks to today, or archive tasks without losing recorded focus time.
   - In **Board**, drop a card on **Today** or **Upcoming** to open it and set its due date to today or tomorrow. **Completed** preserves the due date. **Overdue** appears automatically when needed. Use the checkbox or **Options → Edit or reschedule** for keyboard and touch input or to pick another date.
4. **Server-timed Focus & Streaks**: Once signed in, starting the **Focus timer** (25/50/60/90-minute preset, a custom 5–240 minute duration or stopwatch) or starting focus from a task/skill creates a server-timed session with a 90 s heartbeat lease. Today’s credited minutes, 7-day breakdown, and daily streak (25+ credited minutes/day) appear on **Today’s plan**.
5. **Roadmap (`/roadmap`)**: The expanded Data Engineering track spans 5 modules and 14 skills (13 required + 1 optional next-steps skill) built around one end-to-end project (`customers.csv` + `orders_raw.csv` -> Python validation -> idempotent SQLite load -> SQL reporting & failure diagnosis). Signed-in learners can mark skills complete, add them to today’s plan, start linked focus sessions, or click **Customize roadmap** to fork an isolated private snapshot.
6. **My Roadmap (`/my-roadmap`, `/my-roadmap/[id]`)**:
   - Forking uses a retry-safe `Idempotency-Key` and pins the snapshot to the published source release (`source_release_id`, `source_version`) so future official releases never mutate your personal roadmap.
   - Add custom steps (placing them anywhere or before a target step), override copied step titles, reorder the list, toggle required/optional or hide/restore steps without losing notes or historical canonical completion, attach/remove private YouTube links, write plain-text per-step notes, and check off copied or custom progress.
7. **Study Rooms (`/rooms`, `/rooms/[roomId]`)**:
   - Signed-in learners can browse names and member counts and request access. Owners and admins decide requests. Existing invitation links still work. Apply the additive room requests migration before rolling out this update.
   - Rooms (max **50 active members** enforced atomically in PostgreSQL) with roles (`owner`, `admin`, `member`), moderation (`remove`, `ban`, `unban`, `promote_admin`, `demote_member`, `transfer_owner`), and SHA-256 hashed invite tokens (plaintext tokens are never stored in the database or URLs for creators — only `?invite=` redemption links shared by members).
   - **Live update strategy**: Notice `supabase/config.toml` keeps Realtime disabled locally (`[realtime] enabled = false`), so room status and chat use **member-authorized polling every 2.5 seconds (`ROOM_POLL_MS = 2500`)** via `GET /api/v1/rooms/:roomId` (pauses when backgrounded, refreshes on tab focus, deduplicates messages by ID, stops immediately and clears private state if membership ends).
   - **Integrated single focus timer**: Starting focus inside a room passes `roomId` to `start_focus`, sharing only display name, role, studying/paused/idle status, and deadline with room peers — never private task titles, roadmap steps, or notes. Leaving, being removed, or being banned immediately detaches the room session so zero post-removal time is credited to the room.
   - **Standings & Hall of Fame**: View room-local daily and weekly standings (competition ranking `1, 1, 3` with zero-time members unranked), hide yourself from a room’s standings anytime for wellbeing, accept updated room rules before starting new room sessions or chat, and browse immutable finalized weekly snapshots in **Hall of Fame** alongside system recap chat announcements.
8. **Study Buddies (`/buddies`)**: Generate single-use SHA-256 hashed buddy invite links (no public profile lookup), opt in per buddy to share official canonical track skills or weekly focus totals (both default OFF), compare official published track progress side-by-side, or remove/block immediately.
9. **Analytics & Goals (`/analytics`)**: Inspect Day/7-day/30-day focus breakdowns with equivalent-period deltas, an accessible 91-day heatmap (with numeric list fallback), daily plan completion % (0 scheduled = "No plan", never 100%), official track mastery, and configurable effective-dated daily streak goals.
10. **Profile (`/settings`) & Notifications**: Change your display name, preferred language, or IANA time zone, and review in-app notifications (buddy connections, weekly room recaps, and room moderation) from the header bell.

The curriculum videos come from Elzero Web School’s Arabic Python & MySQL courses (verified live via YouTube oEmbed; editorial human review tracking uses `resources.link_verified_at` and `resources.reviewed_at`).

## Orders Pipeline Dataset, Starter Kit & Capstone Checks

All downloadable files live under `public/curriculum/orders-pipeline/`:

- `public/curriculum/orders-pipeline/orders_raw.csv` — 12 fictional order rows containing a deliberate duplicate (`ORD-1001`), malformed/negative values, an unknown customer FK, and a missing required field.
- `public/curriculum/orders-pipeline/customers.csv` — 5 fictional customers (`retail` and `business` segments).
- `public/curriculum/orders-pipeline/data_dictionary.md` — Column types, money representation (integer piastres), validation policy, and expected Run 1 / Run 2 outcomes.
- `public/curriculum/orders-pipeline/starter_pipeline.py` — Learner starter scaffold with `TODO` steps and CLI `--db` / `--data-dir` arguments.
- `public/curriculum/orders-pipeline/solution/reference_pipeline.py` — Worked reference implementation (explicitly marked as a spoiler in the capstone UI).

Run the reference capstone verification script (executes Run 1 and Run 2 against a temporary SQLite database and asserts exact counts and deterministic totals):

```sh
npm run verify:capstone
```

Expected output covers 12 source rows, 4 rejected rows, 7 stored orders (`194100` piastres / `1941.00 EGP` accepted; `6` paid orders totaling `170100` piastres / `1701.00 EGP`; `business` = `126100` piastres, `retail` = `44000` piastres), and 0 new inserts + 8 duplicates on the second run.

## Curator & Admin Editorial Workspace (`/studio`)

Curators and administrators can manage releases through `/studio` without touching SQL or redeploying the app:

- **Role model**:
  - `learner` (default): reads published releases, tracks personal progress, tasks, and focus sessions. Cannot read or edit drafts.
  - `curator`: can read studio tracks, create draft releases from published releases, edit modules/skills/bilingual text/exercises/answer checks/prerequisites/resources (with optimistic-concurrency stale-edit conflict detection), preview drafts in English & Arabic, run server validation, and submit drafts for review (`ready_for_review`). Cannot self-publish.
  - `admin`: has all curator permissions plus returning a draft to `editing` and atomically publishing a `ready_for_review` (or validated) release as live (`publish_draft_release`).

### Granting a local development role

Never auto-promote signups. To assign `curator` or `admin` to an existing local account in Docker Postgres:

```sh
node scripts/grant-role.mjs learner@example.com admin
node scripts/grant-role.mjs editor@example.com curator
# Or revoke:
node scripts/grant-role.mjs editor@example.com curator --revoke
```

Once signed in with `curator` or `admin`, a **Studio** link appears in the navigation bar leading to `/studio`.

### Editorial workflow

1. Open `/studio`, inspect the live release version, and choose **New draft from live** (or open an existing draft).
2. Edit modules, skills, EN/AR titles, descriptions, outcomes, exercises, answer checks, prerequisites, and YouTube links, then click **Save draft**. If another editor saved a newer revision, the API rejects stale writes with `409 Conflict`.
3. Click **Validate draft** to check cycles, orphan prerequisite endpoints, missing bilingual content, incomplete required exercises/checks, and YouTube URL rules.
4. Open **Preview (EN/AR)** in the workspace to inspect the draft inside the real learner `RoadmapView` before guests see anything.
5. Curators click **Submit for review**; admins click **Publish release** to run an atomic single-transaction validation and release switch, appending an entry to `editorial_audit`.

## API surface (`/api/v1`)

- `GET /tracks`, `GET /tracks/:id/map` — **public** read-only endpoints for published roadmaps and skills (progress included only when signed in; drafts remain hidden).
- `GET /me`, `PATCH /me`, `PATCH /me/goal` — learner profile, locale, IANA timezone, read-only server roles, and effective-dated daily focus goal.
- `GET /tasks`, `POST /tasks`, `PATCH /tasks/:id`, `DELETE /tasks/:id`, `POST /tasks/reschedule-overdue` — authenticated task planner CRUD & optimistic concurrency.
- `POST /sessions`, `GET /sessions/active`, `POST /sessions/:id/heartbeat`, `POST /sessions/:id/actions` — server-timed focus session lifecycle.
- `GET /analytics` — local-date focus buckets, totals, freshness, and effective goal across a bounded date range.
- `PUT /progress/skills/:id` — canonical skill progress for signed-in learners.
- `GET /personal-roadmaps`, `POST /personal-roadmaps`, `GET /personal-roadmaps/:id`, `PATCH /personal-roadmaps/:id`, `POST /personal-roadmaps/:id/nodes/:nodeId/resources`, `DELETE /personal-roadmaps/:id/resources/:resourceId`, `PUT /personal-roadmaps/:id/nodes/:nodeId/note`, `PUT /personal-roadmaps/:id/nodes/:nodeId/progress` — strict owner-only personal roadmap operations.
- `GET /rooms`, `POST /rooms`, `POST /rooms/invites/preview`, `POST /rooms/invites/join`, `GET /rooms/:roomId`, `PATCH /rooms/:roomId`, `POST /rooms/:roomId/invite`, `POST /rooms/:roomId/messages`, `POST /rooms/:roomId/members`, `GET /rooms/:roomId/leaderboard`, `GET /rooms/:roomId/results`, `POST /rooms/:roomId/rules/accept`, `PATCH /rooms/:roomId/preferences` — authenticated study room lifecycle, hashed invites, rules acceptance, moderation, bounded chat, daily/weekly standings, and Hall of Fame.
- `GET /buddies`, `POST /buddies/invites`, `DELETE /buddies/invites/:inviteId`, `POST /buddies/invites/accept`, `PATCH /buddies/:friendshipId/sharing`, `GET /buddies/:friendshipId/compare`, `POST /buddies/blocks`, `DELETE /buddies/blocks` — privacy-first study buddies with opt-in sharing and immediate blocking.
- `GET /notifications`, `POST /notifications` — in-app notifications list and mark-as-read.
- `GET /studio/tracks`, `POST /studio/tracks/:id/drafts`, `GET /studio/releases/:id`, `PATCH /studio/releases/:id`, `GET /studio/releases/:id/preview`, `POST /studio/releases/:id/validate`, `POST /studio/releases/:id/submit`, `POST /studio/releases/:id/publish` — authenticated staff endpoints enforcing `curator` / `admin` roles in API routes and Postgres RLS/RPCs.

## Verification

```sh
npm run qa:content
npm run verify:capstone
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

See [docs/RELEASE_RUNBOOK.md](docs/RELEASE_RUNBOOK.md) for the pre-launch Go/No-Go checklist, backup & restore drill procedure, incident response playbook, and pilot protocol.

- `npm run verify:capstone` runs `scripts/verify-capstone.py` twice against a clean temp SQLite DB using `public/curriculum/orders-pipeline/orders_raw.csv` and `customers.csv`.
- `npm test` runs pure domain unit tests (`tests/unit`) and PGlite Postgres integration tests (`tests/integration`: `foundation.test.mjs`, `curriculum-upgrade.test.mjs`, `editorial.test.mjs`, `personal-roadmaps.test.mjs`, `study-rooms.test.mjs`) verifying RLS isolation, canonical skill preservation across upgrades, atomic publication, failed publish rollback, stale revision conflicts, personal map snapshots, room RBAC/bans/detachment, and a real concurrent 50-seat join race test against local Docker PostgreSQL.
- `npm run test:e2e` runs Playwright on port `3100` (`PATHLY_E2E_PORT`) with an isolated disposable track (`e2e-track-*`) for Studio plus full two-account E2E journeys for My Roadmap (`personal-roadmap.spec.ts`) and Study Rooms (`rooms.spec.ts`), leaving `data-engineering` untouched.

## Staging handoff

Use a separate Supabase project for staging. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the web build and set `PATHLY_APP_ORIGIN` to the public HTTPS origin. Configure the staging site URL and apply migrations in order. Schedule `public.reconcile_focus_sessions()` every minute and `public.finalize_due_room_weeks()` every 5 minutes via Supabase Cron so abandoned sessions settle and closed room weeks publish one idempotent recap snapshot promptly. Assign staging staff roles strictly through privileged Postgres access (never via signup metadata or client APIs). For email confirmation, use `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` in the confirmation template.

## Delivery boundary

The underlying V1 feature set covers English/Arabic RTL-LTR guest & signed-in workspace, dark/light themes, 14-skill Orders Pipeline Data Engineering curriculum with verified capstone & Content QA (`npm run qa:content`), `/studio` curator/admin editor & video issue queue, private personal roadmaps (`/my-roadmap`), study rooms with invitations and moderated requests (`/rooms`, `/rooms/[roomId]`) with daily/weekly standings, Hall of Fame, weekly recap automation, muting, message deletion, reporting & archiving, privacy-first study buddies (`/buddies`), in-app notifications, personal analytics & effective-dated daily goals (`/analytics`), personal task planner, server-timed focus sessions/streaks, controlled avatar uploads with EXIF stripping, personal data export & account erasure (`/settings`), `/privacy` & `/terms`, security/CSP headers, `/api/v1/health`, and [docs/RELEASE_RUNBOOK.md](docs/RELEASE_RUNBOOK.md). Post-V1 (P1/P2) roadmap items include additional official tracks (Data Analysis, Data Science, AI/ML), recurring tasks/subtasks, and resource suggestions.
