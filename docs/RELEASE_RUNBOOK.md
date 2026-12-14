# Focuzzz Release Runbook, Go/No-Go Checklist & Incident Playbook

This operational runbook implements Sprint S7 release governance from `Pathly_Technical_Design_and_Product_Specification.pdf` (Sections 33–36).

---

## 1. Pre-Launch Go / No-Go Checklist

Every box below must be green before opening pilot or production traffic:

- [ ] **Automated Verification Gate**
  - `npm run qa:content` passes (all migrations apply cleanly from empty DB, seed is idempotent, published Data Engineering release passes DAG & bilingual validation, every skill has a valid YouTube ID, all dataset files exist, cron-only RPCs are locked down).
  - `npm run verify:capstone` passes (Orders Pipeline Run 1 & Run 2 exact totals & idempotency).
  - `npm run lint` and `npm run typecheck` pass with 0 errors.
  - `npm test` passes (unit, integration, RLS negative suite, competition, buddies, release-readiness, and 50-seat concurrent Postgres join test).
  - `npm run build` passes cleanly.
  - `npm run test:e2e` passes against local production build.
- [ ] **Database & Environment Hygiene**
  - Separate Supabase projects for staging and production; zero production PII copied into staging/test.
  - Forward migrations applied in order (`supabase migration up`).
  - `PATHLY_APP_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` verified for target HTTPS origin.
  - Staff roles (`curator`, `admin`) granted strictly via privileged SQL; MFA enabled on all staff accounts.
  - Supabase Cron schedules active:
    - Every 1 minute: `select public.reconcile_focus_sessions();`
    - Every 5 minutes: `select public.finalize_due_room_weeks(120);`
- [ ] **Security, Privacy & Legal**
  - Security headers & CSP active via `next.config.ts` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, YouTube-scoped CSP).
  - `/privacy` and `/terms` reviewed and live.
  - Avatar upload enforces 2 MB cap, JPEG/PNG/WebP magic-byte verification, EXIF stripping, and controlled visibility (`can_view_avatar`).
  - Data export (`GET /api/v1/me/export`) and account deletion (`POST /api/v1/me/delete`) verified end-to-end.
  - In-room reporting (`room_reports`) and broken video reporting (`resource_reports`) verified in `/studio`.
- [ ] **Observability & Health**
  - Synthetic uptime monitor polling `GET /api/v1/health` (alert on `status !== "ok"` or 5xx spike).
  - Alerting configured for missed weekly recap cron, elevated 5xx, and database connection saturation.
  - Named operational owner assigned for pilot launch.

---

## 2. Backup & Restore Drill (Target: RPO <= 24h, RTO <= 4h)

Run before public launch and quarterly thereafter on a **disposable staging project** (never overwrite production):

1. **Snapshot backup**: Verify daily automated PostgreSQL backup exists in Supabase Dashboard (or take a logical dump with `pg_dump --format=custom --no-owner`).
2. **Restore into staging**: Restore snapshot into a fresh staging Postgres instance and apply any pending forward migrations.
3. **Verify integrity**:
   - Check row counts on `profiles`, `tracks`, `roadmap_releases`, `tasks`, `study_sessions`, `focus_intervals`, `study_rooms`, `weekly_results`.
   - Run `select public.reconcile_focus_sessions();` and `select public.finalize_due_room_weeks(120);` — confirm zero duplicate `weekly_results` or duplicate system messages.
   - Verify `GET /api/v1/health` returns `{ status: "ok", dbReachable: true }`.
4. **Record drill timing**: Log total elapsed restore + verification minutes to confirm RTO <= 4 hours.

---

## 3. Incident Response Playbook

| Incident | Immediate Containment & Recovery |
| --- | --- |
| **Leaderboard incorrect** | 1. Pause `finalize_due_room_weeks` cron if active.<br>2. Preserve raw `study_sessions` and `focus_intervals` (source of truth).<br>3. Inspect room timezone / interval boundaries via `room_leaderboard(room_id, period, date)`.<br>4. If a finalized snapshot requires audited correction, log the reason in `room_audit` and notify affected room members. |
| **Private data exposure** | 1. Disable affected route or deploy hotfix immediately.<br>2. Revoke compromised sessions/invites (`rotate_room_invite` / `revoke_buddy_invite`) and rotate credentials if needed.<br>3. Preserve request logs (`X-Request-Id`) and audit trails.<br>4. Assess user notification obligations. |
| **Weekly recap cron missed** | 1. Inspect Supabase Cron job logs for errors.<br>2. Re-run `select public.finalize_due_room_weeks(120);` (or `select public.finalize_room_week('<room_id>', '<week_start>', 120);` for older missed weeks).<br>3. Because `weekly_results(room_id, week_start)`, `room_messages(weekly_result_id)`, and `notifications(user_id, dedupe_key)` enforce uniqueness, replay is strictly idempotent. |
| **YouTube embed failures** | 1. Learners already have an explicit **Open on YouTube** fallback and **Report issue** button (`VID-03`).<br>2. Curators triage open reports in `/studio` -> **Reported video issues**, replace broken URLs in a new draft release, validate, and publish. Never attempt to bypass YouTube embed restrictions. |
| **Deployment regression** | 1. Roll back web deployment to the previous healthy build.<br>2. Never run destructive down-migrations that drop user data; apply a backward-compatible forward fix instead. |

---

## 4. Pilot Protocol (10–20 Learners)

1. Recruit 10–20 target learners across Arabic RTL and English LTR preferences.
2. Validate first-open flow: guest exploration -> optional signup -> creating today's tasks -> starting a focus session -> completing a Data Engineering skill.
3. Run at least one **full weekly room cycle** (Monday 00:00 -> next Monday 00:00 in room timezone) and confirm:
   - `>= 70%` of pilot learners can find and start their next skill without help.
   - `100%` of weekly cron runs produce at most one recap snapshot and one system message per room/week.
   - Zero unresolved Severity-1 or Severity-2 defects.

---

## 5. Postmortem Template

```markdown
# Incident Postmortem — YYYY-MM-DD — <Short Title>
- **Owner:** <Name>
- **Severity:** Sev-1 / Sev-2 / Sev-3
- **Duration:** <Start UTC> to <End UTC> (<Minutes>)
- **User Impact:** <Who was affected and how>
- **Root Cause:** <Technical cause>
- **Detection:** <Alert / user report / healthcheck>
- **Timeline:** <Key UTC timestamps>
- **Action Items:**
  - [ ] Prevent recurrence (<owner>, <due date>)
  - [ ] Add regression test (<owner>, <due date>)
```
