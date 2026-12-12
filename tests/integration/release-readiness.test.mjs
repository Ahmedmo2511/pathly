import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob, release;
const carol = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const curator = "99999999-9999-4999-8999-999999999999";
const hash = (raw) => createHash("sha256").update(raw).digest("hex");

before(async () => {
  ({ db, asUser, alice, bob, release } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2),($3,$4)",
    [
      carol,
      { display_name: "Carol", timezone: "UTC" },
      curator,
      { display_name: "Curator", timezone: "UTC" },
    ],
  );
  await db.query("insert into platform_roles(user_id, role) values ($1, 'curator')", [
    curator,
  ]);
});

after(() => db.close());

test("avatar visibility is restricted to self, shared rooms, and accepted buddies (no public directory)", async () => {
  const fakePngBase64 = Buffer.from("fake-sanitized-png-bytes-123456").toString("base64");

  await asUser(alice, (tx) =>
    tx.query("select set_my_avatar('image/png', 31, $1)", [fakePngBase64]),
  );

  // Alice can view her own avatar
  const own = (
    await asUser(alice, (tx) => tx.query("select get_visible_avatar($1)", [alice]))
  ).rows[0].get_visible_avatar;
  assert.equal(own.mimeType, "image/png");

  // Unrelated Bob cannot read Alice's avatar via RPC or direct table RLS
  await assert.rejects(
    asUser(bob, (tx) => tx.query("select get_visible_avatar($1)", [alice])),
    { code: "PT404" },
  );
  await asUser(bob, async (tx) => {
    assert.equal(
      (await tx.query("select * from profile_avatars where user_id = $1", [alice]))
        .rows.length,
      0,
    );
  });

  // Once Bob joins Alice's room, Bob can view Alice's avatar
  const roomTok = "AvatarRoomToken_1234567890";
  const room = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Avatar Room",
        "",
        "Rules",
        "UTC",
        "forest",
        hash(roomTok),
      ]),
    )
  ).rows[0].create_study_room;
  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1, 1)", [hash(roomTok)]),
  );

  const shared = (
    await asUser(bob, (tx) => tx.query("select get_visible_avatar($1)", [alice]))
  ).rows[0].get_visible_avatar;
  assert.equal(shared.mimeType, "image/png");

  // Once Bob leaves the room, access is revoked immediately
  await asUser(bob, (tx) =>
    tx.query("select manage_room_member($1, 'leave')", [room.roomId]),
  );
  await assert.rejects(
    asUser(bob, (tx) => tx.query("select get_visible_avatar($1)", [alice])),
    { code: "PT404" },
  );
});

test("resource reports are isolated per reporter and triaged exclusively by staff", async () => {
  const pubResourceId = (
    await db.query("select id from resources where state = 'published' limit 1")
  ).rows[0].id;

  const rep = (
    await asUser(alice, (tx) =>
      tx.query("select report_resource($1, $2)", [
        pubResourceId,
        "Video embed shows playback unavailable on mobile.",
      ]),
    )
  ).rows[0].report_resource;
  assert.equal(rep.state, "open");

  // Bob cannot see Alice's report or access staff queue
  await asUser(bob, async (tx) => {
    assert.equal((await tx.query("select * from resource_reports")).rows.length, 0);
  });
  await assert.rejects(
    asUser(bob, (tx) => tx.query("select list_resource_reports('open')")),
    { code: "42501" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select resolve_resource_report($1, 'resolved')", [rep.id]),
    ),
    { code: "42501" },
  );

  // Staff curator lists & resolves report, recording editorial_audit
  const queue = (
    await asUser(curator, (tx) => tx.query("select list_resource_reports('open')"))
  ).rows[0].list_resource_reports;
  assert.ok(queue.some((r) => r.id === rep.id));

  const resolved = (
    await asUser(curator, (tx) =>
      tx.query("select resolve_resource_report($1, 'resolved')", [rep.id]),
    )
  ).rows[0].resolve_resource_report;
  assert.equal(resolved.state, "resolved");
});

