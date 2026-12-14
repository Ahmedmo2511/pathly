# Focuzzz web workspace

## Local preview

Use Node.js 22.18+, Python 3.11+ and Docker Desktop with Linux containers. With dependencies installed and an up-to-date local database, run `npm run dev` from the root and visit [the workspace](http://127.0.0.1:3000). See the [README](../README.md) for first-time setup. Keep test credentials and Supabase keys out of source control. The [component gallery](http://127.0.0.1:3000/design-system) is available in development.

Guests can explore the catalog, add local tasks and time a session immediately. The four-step tour is optional. Finishing or skipping hides the invitation in that browser. Reopen it from **Quick tour**. Use the header to switch language and light or dark mode. Settings also offers device mode.

## Implementation map

| Area | Files and decisions |
| --- | --- |
| Shell | `src/app/layout.tsx` sets language, direction, metadata, fonts and theme. `src/app/(workspace)/layout.tsx` loads active focus, roles and notifications. `src/shared/navigation.tsx` handles desktop and touch navigation, search and keyboard help. |
| Appearance | `src/app/globals.css` imports `tokens.css` and preserves learning and studio styles. `workspace.css`, `product.css` and `screens.css` cover navigation, product components and individual screens. Brand assets live in `public/brand`. |
| Entry | `src/app/sign-in` wraps the existing login and signup actions and adds email recovery. `src/app/reset-password` handles return visits. `(workspace)/onboarding` supplies the tour. Loading and route errors use app-level boundaries. |
| Planning | `(workspace)/page.tsx`, `/tasks` and `/calendar` share `src/modules/planner/planner.tsx`. This replaces the separate daily-plan and task-board views. The task row keeps less common operations in its options dialog. `src/modules/planner/board.tsx` groups open tasks by date and completed tasks by state. The browser remembers the selected view. |
| Timer | `src/modules/focus/focus-provider.tsx` owns the active session across route changes. `focus-timer.tsx` renders hero, full and compact views. Breaks use a separate local timing path. |
| Progress | `src/modules/analytics` supplies daily metrics, range summaries, history, charts and badges. `/achievements` reads current milestones. `/analytics` retains the daily goal and heatmap. |
| Collaboration | `src/modules/rooms` renders searchable memberships, a directory with join requests, invitations, live status, floating chat, standings and role controls. Existing buddy sharing, reporting and notification services remain in use. |
| Learning | `/roadmap`, `/my-roadmap` and `/studio` retain published content, private customization, datasets, lessons, answer checks, editorial access and moderation. |
| Personalization | `/settings` keeps profile, avatar, timezone, export and erasure. `/preferences` groups theme, language, timer settings and account links. |

Use **Ctrl/⌘ + K** for navigation search, **N** for task entry, **?** for help, **Space** with the timer panel focused to toggle it and **Escape** to dismiss dialogs or leave the expanded timer. Ordinary text entry stays inside the active field.

## Browser captures

These are viewport captures with disposable local accounts. The empty statistics belong to a new account. All displayed tasks and the sample room were created through the app.

| Area | Captures |
| --- | --- |
| Entry | [Guest](screens/guest.png) · [Sign in](screens/sign-in.png) · [Arabic RTL](screens/arabic.png) |
| Desktop | [Light](screens/dashboard.png) · [Dark](screens/dashboard-dark.png) |
| Smaller screens | [Tablet](screens/tablet.png) · [Mobile](screens/mobile.png) · [Mobile dark](screens/mobile-dark.png) |
| Productivity | [Timer](screens/focus.png) · [List](screens/tasks.png) · [Board](screens/task-board.png) · [Board in dark mode](screens/task-board-dark.png) · [Calendar](screens/calendar.png) |
| Progress | [Analytics](screens/analytics.png) · [Achievements](screens/achievements.png) · [Roadmap](screens/roadmap.png) |
| Account and social | [Profile](screens/settings.png) · [Rooms](screens/rooms.png) · [Room directory](screens/directory.png) · [Floating chat](screens/room-chat.png) |

See [backend boundaries and remaining work](API_INTEGRATION.md), [design system](DESIGN_SYSTEM.md) and [verification results](TESTING.md).
