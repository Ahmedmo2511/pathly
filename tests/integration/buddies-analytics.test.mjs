import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob, release;
const carol = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const hash = (raw) => createHash("sha256").update(raw).digest("hex");

before(async () => {
  ({ db, asUser, alice, bob, release } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
    [carol, { display_name: "Carol", timezone: "UTC" }],
  );
});

after(() => db.close());

test("buddy invites are single-use hashed, default sharing is OFF, consent is enforced, and blocks isolate immediately", async () => {
  const token1 = "BuddyTokenOne_1234567890";
  const token2 = "BuddyTokenTwo_1234567890";

  // Alice creates a single-use invite
  const inv1 = (
    await asUser(alice, (tx) =>
      tx.query("select create_buddy_invite($1, 72)", [hash(token1)]),
    )
  ).rows[0].create_buddy_invite;
  assert.ok(inv1.id);

  // Alice cannot redeem her own invite
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select redeem_buddy_invite($1)", [hash(token1)]),
    ),
    { code: "PT422" },
  );

  // Bob redeems Alice's invite
  const redeemed = (
    await asUser(bob, (tx) =>
      tx.query("select redeem_buddy_invite($1)", [hash(token1)]),
    )
  ).rows[0].redeem_buddy_invite;
  const friendshipId = redeemed.friendshipId;
  assert.equal(redeemed.buddyId, alice);

  // Replay of single-use invite fails
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select redeem_buddy_invite($1)", [hash(token1)]),
    ),
    { code: "PT404" },
  );

  // Alice received a buddy_accepted notification; Bob & Carol cannot read Alice's notifications
  const aliceNotifs = (
    await asUser(alice, (tx) => tx.query("select my_notifications(10)"))
  ).rows[0].my_notifications;
  assert.equal(aliceNotifs.unreadCount, 1);
  assert.equal(aliceNotifs.items[0].type, "buddy_accepted");

  await asUser(carol, async (tx) => {
    assert.equal((await tx.query("select * from notifications")).rows.length, 0);
  });

  // Mark Alice's notifications read
  await asUser(alice, (tx) => tx.query("select mark_notifications_read(null)"));
  const aliceAfterRead = (
    await asUser(alice, (tx) => tx.query("select my_notifications(10)"))
  ).rows[0].my_notifications;
  assert.equal(aliceAfterRead.unreadCount, 0);

  // Bob completes a required official canonical skill + forks a private roadmap + logs focus time
  const reqSkillId = (
    await db.query(
      "select skill_id from official_nodes where release_id = $1 and required = true order by sort_order limit 1",
      [release],
    )
  ).rows[0].skill_id;
  await asUser(bob, (tx) =>
    tx.query("select set_skill_progress($1, 'completed')", [reqSkillId]),
  );
  const bobFork = (
    await asUser(bob, (tx) =>
      tx.query("select * from fork_roadmap($1, $2, $3)", [
        randomUUID(),
        release,
        "Bob Secret Fork",
      ]),
    )
  ).rows[0];
  assert.ok(bobFork.id);

  const sessId = randomUUID();
  await db.query(
    `insert into study_sessions(
       id, user_id, request_id, mode, state, target_seconds,
       personal_timezone, started_at, ended_at, last_heartbeat_at, lease_until
     ) values ($1,$2,$3,'countdown','completed',1800,'UTC', now() - interval '30 minutes', now(), now(), now())`,
    [sessId, bob, randomUUID()],
  );
  await db.query(
    `insert into focus_intervals(session_id, user_id, started_at, ended_at, close_reason)
     values ($1,$2, now() - interval '30 minutes', now(), 'stop')`,
    [sessId, bob],
  );

  // By default, BOTH share_skills and share_time are OFF -> Alice sees null for Bob's skills and time
  const cmpPrivate = (
    await asUser(alice, (tx) =>
      tx.query("select compare_buddy($1, 'data-engineering')", [friendshipId]),
    )
  ).rows[0].compare_buddy;
  assert.equal(cmpPrivate.consent.buddyShareSkills, false);
  assert.equal(cmpPrivate.consent.buddyShareTime, false);
  assert.equal(cmpPrivate.summary.buddyCompletedRequired, null);
  assert.equal(cmpPrivate.summary.buddyWeekSeconds, null);
  assert.ok(cmpPrivate.skills.every((s) => s.buddyState === null));

  // Carol (outsider) cannot call compare_buddy on Alice & Bob's friendship
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select compare_buddy($1, 'data-engineering')", [friendshipId]),
    ),
    { code: "PT404" },
  );

  // Bob opts in to share_skills only
  await asUser(bob, (tx) =>
    tx.query("select update_buddy_sharing($1, true, false)", [friendshipId]),
  );
  const cmpSkillsOnly = (
    await asUser(alice, (tx) =>
      tx.query("select compare_buddy($1, 'data-engineering')", [friendshipId]),
    )
  ).rows[0].compare_buddy;
  assert.equal(cmpSkillsOnly.consent.buddyShareSkills, true);
  assert.equal(cmpSkillsOnly.consent.buddyShareTime, false);
  assert.equal(cmpSkillsOnly.summary.buddyCompletedRequired, 1);
  assert.equal(cmpSkillsOnly.summary.buddyWeekSeconds, null);

  // Bob opts in to share_time too
  await asUser(bob, (tx) =>
    tx.query("select update_buddy_sharing($1, true, true)", [friendshipId]),
  );
  const cmpBoth = (
    await asUser(alice, (tx) =>
      tx.query("select compare_buddy($1, 'data-engineering')", [friendshipId]),
    )
  ).rows[0].compare_buddy;
  assert.ok(cmpBoth.summary.buddyWeekSeconds >= 1790);

  // Alice blocks Bob -> immediate loss of access & Bob cannot redeem a new invite from Alice
  await asUser(alice, (tx) =>
    tx.query("select remove_or_block_buddy($1, true)", [bob]),
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select compare_buddy($1, 'data-engineering')", [friendshipId]),
    ),
    { code: "PT404" },
  );

  await asUser(alice, (tx) =>
    tx.query("select create_buddy_invite($1, 72)", [hash(token2)]),
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select redeem_buddy_invite($1)", [hash(token2)]),
    ),
    { code: "42501" },
  );

  // Alice unblocks Bob -> Bob can now redeem token2
  await asUser(alice, (tx) => tx.query("select unblock_user($1)", [bob]));
  const reconnected = (
    await asUser(bob, (tx) =>
      tx.query("select redeem_buddy_invite($1)", [hash(token2)]),
    )
  ).rows[0].redeem_buddy_invite;
  assert.equal(reconnected.buddyId, alice);
});

