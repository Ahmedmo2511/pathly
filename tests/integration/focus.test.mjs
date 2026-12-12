import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob, skill;

before(async () => {
  ({ db, asUser, alice, bob, skill } = await createDatabase());
});

after(async () => {
  await db.close();
});

test("start_focus is idempotent, prevents concurrent sessions, and isolates owners", async () => {
  const req1 = randomUUID();
  const task = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Focus task',null,0::smallint,null,$2)", [
        randomUUID(),
        skill,
      ]),
    )
  ).rows[0];

  const started = (
    await asUser(alice, (tx) =>
      tx.query("select start_focus($1,'countdown',1500,$2,null) as v", [
        req1,
        task.id,
      ]),
    )
  ).rows[0].v;

  assert.equal(started.state, "active");
  assert.equal(started.mode, "countdown");
  assert.equal(started.targetSeconds, 1500);
  assert.equal(started.taskId, task.id);
  assert.equal(started.skillId, skill);

  // Idempotent retry returns the same session
  const retry = (
    await asUser(alice, (tx) =>
      tx.query("select start_focus($1,'countdown',1500,$2,null) as v", [
        req1,
        task.id,
      ]),
    )
  ).rows[0].v;
  assert.equal(retry.id, started.id);

  // Conflicting idempotency key payload -> PT409
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select start_focus($1,'free',null,null,null)", [req1]),
    ),
    { code: "PT409" },
  );

  // Second concurrent session -> PT409
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select start_focus($1,'free',null,null,null)", [randomUUID()]),
    ),
    { code: "PT409" },
  );

  // Bob cannot start a session linked to Alice's task
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select start_focus($1,'free',null,$2,null)", [
        randomUUID(),
        task.id,
      ]),
    ),
    { code: "PT404" },
  );

  // Bob gets PT404 on Alice's session and sees 0 rows
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select focus_heartbeat($1)", [started.id]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select focus_action($1,'stop',1)", [started.id]),
    ),
    { code: "PT404" },
  );
  await asUser(bob, async (tx) => {
    assert.equal(
      (await tx.query("select * from study_sessions")).rows.length,
      0,
    );
    assert.equal(
      (await tx.query("select * from focus_intervals")).rows.length,
      0,
    );
  });

  // Pause -> Resume -> Stop transitions + stale revision PT409 + idempotent stop
  const paused = (
    await asUser(alice, (tx) =>
      tx.query("select focus_action($1,'pause',1) as v", [started.id]),
    )
  ).rows[0].v;
  assert.equal(paused.state, "paused");
  assert.equal(paused.revision, 2);

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select focus_action($1,'resume',1)", [started.id]),
    ),
    { code: "PT409" },
  );
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select focus_action($1,'pause',2)", [started.id]),
    ),
    { code: "PT409" },
  );

  const resumed = (
    await asUser(alice, (tx) =>
      tx.query("select focus_action($1,'resume',2) as v", [started.id]),
    )
  ).rows[0].v;
  assert.equal(resumed.state, "active");
  assert.equal(resumed.revision, 3);

  const stopped = (
    await asUser(alice, (tx) =>
      tx.query("select focus_action($1,'stop',3) as v", [started.id]),
    )
  ).rows[0].v;
  assert.equal(stopped.state, "completed");

  const repeatedStop = (
    await asUser(alice, (tx) =>
      tx.query("select focus_action($1,'stop',3) as v", [started.id]),
    )
  ).rows[0].v;
  assert.equal(repeatedStop.state, "completed");
});

