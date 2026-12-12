import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase } from "./harness.mjs";

const firstKey = "10000000-0000-4000-8000-000000000001";
let db, asUser, alice, bob, skill, release;

before(async () => {
  ({ db, asUser, alice, bob, skill, release } = await createDatabase());
});

after(async () => {
  await db.close();
});

test("signup defaults to English, respects explicit Arabic preference, and isolates profiles", async () => {
  const carol = randomUUID();
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
    [carol, { locale: "ar" }],
  );

  await asUser(alice, async (tx) => {
    assert.deepEqual(
      (await tx.query("select id,timezone,locale from profiles")).rows,
      [{ id: alice, timezone: "Africa/Cairo", locale: "en" }],
    );
    await tx.query("select update_my_profile('Alice A',null,'ar')");
    assert.deepEqual(
      (await tx.query("select display_name,locale from profiles")).rows,
      [{ display_name: "Alice A", locale: "ar" }],
    );
    await tx.query("select update_my_profile(null,null,'en')");
  });

  await asUser(bob, async (tx) =>
    assert.deepEqual(
      (await tx.query("select display_name,locale from profiles")).rows,
      [{ display_name: "Bob", locale: "en" }],
    ),
  );

  await asUser(carol, async (tx) =>
    assert.deepEqual(
      (await tx.query("select display_name,locale from profiles")).rows,
      [{ display_name: "متعلّم", locale: "ar" }],
    ),
  );

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select update_my_profile(null,'Unknown/Zone',null)"),
    ),
    { code: "22023" },
  );
  await assert.rejects(
    asUser(alice, (tx) => tx.query("update profiles set id=$1", [bob])),
    { code: "42501" },
  );
});

test("anonymous users can read the published catalog, stay blocked from private data and writes", async () => {
  await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    assert.equal((await tx.query("select * from tracks")).rows.length, 1);
    assert.equal(
      (await tx.query("select * from roadmap_releases")).rows.length,
      2,
    );
    assert.equal(
      (
        await tx.query(
          "select * from official_nodes where release_id = $1",
          [release],
        )
      ).rows.length,
      14,
    );
    assert.equal(
      (
        await tx.query(
          "select * from official_edges where release_id = $1",
          [release],
        )
      ).rows.length,
      14,
    );
    assert.equal(
      (
        await tx.query(
          "select * from release_modules where release_id = $1",
          [release],
        )
      ).rows.length,
      5,
    );
    assert.equal((await tx.query("select * from skills")).rows.length, 14);
    assert.ok(
      (await tx.query("select * from resources")).rows.length >= 17,
    );
  });

  for (const sql of [
    "select * from profiles",
    "select * from platform_roles",
    "select * from editorial_audit",
    "select * from tasks",
    "select * from skill_progress",
    "select * from study_sessions",
    "select * from focus_intervals",
    "select create_task(gen_random_uuid(),'Task')",
    "select start_focus(gen_random_uuid(),'free')",
    "select set_skill_progress(gen_random_uuid(),'completed')",
  ]) {
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.exec("set local role anon");
        await tx.exec(sql);
      }),
      { code: "42501" },
    );
  }
});

test("published graph is stable across seeding and neither guests nor learners can read drafts or mutate catalog", async () => {
  const draft = await db.query(
    "insert into roadmap_releases(track_id,version) select id,10 from tracks returning id",
  );
  const hidden = (
    await db.query(
      "insert into skills(slug,title,description,exercise) values('draft-hidden','draft','draft','draft') returning id",
    )
  ).rows[0].id;
  await db.query(
    "insert into official_nodes(release_id,skill_id,pos_x,pos_y,sort_order) values($1,$2,0,0,1)",
    [draft.rows[0].id, hidden],
  );
  const hiddenResource = (
    await db.query(
      "insert into resources(youtube_id,title,channel_name,language,state) values('00000000000','hidden','hidden','ar','published') returning id",
    )
  ).rows[0].id;
  await db.query("insert into skill_resources values($1,$2,0)", [
    hidden,
    hiddenResource,
  ]);

  await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    assert.equal(
      (
        await tx.query("select * from roadmap_releases where id = $1", [
          draft.rows[0].id,
        ])
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await tx.query("select * from official_nodes where release_id = $1", [
          draft.rows[0].id,
        ])
      ).rows.length,
      0,
    );
    assert.equal(
      (await tx.query("select * from skills where id = $1", [hidden])).rows
        .length,
      0,
    );
    assert.equal(
      (
        await tx.query("select * from resources where id = $1", [
          hiddenResource,
        ])
      ).rows.length,
      0,
    );
  });

  await asUser(alice, async (tx) => {
    assert.equal(
      (
        await tx.query("select * from roadmap_releases where id = $1", [
          draft.rows[0].id,
        ])
      ).rows.length,
      0,
    );
    assert.equal(
      (await tx.query("select * from skills where id = $1", [hidden])).rows
        .length,
      0,
    );
  });
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select publish_release($1)", [draft.rows[0].id]),
    ),
    { code: "42501" },
  );
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select set_skill_progress($1,'completed')", [hidden]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    db.query("update official_nodes set sort_order=0 where release_id=$1", [
      release,
    ]),
    /immutable/,
  );
});