test("room muting, message soft-deletion, room reports, and room archiving enforce strict roles", async () => {
  const tok = "ModRoomToken_1234567890";
  const created = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Moderation Lab",
        "",
        "Kindness required",
        "UTC",
        "slate",
        hash(tok),
      ]),
    )
  ).rows[0].create_study_room;
  const roomId = created.roomId;

  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1, 1)", [hash(tok)]),
  );
  await asUser(carol, (tx) =>
    tx.query("select join_room_by_invite($1, 1)", [hash(tok)]),
  );

  // Bob posts a message
  const msg = (
    await asUser(bob, (tx) =>
      tx.query("select post_room_message($1, 'Hello everyone!')", [roomId]),
    )
  ).rows[0].post_room_message;

  // Carol (regular member) cannot delete Bob's message, but CAN report it
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select delete_room_message($1, $2)", [roomId, msg.id]),
    ),
    { code: "42501" },
  );
  const report = (
    await asUser(carol, (tx) =>
      tx.query("select report_room_item($1, $2, $3, $4)", [
        roomId,
        "Off-topic spam message",
        msg.id,
        bob,
      ]),
    )
  ).rows[0].report_room_item;
  assert.equal(report.state, "open");

  // Bob cannot read Carol's report; Alice (owner) can list and resolve it
  await asUser(bob, async (tx) => {
    assert.equal(
      (await tx.query("select * from room_reports where room_id = $1", [roomId]))
        .rows.length,
      0,
    );
  });
  const modReports = (
    await asUser(alice, (tx) => tx.query("select list_room_reports($1)", [roomId]))
  ).rows[0].list_room_reports;
  assert.equal(modReports.length, 1);

  await asUser(alice, (tx) =>
    tx.query("select resolve_room_report($1, $2, 'resolved')", [roomId, report.id]),
  );

  // Alice mutes Bob for 15m -> Bob blocked from posting until unmuted
  await asUser(alice, (tx) =>
    tx.query("select mute_room_member($1, $2, 15)", [roomId, bob]),
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select post_room_message($1, 'Muted attempt')", [roomId]),
    ),
    { code: "42501" },
  );
  await asUser(alice, (tx) =>
    tx.query("select mute_room_member($1, $2, 0)", [roomId, bob]),
  );
  await asUser(bob, (tx) =>
    tx.query("select post_room_message($1, 'Unmuted now')", [roomId]),
  );

  // Alice deletes Bob's first message -> disappears from snapshot
  await asUser(alice, (tx) =>
    tx.query("select delete_room_message($1, $2)", [roomId, msg.id]),
  );
  const snap = (
    await asUser(alice, (tx) => tx.query("select get_room_snapshot($1)", [roomId]))
  ).rows[0].get_room_snapshot;
  assert.equal(snap.messages.some((m) => m.id === msg.id), false);

  // Bob starts a live room focus session; Alice archives room -> Bob's session detaches immediately
  await asUser(bob, (tx) =>
    tx.query("select start_focus($1, 'countdown', 1500, null, null, $2)", [
      randomUUID(),
      roomId,
    ]),
  );
  await asUser(alice, (tx) => tx.query("select archive_study_room($1)", [roomId]));

  const bobActive = (
    await asUser(bob, (tx) => tx.query("select get_active_focus()"))
  ).rows[0].get_active_focus;
  assert.equal(bobActive, null);

  await assert.rejects(
    asUser(alice, (tx) => tx.query("select get_room_snapshot($1)", [roomId])),
    { code: "PT404" },
  );
});

test("personal data export is owner-scoped and account erasure enforces ROOM-06 & anonymizes snapshots", async () => {
  const eraser = "77777777-7777-4777-8777-777777777777";
  await db.query("insert into auth.users(id,raw_user_meta_data) values ($1,$2)", [
    eraser,
    { display_name: "Erin Eraser", timezone: "UTC" },
  ]);

  // Erin creates a task, forks a roadmap, updates bio, and creates a room where Bob joins
  await asUser(eraser, (tx) =>
    tx.query("select update_my_profile('Erin Eraser', 'UTC', 'en', 'My private bio')"),
  );
  await asUser(eraser, (tx) =>
    tx.query(
      "select create_task($1, 'Secret personal task', null, 1::smallint, 900, null)",
      [randomUUID()],
    ),
  );
  await asUser(eraser, (tx) =>
    tx.query("select * from fork_roadmap($1, $2, 'Erin Private Map')", [
      randomUUID(),
      release,
    ]),
  );

  const tok = "EraserRoomToken_1234567890";
  const room = (
    await asUser(eraser, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Erin Squad",
        "",
        "Rules",
        "UTC",
        "plum",
        hash(tok),
      ]),
    )
  ).rows[0].create_study_room;
  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1, 1)", [hash(tok)]),
  );

  // Seed a finalized historical weekly result containing Erin
  const sessId = randomUUID();
  await db.query(
    `insert into study_sessions(
       id, user_id, request_id, room_id, mode, state, target_seconds,
       personal_timezone, started_at, ended_at, last_heartbeat_at, lease_until
     ) values ($1,$2,$3,$4,'countdown','completed',1800,'UTC','2025-02-04T10:00:00Z','2025-02-04T10:30:00Z','2025-02-04T10:30:00Z','2025-02-04T10:30:00Z')`,
    [sessId, eraser, randomUUID(), room.roomId],
  );
  await db.query(
    `insert into focus_intervals(session_id, user_id, started_at, ended_at, close_reason)
     values ($1,$2,'2025-02-04T10:00:00Z','2025-02-04T10:30:00Z','stop')`,
    [sessId, eraser],
  );
  await db.query("select finalize_room_week($1, '2025-02-03', 120)", [room.roomId]);

  // Export returns strictly Erin's own data
  const exported = (
    await asUser(eraser, (tx) => tx.query("select export_my_data()"))
  ).rows[0].export_my_data;
  assert.equal(exported.profile.displayName, "Erin Eraser");
  assert.equal(exported.profile.bio, "My private bio");
  assert.equal(exported.tasks.length, 1);
  assert.equal(exported.tasks[0].title, "Secret personal task");
  assert.equal(exported.personalRoadmaps.length, 1);

  // Wrong confirmation phrase rejected
  await assert.rejects(
    asUser(eraser, (tx) => tx.query("select delete_my_account('nope')")),
    { code: "PT422" },
  );

  // ROOM-06: Blocked while still owner of multi-member room "Erin Squad"
  await assert.rejects(
    asUser(eraser, (tx) => tx.query("select delete_my_account('DELETE')")),
    { code: "PT409" },
  );

  // Erin transfers ownership to Bob -> now account deletion succeeds!
  await asUser(eraser, (tx) =>
    tx.query("select manage_room_member($1, 'transfer_owner', $2)", [room.roomId, bob]),
  );
  const erased = (
    await asUser(eraser, (tx) => tx.query("select delete_my_account('DELETE')"))
  ).rows[0].delete_my_account;
  assert.equal(erased.ok, true);

  // Verify private data purged, profile scrubbed, and historical weekly snapshot anonymized
  assert.equal(
    Number((await db.query("select count(*) from tasks where user_id = $1", [eraser])).rows[0].count),
    0,
  );
  assert.equal(
    Number((await db.query("select count(*) from personal_roadmaps where owner_id = $1", [eraser])).rows[0].count),
    0,
  );
  const prof = (
    await db.query("select display_name, bio, has_avatar from profiles where id = $1", [eraser])
  ).rows[0];
  assert.equal(prof.display_name, "Former learner");
  assert.equal(prof.bio, "");
  assert.equal(prof.has_avatar, false);

  const histEntry = (
    await db.query(
      "select user_id, display_name_snapshot, member_key, focus_seconds from weekly_result_entries where member_key = $1",
      [eraser],
    )
  ).rows[0];
  assert.equal(histEntry.user_id, null);
  assert.equal(histEntry.display_name_snapshot, "Former learner");
  assert.equal(Number(histEntry.focus_seconds), 1800);
});


