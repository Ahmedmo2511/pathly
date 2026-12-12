import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob;
const carol = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const dave = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const hash = (raw) => createHash("sha256").update(raw).digest("hex");

before(async () => {
  ({ db, asUser, alice, bob } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2),($3,$4)",
    [
      carol,
      { display_name: "Carol", timezone: "Africa/Cairo" },
      dave,
      { display_name: "Dave", timezone: "UTC" },
    ],
  );
});

after(() => db.close());

async function seedClosedRoomInterval(roomId, userId, startIso, endIso) {
  const sessId = randomUUID();
  const reqId = randomUUID();
  await db.query(
    `insert into study_sessions(
       id, user_id, request_id, room_id, mode, state, target_seconds,
       personal_timezone, started_at, ended_at, last_heartbeat_at, lease_until
     ) values ($1,$2,$3,$4,'countdown','completed',3600,'Africa/Cairo',$5,$6,$6,$6)`,
    [sessId, userId, reqId, roomId, startIso, endIso],
  );
  await db.query(
    `insert into focus_intervals(session_id, user_id, started_at, ended_at, close_reason)
     values ($1,$2,$3,$4,'stop')`,
    [sessId, userId, startIso, endIso],
  );
}

test("room leaderboards split by room timezone, apply 1-1-3 ties, honor hide toggle, and enforce updated rules", async () => {
  const token = "CompetitionInvite_1234567890";

  const created = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Cairo Engineers",
        "Daily focus room",
        "Be respectful.",
        "Africa/Cairo",
        "forest",
        hash(token),
      ]),
    )
  ).rows[0].create_study_room;
  const roomId = created.roomId;

  // Bob and Carol join; Dave stays outside
  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1,$2)", [hash(token), 1]),
  );
  await asUser(carol, (tx) =>
    tx.query("select join_room_by_invite($1,$2)", [hash(token), 1]),
  );

  // Africa/Cairo in December is UTC+2:
  // 2026-12-08 21:50 UTC = 2026-12-08 23:50 Cairo -> 2026-12-09 00:20 Cairo
  // Splits 10 min (600s) to 2026-12-08 and 20 min (1200s) to 2026-12-09!
  await seedClosedRoomInterval(
    roomId,
    alice,
    "2026-12-08T21:50:00Z",
    "2026-12-08T22:20:00Z",
  );
  // Bob studies 20 min on 2026-12-09 Cairo -> ties with Alice on 2026-12-09 (both 1200s -> rank 1, 1)
  await seedClosedRoomInterval(
    roomId,
    bob,
    "2026-12-09T10:00:00Z",
    "2026-12-09T10:20:00Z",
  );
  // Carol studies 10 min on 2026-12-09 Cairo -> rank 3 (competition ranking: 1, 1, 3)
  await seedClosedRoomInterval(
    roomId,
    carol,
    "2026-12-09T11:00:00Z",
    "2026-12-09T11:10:00Z",
  );

  // Day 1 (2026-12-08 Cairo): only Alice has 600s; Bob & Carol have 0s (unranked -> rank null)
  const day1 = (
    await asUser(alice, (tx) =>
      tx.query("select room_leaderboard($1,'day','2026-12-08')", [roomId]),
    )
  ).rows[0].room_leaderboard;
  assert.equal(day1.enabled, true);
  assert.equal(day1.entries[0].userId, alice);
  assert.equal(day1.entries[0].focusSeconds, 600);
  assert.equal(day1.entries[0].rank, 1);
  assert.equal(day1.entries[1].rank, null);
  assert.equal(day1.entries[2].rank, null);

  // Day 2 (2026-12-09 Cairo): Alice (1200) & Bob (1200) tie at #1; Carol (600) is #3
  const day2 = (
    await asUser(bob, (tx) =>
      tx.query("select room_leaderboard($1,'day','2026-12-09')", [roomId]),
    )
  ).rows[0].room_leaderboard;
  assert.deepEqual(
    day2.entries.map((e) => [e.userId, e.rank, e.focusSeconds]),
    [
      [alice, 1, 1200],
      [bob, 1, 1200],
      [carol, 3, 600],
    ],
  );

  // Week starting 2026-12-07 (Monday): Alice = 1800 (#1), Bob = 1200 (#2), Carol = 600 (#3)
  const week = (
    await asUser(alice, (tx) =>
      tx.query("select room_leaderboard($1,'week','2026-12-09')", [roomId]),
    )
  ).rows[0].room_leaderboard;
  assert.equal(week.weekStart, "2026-12-07");
  assert.deepEqual(
    week.entries.map((e) => [e.userId, e.rank, e.focusSeconds]),
    [
      [alice, 1, 1800],
      [bob, 2, 1200],
      [carol, 3, 600],
    ],
  );

  // Wellbeing hide toggle: Bob hides himself from standings
  await asUser(bob, (tx) =>
    tx.query("select set_room_member_preferences($1, true)", [roomId]),
  );
  const weekHidden = (
    await asUser(alice, (tx) =>
      tx.query("select room_leaderboard($1,'week','2026-12-09')", [roomId]),
    )
  ).rows[0].room_leaderboard;
  assert.deepEqual(
    weekHidden.entries.map((e) => e.userId),
    [alice, carol],
  );
  await asUser(bob, (tx) =>
    tx.query("select set_room_member_preferences($1, false)", [roomId]),
  );

  // Non-member Dave cannot read leaderboard or Hall of Fame
  await assert.rejects(
    asUser(dave, (tx) =>
      tx.query("select room_leaderboard($1,'day','2026-12-09')", [roomId]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(dave, (tx) =>
      tx.query("select get_room_weekly_results($1, 10)", [roomId]),
    ),
    { code: "PT404" },
  );

  // ROOM-02: Owner updates rules -> Bob must re-accept before chatting or starting room focus
  await asUser(alice, (tx) =>
    tx.query("select update_room_settings($1, null, null, $2, null, null, true)", [
      roomId,
      "Updated rules v2: log breaks kindly.",
    ]),
  );

  const bobSnap = (
    await asUser(bob, (tx) =>
      tx.query("select get_room_snapshot($1)", [roomId]),
    )
  ).rows[0].get_room_snapshot;
  assert.equal(bobSnap.needsRulesAcceptance, true);
  assert.equal(bobSnap.room.rulesVersion, 2);

  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select post_room_message($1, 'Hello before accepting')", [roomId]),
    ),
    { code: "PT409" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select start_focus($1, 'countdown', 1500, null, null, $2)", [
        randomUUID(),
        roomId,
      ]),
    ),
    { code: "PT409" },
  );

  // Bob accepts updated rules -> can post and start focus again
  await asUser(bob, (tx) =>
    tx.query("select accept_room_rules($1)", [roomId]),
  );
  const posted = (
    await asUser(bob, (tx) =>
      tx.query("select post_room_message($1, 'Accepted rules!')", [roomId]),
    )
  ).rows[0].post_room_message;
  assert.equal(posted.kind, "user");
  assert.equal(posted.body, "Accepted rules!");

  // Moderator disables leaderboard -> returns enabled: false and empty entries
  await asUser(alice, (tx) =>
    tx.query("select update_room_settings($1, null, null, null, null, null, false)", [
      roomId,
    ]),
  );
  const disabledBoard = (
    await asUser(alice, (tx) =>
      tx.query("select room_leaderboard($1,'day','2026-12-09')", [roomId]),
    )
  ).rows[0].room_leaderboard;
  assert.equal(disabledBoard.enabled, false);
  assert.deepEqual(disabledBoard.entries, []);
});

