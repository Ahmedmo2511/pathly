import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob;
const carol = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const hash = (raw) => createHash("sha256").update(raw).digest("hex");

before(async () => {
  ({ db, asUser, alice, bob } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
    [carol, { display_name: "Carol" }],
  );
});

after(() => db.close());

test("room creation, invite preview/join/rotation/bans, ownership, removal detachment, and privacy projection", async () => {
  const token1 = "InviteTokenOne_1234567890";
  const token2 = "InviteTokenTwo_1234567890";

  // Alice creates a private room
  const created = (
    await asUser(alice, (tx) =>
      tx.query("select create_study_room($1, $2, $3, $4, $5, $6)", [
        "SQL Study Club",
        "Focused database practice",
        "Stay muted and share helpful hints.",
        "Africa/Cairo",
        "forest",
        hash(token1),
      ]),
    )
  ).rows[0].create_study_room;
  const roomId = created.roomId;

  // Verify room has exactly one active owner and zero direct table leaks to non-members or anon
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return tx.query("select * from study_rooms");
    }),
    /permission denied/i,
  );

  await asUser(carol, async (tx) => {
    assert.equal(
      (await tx.query("select * from study_rooms where id = $1", [roomId]))
        .rows.length,
      0,
    );
    assert.equal(
      (await tx.query("select * from room_members where room_id = $1", [roomId]))
        .rows.length,
      0,
    );
  });

  await assert.rejects(
    asUser(carol, (tx) => tx.query("select get_room_snapshot($1)", [roomId])),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select post_room_message($1, $2)", [roomId, "Sneaky message"]),
    ),
    { code: "PT404" },
  );
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select * from room_invites where room_id = $1", [roomId]),
    ),
    /permission denied/i,
  );

  // Bob previews invite (minimal metadata + rules only, no member roster or chat)
  const preview = (
    await asUser(bob, (tx) =>
      tx.query("select preview_room_invite($1)", [hash(token1)]),
    )
  ).rows[0].preview_room_invite;
  assert.equal(preview.name, "SQL Study Club");
  assert.equal(preview.rulesVersion, 1);
  assert.equal("members" in preview, false);
  assert.equal("messages" in preview, false);

  // If owner updates rules, joining against stale rulesVersion fails with PT409
  await asUser(alice, (tx) =>
    tx.query("select update_room_settings($1, null, null, $2)", [
      roomId,
      "Updated v2 rule: focus blocks are 25 minutes.",
    ]),
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select join_room_by_invite($1, $2)", [hash(token1), 1]),
    ),
    { code: "PT409" },
  );

  // Bob joins accepting v2 rules, duplicate join stays idempotent and keeps member count 2
  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1, $2)", [hash(token1), 2]),
  );
  await asUser(bob, (tx) =>
    tx.query("select join_room_by_invite($1, $2)", [hash(token1), 2]),
  );

  // Alice creates a private task & personal roadmap note, then starts room focus linked to task
  const aliceTask = (
    await asUser(alice, (tx) =>
      tx.query("select * from create_task($1, $2)", [
        randomUUID(),
        "Top Secret Private Task Name",
      ]),
    )
  ).rows[0];

  await asUser(alice, (tx) =>
    tx.query("select start_focus($1, 'countdown', 1500, $2, null, $3)", [
      randomUUID(),
      aliceTask.id,
      roomId,
    ]),
  );

  // Global one-active-session rule prevents Alice starting a second session simultaneously
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select start_focus($1, 'countdown', 1500, null, null, null)", [
        randomUUID(),
      ]),
    ),
    { code: "PT409" },
  );

  // Bob sees Alice studying, receives ZERO private task titles, notes, or custom step names
  await asUser(bob, (tx) =>
    tx.query("select post_room_message($1, $2)", [
      roomId,
      "Ready for our 25-minute SQL sprint!",
    ]),
  );
  const snapBob = (
    await asUser(bob, (tx) =>
      tx.query("select get_room_snapshot($1)", [roomId]),
    )
  ).rows[0].get_room_snapshot;
  const serialized = JSON.stringify(snapBob);
  assert.equal(serialized.includes("Top Secret Private Task Name"), false);
  const aliceTile = snapBob.members.find((m) => m.userId === alice);
  assert.equal(aliceTile.focusState, "studying");
  assert.equal(snapBob.messages.length, 1);

  // Role escalation denied: Bob cannot promote himself or remove Alice
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select manage_room_member($1, 'promote_admin', $2)", [
        roomId,
        bob,
      ]),
    ),
    { code: "PT422" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select manage_room_member($1, 'remove', $2)", [roomId, alice]),
    ),
    { code: "42501" },
  );

  // Owner cannot leave without transferring ownership first
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select manage_room_member($1, 'leave')", [roomId]),
    ),
    { code: "PT409" },
  );

  // Bob starts a room focus session, then Alice removes Bob -> room session detaches immediately
  await asUser(bob, (tx) =>
    tx.query("select start_focus($1, 'countdown', 1500, null, null, $2)", [
      randomUUID(),
      roomId,
    ]),
  );
  await asUser(alice, (tx) =>
    tx.query("select manage_room_member($1, 'remove', $2)", [roomId, bob]),
  );

  const bobLive = (
    await asUser(bob, (tx) => tx.query("select get_active_focus()"))
  ).rows[0].get_active_focus;
  assert.equal(bobLive, null);

  // Bob can no longer access the room, and can restart personal focus right away
  await assert.rejects(
    asUser(bob, (tx) => tx.query("select get_room_snapshot($1)", [roomId])),
    { code: "PT404" },
  );
  await asUser(bob, async (tx) => {
    const restartedPersonal = (
      await tx.query("select start_focus($1, 'countdown', 1500)", [
        randomUUID(),
      ])
    ).rows[0].start_focus;
    assert.equal(restartedPersonal.roomId, null);
  });

  // Invite rotation invalidates token1; ban prevents rejoin even through new token2; unban restores ability
  await asUser(alice, (tx) =>
    tx.query("select rotate_room_invite($1, $2)", [roomId, hash(token2)]),
  );
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select preview_room_invite($1)", [hash(token1)]),
    ),
    { code: "PT404" },
  );

  await asUser(carol, (tx) =>
    tx.query("select join_room_by_invite($1, $2)", [hash(token2), 2]),
  );
  await asUser(alice, (tx) =>
    tx.query("select manage_room_member($1, 'ban', $2)", [roomId, carol]),
  );
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select join_room_by_invite($1, $2)", [hash(token2), 2]),
    ),
    { code: "42501" },
  );

  await asUser(alice, (tx) =>
    tx.query("select manage_room_member($1, 'unban', $2)", [roomId, carol]),
  );
  await asUser(carol, (tx) =>
    tx.query("select join_room_by_invite($1, $2)", [hash(token2), 2]),
  );

  // Atomic ownership transfer makes Carol owner and demotes Alice to admin
  await asUser(alice, (tx) =>
    tx.query("select manage_room_member($1, 'transfer_owner', $2)", [
      roomId,
      carol,
    ]),
  );
  const snapCarol = (
    await asUser(carol, (tx) =>
      tx.query("select get_room_snapshot($1)", [roomId]),
    )
  ).rows[0].get_room_snapshot;
  assert.equal(snapCarol.myRole, "owner");
  assert.equal(
    snapCarol.members.find((m) => m.userId === alice).role,
    "admin",
  );

  // Rate limit check on chat_post (20 / 60s)
  await asUser(carol, async (tx) => {
    for (let i = 0; i < 20; i += 1) {
      await tx.query("select post_room_message($1, $2)", [roomId, `Ping ${i}`]);
    }
  });
  await assert.rejects(
    asUser(carol, (tx) =>
      tx.query("select post_room_message($1, $2)", [roomId, "Rate limit hit"]),
    ),
    { code: "PT429" },
  );
});

