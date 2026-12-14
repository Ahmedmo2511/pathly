# Focuzzz design system

Run `npm run dev` and open [/design-system](http://127.0.0.1:3000/design-system). This development-only page includes the brand downloads, type samples, colors, icons, form controls, state selector, dialog, timer, badge, progress charts and a room card. The sample values are confined to the gallery. The timer uses the workspace provider, so use a guest window for demonstrations. Production builds return a missing page for this route.

## Theme and foundations

The [token sheet](../src/app/tokens.css) defines a purple scale from 50 through 950. Prefer semantic variables in components. The root layout reads the saved cookie, then an early script resolves device mode and persisted sidebar state. A fresh visitor gets light mode. Use the sun or moon in the header to override the theme, or choose device mode on [/preferences](http://127.0.0.1:3000/preferences).

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--paper` | #F7F5FF | #09052B | Workspace |
| `--surface` | #FFFFFF | #151139 | Panels |
| `--ink` | #09052B | #FFFFFF | Headings and body |
| `--muted` | #68657E | #C5BFDA | Dates and supporting text |
| `--accent` | #7029F5 | #C39FFF | Links and icons |
| `--primary-bg` | #7029F5 | #7029F5 | Main action with white text |
| `--soft` | #F0E9FF | #332467 | Selected navigation and tags |

Use 4, 8, 16, 24 and 32 px spacing tokens. Radii run from 8 through 12, 20 and 28 px. Reserve the largest radius for the focus scene and major surfaces. Use the small shadow for panels, medium for elevated controls and large for dialogs. Body copy defaults to 15 px with 1.55 line height. Use 12–14 px for captions, stronger 600/700 weights for hierarchy, and the existing Lucide icon set. See the [brand guide](BRAND_GUIDELINES.md) for graphics.

## Component library

| Component or class | When to use it |
| --- | --- |
| `Brand`, `Navigation`, `ThemeToggle`, `Language` | Shared identity, navigation and appearance controls in `src/shared` |
| `.panel`, `.stack`, `.panel-title`, `.detail-actions` | Group related content, align a title with its action and allow controls to wrap |
| `.primary`, `.secondary`, `.quiet`, `.icon-btn` | Use a native button for an action, a link for navigation and an accessible name for each icon-only control |
| `Modal` | Native dialog with an accessible title, Escape and backdrop closing. Mark initial focus with `data-first` and provide translated close text |
| `Planner`, `Board`, `TaskRow`, `CalendarView` | Create, complete, reschedule and edit tasks from multiple routes with the same mutation behavior |
| `FocusTimer`, `FocusOptions`, `Completion` | Render and control the shared timer, set durations and offer the next break |
| `Bars`, `Ring`, `Medal` | Show focus totals, goal completion and achievement thresholds alongside numeric text |

Use visible labels and keep explanatory text with errors. Pair color with text or a shape for state. Preserve the focus indicator, reduced-motion styles and native keyboard behavior. Localize with `words(lang, ar, en)`, use logical CSS properties and isolate mixed-direction user text.

## Responsive behavior

- Above 1024 px the sidebar is 246 px wide and collapses to 84 px. The dashboard puts tasks beside focus progress.
- From 741 through 1024 px an 80 px icon rail leaves more room for content. Analytics and roadmap grids stack.
- At 740 px and below the five-item bottom bar and a menu replace the sidebar. The workspace reserves bottom safe-area space. The task list comes directly after the timer.
- At 370 px and below check compact controls with long names, large digits and both languages. Avoid adding fixed minimum widths to panels.

See [screen captures and feature map](UI_ARCHITECTURE.md) and [test coverage](TESTING.md).
