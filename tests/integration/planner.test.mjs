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

test("create_task uses profile timezone for default date, increments sort_order, and handles idempotency", async () => {
  const k1 = randomUUID();
  const k2 = randomUUID();

  const expectedCairoToday = (
    await db.query("select (now() at time zone 'Africa/Cairo')::date::text as d")
  ).rows[0].d;

  const t1 = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'First task',null,2::smallint,1800,$2)", [
        k1,
        skill,
      ]),
    )
  ).rows[0];

  assert.equal(t1.due_date.toISOString().slice(0, 10), expectedCairoToday);
  assert.equal(t1.priority, 2);
  assert.equal(t1.estimate_seconds, 1800);
  assert.equal(t1.skill_id, skill);
  assert.equal(Number(t1.sort_order), 1024);

  const t1Retry = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'First task')", [k1]),
    )
  ).rows[0];
  assert.equal(t1Retry.id, t1.id);

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Different title')", [k1]),
    ),
    { code: "PT409" },
  );

  const t2 = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Second task')", [k2]),
    )
  ).rows[0];
  assert.equal(Number(t2.sort_order), 2048);
});

test("create_task rejects invalid or unpublished skills with PT404", async () => {
  const draftSkill = (
    await db.query(
      "insert into skills(slug,title,description,exercise) values('unpublished-s','Draft','D','E') returning id",
    )
  ).rows[0].id;

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Linked',null,0::smallint,null,$2)", [
        randomUUID(),
        draftSkill,
      ]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Missing',null,0::smallint,null,$2)", [
        randomUUID(),
        randomUUID(),
      ]),
    ),
    { code: "PT404" },
  );
});

test("update_task, move_task, and archive_task enforce revisions and owner isolation", async () => {
  const a1 = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Alpha','2026-12-20',1::smallint,600,null)", [
        randomUUID(),
      ]),
    )
  ).rows[0];
  const a2 = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1,'Beta','2026-12-20',3::smallint,null,null)", [
        randomUUID(),
      ]),
    )
  ).rows[0];

  // Stale revision rejected
  const updated = (
    await asUser(alice, (tx) =>
      tx.query(
        "select * from update_task($1,1,'Alpha edited',null,3::smallint,null,true,null)",
        [a1.id],
      ),
    )
  ).rows[0];
  assert.equal(updated.title, "Alpha edited");
  assert.equal(updated.priority, 3);
  assert.equal(updated.estimate_seconds, null);
  assert.equal(updated.revision, 2);

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from update_task($1,1,'Stale')", [a1.id]),
    ),
    { code: "PT409" },
  );

  // Move Beta up -> swaps sort_orders with Alpha
  const movedBeta = (
    await asUser(alice, (tx) =>
      tx.query("select * from move_task($1,$2,'up')", [a2.id, a2.revision]),
    )
  ).rows[0];
  assert.equal(movedBeta.sort_order, a1.sort_order);
  assert.equal(movedBeta.revision, a2.revision + 1);

  const alphaAfterMove = (
    await asUser(alice, (tx) =>
      tx.query("select * from tasks where id=$1", [a1.id]),
    )
  ).rows[0];
  assert.equal(alphaAfterMove.sort_order, a2.sort_order);
  assert.equal(alphaAfterMove.revision, updated.revision + 1);

  // Bob cannot update, move, or archive Alice's task
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select * from update_task($1,$2,'Hijack')", [
        a1.id,
        alphaAfterMove.revision,
      ]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select * from move_task($1,$2,'down')", [
        a1.id,
        alphaAfterMove.revision,
      ]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select * from archive_task($1,$2)", [
        a1.id,
        alphaAfterMove.revision,
      ]),
    ),
    { code: "PT404" },
  );

  // Archive then update -> PT404
  const archived = (
    await asUser(alice, (tx) =>
      tx.query("select * from archive_task($1,$2)", [
        a1.id,
        alphaAfterMove.revision,
      ]),
    )
  ).rows[0];
  assert.ok(archived.archived_at);

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from update_task($1,$2,'After archive')", [
        a1.id,
        archived.revision,
      ]),
    ),
    { code: "PT404" },
  );
});

test("reschedule_overdue moves only own open overdue tasks to local today", async () => {
  const cairoToday = (
    await db.query("select (now() at time zone 'Africa/Cairo')::date::text as d")
  ).rows[0].d;

  const inserted = (
    await db.query(
      `insert into public.tasks(user_id, request_id, title, due_date, state, completed_at, sort_order)
       values
         ($1, gen_random_uuid(), 'Alice overdue open', (($3::date) - 2), 'open', null, 1024),
         ($1, gen_random_uuid(), 'Alice overdue done', (($3::date) - 1), 'completed', now(), 2048),
         ($2, gen_random_uuid(), 'Bob overdue open', (($3::date) - 3), 'open', null, 1024)
       returning id, title, due_date::text, state`,
      [alice, bob, cairoToday],
    )
  ).rows;

  const moved = (
    await asUser(alice, (tx) => tx.query("select reschedule_overdue() as n"))
  ).rows[0].n;
  assert.equal(moved, 1);

  const afterAliceOpen = (
    await asUser(alice, (tx) =>
      tx.query("select due_date::text as d, revision from tasks where id = $1", [
        inserted[0].id,
      ]),
    )
  ).rows[0];
  assert.equal(afterAliceOpen.d, cairoToday);
  assert.equal(afterAliceOpen.revision, 2);

  const afterAliceDone = (
    await asUser(alice, (tx) =>
      tx.query("select due_date::text as d from tasks where id = $1", [
        inserted[1].id,
      ]),
    )
  ).rows[0];
  assert.notEqual(afterAliceDone.d, cairoToday);

  const afterBobOpen = (
    await asUser(bob, (tx) =>
      tx.query("select due_date::text as d from tasks where id = $1", [
        inserted[2].id,
      ]),
    )
  ).rows[0];
  assert.notEqual(afterBobOpen.d, cairoToday);
});