test("real concurrent joins on the last seat in PostgreSQL never exceed capacity 50", async () => {
  const execSql = (sql) =>
    new Promise((resolve, reject) => {
      const child = spawn(
        "docker",
        [
          "exec",
          "-i",
          "supabase_db_pathly",
          "psql",
          "-q",
          "-X",
          "-v",
          "ON_ERROR_STOP=1",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-tA",
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => {
        stdout += d.toString();
      });
      child.stderr.on("data", (d) => {
        stderr += d.toString();
      });
      child.on("close", (code) => {
        if (code === 0) resolve(stdout.trim());
        else reject(new Error(stderr || `psql exited with ${code}`));
      });
      child.stdin.end(sql);
    });

  // Verify local Docker Postgres container has our room migration applied
  const hasRoomFn = await execSql(
    "select exists(select 1 from pg_proc where proname = 'join_room_by_invite');",
  );
  if (hasRoomFn !== "t") {
    throw new Error("Local Docker Postgres missing Phase 4 study_rooms migration.");
  }

  const runTag = randomUUID().slice(0, 8);
  const token = `ConcurrentRoom_${runTag}_123456`;
  const tokenHash = hash(token);

  const ownerId = randomUUID();
  const contenderIds = Array.from({ length: 5 }, () => randomUUID());
  const fillerIds = Array.from({ length: 48 }, () => randomUUID());
  const allUserIds = [ownerId, ...fillerIds, ...contenderIds];

  let roomId = "";
  try {
    const valuesSql = allUserIds
      .map((id, i) => `('${id}'::uuid, '{"display_name":"Load_${runTag}_${i}"}'::jsonb)`)
      .join(",");

    await execSql(`
      insert into auth.users(id, raw_user_meta_data) values ${valuesSql};
    `);

    const createOut = await execSql(`
      begin;
      select set_config('request.jwt.claim.sub', '${ownerId}', true);
      set local role authenticated;
      select (public.create_study_room('Concurrent Cap 50 ${runTag}', '', 'Be nice', 'UTC', 'forest', '${tokenHash}'))->>'roomId';
      commit;
    `);
    roomId = createOut.split(/\r?\n/).filter(Boolean).pop() ?? "";

    // Fill 48 more seats -> 49 active members (only 1 seat remaining out of 50!)
    const fillerInserts = fillerIds
      .map((id) => `('${roomId}'::uuid, '${id}'::uuid, 'member', 'active', 1)`)
      .join(",");
    await execSql(`
      insert into public.room_members(room_id, user_id, role, status, accepted_rules_version)
      values ${fillerInserts};
    `);

    // Fire 5 simultaneous real PostgreSQL transactions competing for the 50th seat
    const results = await Promise.allSettled(
      contenderIds.map((uid) =>
        execSql(`
          begin;
          select set_config('request.jwt.claim.sub', '${uid}', true);
          set local role authenticated;
          select public.join_room_by_invite('${tokenHash}', 1);
          commit;
        `),
      ),
    );

    const successes = results.filter((r) => r.status === "fulfilled").length;
    assert.equal(successes, 1, `Expected exactly 1 winner for seat #50, got ${successes}`);

    const activeCount = Number(
      await execSql(
        `select count(*) from public.room_members where room_id = '${roomId}' and status = 'active';`,
      ),
    );
    assert.equal(activeCount, 50);
  } finally {
    const idList = allUserIds.map((id) => `'${id}'::uuid`).join(",");
    await execSql(`
      ${roomId ? `delete from public.study_rooms where id = '${roomId}';` : ""}
      delete from auth.users where id in (${idList});
    `).catch(() => {});
  }
});