test("security hardening: helper functions block anon/cross-user probing, archived rooms block all mutations, and timezone freezes after first session", async () => {
  const tok = "HardenRoomTok_1234567890";
  const created = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1,$2,$3,$4,$5,$6)", [
        "Hardened Room",
        "",
        "Rules",
        "Africa/Cairo",
        "forest",
        hash(tok),
      ]),
    )
  ).rows[0].create_study_room;
  const roomId = created.roomId;

  // anon cannot execute is_room_member or can_view_avatar
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return tx.query("select is_room_member($1, $2)", [roomId, alice]);
    }),
    /permission denied/i,
  );
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return tx.query("select can_view_avatar($1, $2)", [alice, alice]);
    }),
    /permission denied/i,
  );

  // Authenticated Bob cannot probe Alice's membership or avatar visibility on Alice's behalf
  const probeMember = (
    await asUser(bob, (tx) =>
      tx.query("select is_room_member($1, $2) as ok", [roomId, alice]),
    )
  ).rows[0].ok;
  assert.equal(probeMember, false);

  const probeAvatar = (
    await asUser(bob, (tx) =>
      tx.query("select can_view_avatar($1, $2) as ok", [alice, alice]),
    )
  ).rows[0].ok;
  assert.equal(probeAvatar, false);

  // Before first session, owner CAN change timezone
  await asUser(alice, (tx) =>
    tx.query("select update_room_settings($1, null, null, null, 'UTC', null, null)", [
      roomId,
    ]),
  );

  // Record a session in the room -> timezone is now frozen (PT409)
  const sess = (
    await asUser(alice, (tx) =>
      tx.query("select start_focus($1, 'countdown', 1500, null, null, $2)", [
        randomUUID(),
        roomId,
      ]),
    )
  ).rows[0].start_focus;
  await asUser(alice, (tx) =>
    tx.query("select focus_action($1, 'stop', $2)", [sess.id, sess.revision]),
  );

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query(
        "select update_room_settings($1, null, null, null, 'Africa/Cairo', null, null)",
        [roomId],
      ),
    ),
    { code: "PT409" },
  );

  // Archive room -> start_focus, room_leaderboard, accept_room_rules, preview_room_invite, and update_room_settings all return PT404
  await asUser(alice, (tx) => tx.query("select archive_study_room($1)", [roomId]));

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select start_focus($1, 'countdown', 1500, null, null, $2)", [
        randomUUID(),
        roomId,
      ]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(alice, (tx) => tx.query("select room_leaderboard($1, 'day')", [roomId])),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(alice, (tx) => tx.query("select accept_room_rules($1)", [roomId])),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select update_room_settings($1, 'Renamed', null, null, null, null, null)", [
        roomId,
      ]),
    ),
    { code: "PT404" },
  );
});