test("publishing rejects a cycle and keeps the prior version current", async () => {
  await db.transaction(async (tx) => {
    const draft = (
      await tx.query(
        "insert into roadmap_releases(track_id,version) select id,11 from tracks returning id",
      )
    ).rows[0].id;
    const nodes = (
      await tx.query(
        "insert into official_nodes(release_id,skill_id,pos_x,pos_y,sort_order,required) select $1,skill_id,0,0,sort_order,required from official_nodes where release_id=$2 returning id",
        [draft, release],
      )
    ).rows;
    await tx.query(
      `insert into official_node_resources(release_id, node_id, resource_id, role, sort_order)
       select $1, nn.id, nr.resource_id, nr.role, nr.sort_order
       from official_node_resources nr
       join official_nodes onode on onode.id = nr.node_id and onode.release_id = $2
       join official_nodes nn on nn.skill_id = onode.skill_id and nn.release_id = $1
       where nr.release_id = $2`,
      [draft, release],
    );
    await tx.query(
      "insert into official_edges(release_id,source_id,target_id) values($1,$2,$3),($1,$3,$2)",
      [draft, nodes[0].id, nodes[1].id],
    );
    await tx.exec("savepoint before_publish");
    await assert.rejects(
      tx.query("select publish_release($1)", [draft]),
      /Cyclic graph/,
    );
    await tx.exec("rollback to savepoint before_publish");
    assert.equal(
      (await tx.query("select current_release_id from tracks")).rows[0]
        .current_release_id,
      release,
    );
  });
});

test("private tasks support safe retries, stale revision conflicts, completion and reopening", async () => {
  const add = (owner, title) =>
    asUser(owner, (tx) =>
      tx.query("select * from create_task($1,$2)", [firstKey, title]),
    );
  const task = (await add(alice, "Read SQL")).rows[0];
  assert.equal((await add(alice, "Read SQL")).rows[0].id, task.id);
  await assert.rejects(add(alice, "Changed payload"), { code: "PT409" });
  await asUser(bob, async (tx) =>
    assert.equal(
      (await tx.query("select * from tasks where id=$1", [task.id])).rows
        .length,
      0,
    ),
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query(
        "select update_task($1,1,null,null,null,null,false,'completed')",
        [task.id],
      ),
    ),
    { code: "PT404" },
  );
  const change = (state, revision) =>
    asUser(alice, (tx) =>
      tx.query(
        "select * from update_task($1,$2,null,null,null,null,false,$3)",
        [task.id, revision, state],
      ),
    );
  assert.ok((await change("completed", 1)).rows[0].completed_at);
  await assert.rejects(change("open", 1), { code: "PT409" });
  assert.equal((await change("open", 2)).rows[0].completed_at, null);
  assert.notEqual((await add(bob, "My own plan")).rows[0].id, task.id);
});

test("skill completion stays scoped to a learner", async () => {
  await asUser(alice, (tx) =>
    tx.query("select set_skill_progress($1,'completed')", [skill]),
  );
  await asUser(bob, async (tx) =>
    assert.equal(
      (await tx.query("select * from skill_progress")).rows.length,
      0,
    ),
  );
  await asUser(alice, async (tx) =>
    assert.equal(
      (await tx.query("select state from skill_progress")).rows[0].state,
      "completed",
    ),
  );
});