test("lease expiry credits only through last heartbeat and allows a new session", async () => {
  const s = (
    await asUser(alice, (tx) =>
      tx.query("select start_focus($1,'free',null,null,null) as v", [
        randomUUID(),
      ]),
    )
  ).rows[0].v;

  // Backdate session start + interval start by 180s, last_heartbeat by 120s, lease_until by 30s in one transaction
  await db.transaction(async (tx) => {
    await tx.query(
      `update public.study_sessions
       set started_at = now() - interval '180 seconds',
           last_heartbeat_at = now() - interval '120 seconds',
           lease_until = now() - interval '30 seconds'
       where id = $1`,
      [s.id],
    );
    await tx.query(
      `update public.focus_intervals
       set started_at = now() - interval '180 seconds'
       where session_id = $1`,
      [s.id],
    );
  });

  const settled = (
    await asUser(alice, (tx) =>
      tx.query("select focus_heartbeat($1) as v", [s.id]),
    )
  ).rows[0].v;

  assert.equal(settled.state, "interrupted");
  assert.equal(settled.focusedSeconds, 60);

  // New session can now start
  const next = (
    await asUser(alice, (tx) =>
      tx.query("select start_focus($1,'countdown',300,null,null) as v", [
        randomUUID(),
      ]),
    )
  ).rows[0].v;
  assert.equal(next.state, "active");

  // Simulate countdown reaching 300s target while lease covers deadline
  await db.transaction(async (tx) => {
    await tx.query(
      `update public.study_sessions
       set started_at = now() - interval '320 seconds',
           last_heartbeat_at = now() - interval '15 seconds',
           lease_until = now() + interval '75 seconds'
       where id = $1`,
      [next.id],
    );
    await tx.query(
      `update public.focus_intervals
       set started_at = now() - interval '320 seconds'
       where session_id = $1`,
      [next.id],
    );
  });

  const completed = (
    await asUser(alice, (tx) =>
      tx.query("select focus_heartbeat($1) as v", [next.id]),
    )
  ).rows[0].v;
  assert.equal(completed.state, "completed");
  assert.equal(completed.focusedSeconds, 300);
});

test("security: anon and authenticated privileges on focus functions and reconcile_focus_sessions", async () => {
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      await tx.exec("select start_focus(gen_random_uuid(),'free')");
    }),
    { code: "42501" },
  );

  await assert.rejects(
    asUser(alice, (tx) => tx.query("select reconcile_focus_sessions()")),
    { code: "42501" },
  );
  await assert.rejects(
    asUser(alice, (tx) => tx.query("select focus_settle($1)", [randomUUID()])),
    { code: "42501" },
  );

  // Create an expired session for Bob and verify superuser reconcile settles it
  const bSess = (
    await asUser(bob, (tx) =>
      tx.query("select start_focus($1,'free',null,null,null) as v", [
        randomUUID(),
      ]),
    )
  ).rows[0].v;

  await db.query(
    `update public.study_sessions
     set started_at = now() - interval '200 seconds',
         last_heartbeat_at = now() - interval '100 seconds',
         lease_until = now() - interval '10 seconds'
     where id = $1`,
    [bSess.id],
  );
  await db.query(
    `update public.focus_intervals
     set started_at = now() - interval '200 seconds'
     where session_id = $1`,
    [bSess.id],
  );

  const reconciled = (await db.query("select reconcile_focus_sessions() as n"))
    .rows[0].n;
  assert.equal(reconciled, 1);

  const active = (
    await asUser(bob, (tx) => tx.query("select get_active_focus() as v"))
  ).rows[0].v;
  assert.equal(active, null);
});

test("my_focus_days splits intervals across local midnight in Africa/Cairo and zero-fills days", async () => {
  // Clean Alice's previous intervals so we can assert exact split numbers
  await db.query("delete from public.study_sessions where user_id = $1", [
    alice,
  ]);

  const sessId = randomUUID();
  // 2026-11-10 23:50:00 Africa/Cairo (UTC+2) -> 2026-11-11 00:20:00 Africa/Cairo
  // 600s on 2026-11-10, 1200s on 2026-11-11
  await db.query(
    `insert into public.study_sessions(
       id, user_id, request_id, mode, state, personal_timezone,
       started_at, ended_at, last_heartbeat_at, lease_until
     ) values (
       $1, $2, gen_random_uuid(), 'free', 'completed', 'Africa/Cairo',
       '2026-11-10 23:50:00 Africa/Cairo'::timestamptz,
       '2026-11-11 00:20:00 Africa/Cairo'::timestamptz,
       '2026-11-11 00:20:00 Africa/Cairo'::timestamptz,
       '2026-11-11 00:20:00 Africa/Cairo'::timestamptz
     )`,
    [sessId, alice],
  );
  await db.query(
    `insert into public.focus_intervals(session_id, user_id, started_at, ended_at, close_reason)
     values (
       $1, $2,
       '2026-11-10 23:50:00 Africa/Cairo'::timestamptz,
       '2026-11-11 00:20:00 Africa/Cairo'::timestamptz,
       'stop'
     )`,
    [sessId, alice],
  );

  const rows = (
    await asUser(alice, (tx) =>
      tx.query(
        "select local_date::text as d, focus_seconds::int as s from my_focus_days('2026-11-09','2026-11-12')",
      ),
    )
  ).rows;

  assert.deepEqual(rows, [
    { d: "2026-11-09", s: 0 },
    { d: "2026-11-10", s: 600 },
    { d: "2026-11-11", s: 1200 },
    { d: "2026-11-12", s: 0 },
  ]);
});