test("update_daily_goal persists effective-dated goal_history and enforces owner RLS", async () => {
  // Invalid goal (< 300s) rejected
  await assert.rejects(
    asUser(alice, (tx) => tx.query("select update_daily_goal(120)")),
    { code: "PT422" },
  );

  const saved = (
    await asUser(alice, (tx) => tx.query("select update_daily_goal(2700)"))
  ).rows[0].update_daily_goal;
  assert.equal(saved.dailyGoalSeconds, 2700);
  assert.equal(saved.timezone, "Africa/Cairo");

  // Updating again on the same day upserts cleanly without duplicate rows
  await asUser(alice, (tx) => tx.query("select update_daily_goal(3600)"));

  await asUser(alice, async (tx) => {
    const pref = await tx.query("select daily_goal_seconds from user_preferences");
    assert.equal(pref.rows.length, 1);
    assert.equal(pref.rows[0].daily_goal_seconds, 3600);

    const hist = await tx.query("select goal_seconds from goal_history");
    assert.equal(hist.rows.length, 1);
    assert.equal(hist.rows[0].goal_seconds, 3600);
  });

  // Bob cannot see Alice's preferences or goal history
  await asUser(bob, async (tx) => {
    assert.equal((await tx.query("select * from user_preferences")).rows.length, 0);
    assert.equal((await tx.query("select * from goal_history")).rows.length, 0);
  });
});
