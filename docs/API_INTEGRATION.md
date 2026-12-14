# Service integration and remaining work

The mobile API remains at `https://pathly-sandy.vercel.app/api/v1`. The web client continues to use same-origin `/api/v1` routes and the existing session-aware Supabase server client. The room directory adds a forward migration for request storage, membership cleanup and two authenticated functions. Existing API handlers, Supabase configuration, environment variable names, production domains and deployment settings are unchanged. Legacy cookie, storage and package names remain valid. Browser preferences added by this UI use separate keys.

## Connected features

| Workflow | Data source and behavior |
| --- | --- |
| Identity | Existing Supabase email/password signup, login, confirmation, logout and session handling. New web recovery actions use the existing client, `resetPasswordForEmail`, the PKCE code exchange and `updateUser`. |
| Planner | Existing task queries and `/api/v1/tasks` commands. The same revision and idempotency behavior covers task editing, completion, reorder, move, archive and creation. A duplicate is a separate task. The planner reads all unarchived items in ordered batches of 500, using the task ID to break ties. Board moves use the same revision-checked PATCH as list edits. |
| Calendar | Selected-month task due dates and daily totals from `my_focus_days`. A selected date opens that day's planner. |
| Timer | The server still manages the signed-in session, lease, heartbeat, pause, resume and credited time through the existing session endpoints. A room, task or skill can be linked using the existing fields. |
| Progress | Existing analytics RPCs, goal history and `GET /api/v1/analytics` supply daily focus, streaks and date ranges. Session history reads the last 100 completed or interrupted sessions and their intervals under the current account. Display names depend on accessible task and room records. |
| Achievements | Current completed session, task and skill counts, streaks and room memberships drive badges. Changing the underlying progress can change the displayed badge. |
| Rooms and buddies | Signed-in search covers memberships and the room directory. Invite redemption, chat, presence polling, standings, Hall of Fame, moderation, privacy settings and buddy sharing retain their existing permissions. Room members see focus status while task titles stay private. |
| Learning and accounts | Published and private roadmaps, course progress, resources, Studio, notification state, profile editing, avatar upload, data export and erasure still use the existing services. |

## Stored in the browser

Guest tasks and timers remain local to the browser profile, including after sign-in. Guest time and breaks add no credited minutes. Guest data is visible when anyone next uses guest mode in that browser profile. Clearing site data removes it. The sidebar, tour dismissal, focus presets, cycle count, break preferences, sound and scene choices are device preferences. The rolling seven-day goal is keyed by user in browser storage. The existing daily goal remains server-backed.

## Dependencies and scope

- **Email recovery** needs a functioning Supabase mailer, the intended web origin and an allowed `/reset-password` return URL. The PKCE link should open in the same browser. Verify these in staging before release. The project configuration was left intact. No social identity provider was enabled.
- **Room discovery** requires [the room request migration](../supabase/migrations/20261215000100_room_requests.sql) before releasing the new web build. It makes existing active room names and counts visible to signed-in users. Review this change with owners before release. Membership, chat, descriptions, private study data and invite tokens remain restricted. Legacy invite redemption still works. Owners and admins can decide pending requests in the room. A decline permits another request after one hour. Rooms with rules require the approved applicant to accept the current version. Capacity is checked under the same room lock as invite redemption. Unread markers are per account and room in this browser. The count covers messages loaded in the active room, with no background push service.
- **Shared state** for synchronized room timers, permanent awards, cross-device weekly goals, push subscriptions, recurring tasks, categories, tags, favorites, subtasks or scheduled time blocks would require additional persistence or service work. No speculative mobile fields were introduced.
- **Remaining interface work** includes archive undo and automatic break transitions. Breaks currently start on user choice. The initial tour is optional so guests can proceed directly to the workspace.
- **Release verification** still needs the mobile team's independent client run and staging validation. No production requests or deployment are required for local QA.
