# Focuzzz verification

Completed locally on 14 December 2026 on `feature/focuzzz-ui-redesign`. The web build used Next.js 16.5.1. Browser automation used Chromium with local Supabase Auth, PostgREST and PostgreSQL. The original local database lacked `profiles.bio` when a test user signed up. Its schema was left untouched. A separate Docker project, `focuzzzqa`, used the existing migrations and seed on a fresh local database for browser tests. The repository's environment and Supabase configuration were left intact.

## Results

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed route generation and TypeScript checks |
| `npm run lint` | Passed ESLint |
| `npm test` | 48 unit and integration tests passed, including the local room capacity race |
| `npm run qa:content` | Passed curriculum checks across 14 migrations |
| `npm run verify:capstone` | Passed the data pipeline exercise |
| `npm run build` | Passed local production build |
| `npm run test:e2e` | 20 of 20 passed against the local production build |
| Responsive sweep | No document overflow beyond 1 px tolerance across 168 signed-in route and width combinations |
| Visual review | [19 screenshots](UI_ARCHITECTURE.md#browser-captures) including desktop, tablet, mobile, light, dark and Arabic RTL |
| Additional signed-in checks | A calendar task persisted after reload, the yearly range returned an empty history for a fresh account, a 32-minute preset persisted and both countdown and stopwatch sessions started and stopped |
| Development preview | Home loaded, the component gallery opened, Escape closed the dialog, recovery screens rendered and an unauthenticated reset without a code was rejected |

A signed-in board test verifies the PATCH response and reloads after moving a card to Upcoming, Completed and Today. Additional guest checks covered overdue rescheduling, search, checkbox completion and view persistence. Board edits fit at 320, 390, 768, 1024 and 1280 CSS pixels. The dark Arabic board was checked at 390 px. The new batched task query was exercised with small accounts. Its performance with thousands of records has not been measured.

The browser suite covers sign-in and validation, signup in both locales, guest and authenticated task persistence, authorization across accounts, countdown completion, pause and resume, break isolation, keyboard navigation, tour dismissal, themes, narrow screens, learning and downloads, roadmap customization, Studio publishing, rooms and removal, buddy privacy, daily goals, export and security headers. The Studio test can use `FOCUZZZ_TEST_CONTAINER` to select the isolated local Docker database. The default local container name remains supported.

The additional viewport sweep covered home, tasks, calendar, rooms, buddies, analytics, achievements, profile, preferences, personal roadmaps, focus, onboarding, roadmap and terms. Widths were 320, 360, 375, 390, 414, 430, 768, 820, 1024, 1280, 1440 and 1920 CSS pixels. The browser ran with reduced motion during this sweep. Width checks detect page overflow but cannot establish the usability of every control.

Selected token pairs measured 6.32 to 1 for white on purple, 19.66 to 1 for navy on white, 5.19 to 1 for muted text on lavender and 8.30 to 1 for dark-mode accent text on its panel. These measurements cover flat colors only.

## Repeating the checks

Follow [local setup](../README.md#run-locally) with a disposable local database at the current schema. Install the Playwright Chromium runtime if needed. Run the commands in the table in order. Use the same local Supabase environment for the build and browser run. Browser tests create users, tasks, rooms and a separate editorial test track. Keep them off shared staging and production services.

### This machine's isolated preview

The running [development preview](http://127.0.0.1:3183) uses the separate local API on port 56321. While that Docker stack and its temporary work directory still exist, the following PowerShell commands can restart the web server from the repository root in a fresh terminal. The settings apply to that terminal only. A clean dependency installation can remove the temporary work directory.

```powershell
$status = node node_modules/supabase/dist/supabase.js status --workdir node_modules/.cache/focuzzz-qa --output json 2>$null | ConvertFrom-Json
if ($status.API_URL -ne 'http://127.0.0.1:56321' -or !$status.PUBLISHABLE_KEY) { throw 'Separate local stack unavailable' }
$env:NEXT_PUBLIC_SUPABASE_URL = $status.API_URL
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $status.PUBLISHABLE_KEY
Remove-Variable status
npm.cmd run dev -- --port 3183
```

## Remaining verification

- The existing Content Security Policy blocks a React development-only debugging feature that uses dynamic evaluation. Development may show a warning. The policy was preserved. The production build passed the browser suite.
- Actual delivery of password recovery and confirmation email, the callback allowlist and same-browser code exchange still need staging checks.
- No physical-device testing, independent mobile client run, Safari/Firefox run, full screen-reader or WCAG audit, performance benchmark, production smoke test or deployment was performed.
- The [integration notes](API_INTEGRATION.md) list product capabilities that would require additional work.

## 15 December 2026 · Room requests and compact chat

The full Chromium suite passed 21 of 21 tests on the isolated local Supabase stack. A separate PGlite test covers applicant isolation, moderator privileges, duplicate requests, rejection cooldown, changed rules, approval, capacity and bans. The content check loaded 15 migrations. A manual Playwright check verified that signing up from the guest rooms page returns to the directory and the Arabic layout fits a 320 px viewport.

See the [mobile directory](screens/directory.png) and [open chat](screens/room-chat.png). The previous live-room capture predates the floating chat. This update has only been applied locally. See [integration notes](API_INTEGRATION.md) for the database prerequisite.