test("weekly finalization is server-only, immutable, and idempotent across duplicate runs", async () => {
  const token = "WeeklyRecapToken_1234567890";
  const created = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Weekly Champions",
        "",
        "Stay consistent",
        "UTC",
        "teal",
        hash(token),
      ]),
    )
  ).rows[0].create_study_room;
  const roomId = created.roomId;

  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1,$2)", [hash(token), 1]),
  );
  await asUser(carol, (tx) =>
    tx.query("select join_room_by_invite($1,$2)", [hash(token), 1]),
  );

  // Security: authenticated & anon cannot call finalize_room_week or finalize_due_room_weeks
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select finalize_room_week($1, '2025-01-06', 120)", [roomId]),
    ),
    /permission denied/i,
  );
  await assert.rejects(
    asUser(alice, (tx) => tx.query("select finalize_due_room_weeks(120)")),
    /permission denied/i,
  );

  // Seed closed past week: 2025-01-06 (Monday) .. 2025-01-13
  // Alice & Bob tie at 2400s (#1, #1), Carol has 0s (unranked / excluded from entries)
  await seedClosedRoomInterval(
    roomId,
    alice,
    "2025-01-07T10:00:00Z",
    "2025-01-07T10:40:00Z",
  );
  await seedClosedRoomInterval(
    roomId,
    bob,
    "2025-01-08T10:00:00Z",
    "2025-01-08T10:40:00Z",
  );

  // Future week is refused cleanly as not_due
  const futureRes = (
    await db.query("select finalize_room_week($1, '2099-01-05', 120)", [roomId])
  ).rows[0].finalize_room_week;
  assert.equal(futureRes.finalized, false);
  assert.equal(futureRes.reason, "not_due");

  // First finalization succeeds
  const firstRun = (
    await db.query("select finalize_room_week($1, '2025-01-06', 120)", [roomId])
  ).rows[0].finalize_room_week;
  assert.equal(firstRun.finalized, true);
  assert.equal(firstRun.totalSeconds, 4800);
  assert.equal(firstRun.activeCount, 2);

  // Duplicate run is an exact no-op
  const secondRun = (
    await db.query("select finalize_room_week($1, '2025-01-06', 120)", [roomId])
  ).rows[0].finalize_room_week;
  assert.equal(secondRun.finalized, false);
  assert.equal(secondRun.reason, "already_finalized");
  assert.equal(secondRun.resultId, firstRun.resultId);

  // Exactly 1 weekly_results row, 1 system recap chat message, and 1 notification per member
  const resCount = Number(
    (
      await db.query(
        "select count(*) from weekly_results where room_id = $1 and week_start = '2025-01-06'",
        [roomId],
      )
    ).rows[0].count,
  );
  assert.equal(resCount, 1);

  const sysMsgs = (
    await db.query(
      "select kind, sender_id, body, weekly_result_id from room_messages where room_id = $1 and kind = 'system'",
      [roomId],
    )
  ).rows;
  assert.equal(sysMsgs.length, 1);
  assert.equal(sysMsgs[0].sender_id, null);
  assert.equal(sysMsgs[0].weekly_result_id, firstRun.resultId);
  assert.match(sysMsgs[0].body, /#1 Alice/);
  assert.match(sysMsgs[0].body, /#1 Bob/);

  const notifCount = Number(
    (
      await db.query(
        "select count(*) from notifications where type = 'weekly_recap' and dedupe_key = $1",
        [`weekly_recap:${firstRun.resultId}`],
      )
    ).rows[0].count,
  );
  assert.equal(notifCount, 3); // alice, bob, carol

  // Hall of Fame returns the finalized snapshot to active members, not to non-member Dave
  const hof = (
    await asUser(alice, (tx) =>
      tx.query("select get_room_weekly_results($1, 10)", [roomId]),
    )
  ).rows[0].get_room_weekly_results;
  assert.equal(hof.length, 1);
  assert.equal(hof[0].weekStart, "2025-01-06");
  assert.deepEqual(
    hof[0].entries.map((e) => [e.displayName, e.rank, e.focusSeconds]),
    [
      ["Alice", 1, 2400],
      ["Bob", 1, 2400],
    ],
  );

  // Non-member Dave sees 0 rows via direct table select (RLS)
  await asUser(dave, async (tx) => {
    assert.equal(
      (await tx.query("select * from weekly_results where room_id = $1", [roomId]))
        .rows.length,
      0,
    );
    assert.equal(
      (await tx.query("select * from weekly_result_entries")).rows.length,
      0,
    );
  });
});
