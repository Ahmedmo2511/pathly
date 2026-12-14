import { test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "./harness.mjs";

test("room requests require approval, current rules, available seats and a valid membership state", async () => {
  const { db, asUser, alice, bob } = await createDatabase();
  try {
    const run = async (user, sql, args = []) =>
      (
        await asUser(user, (tx) =>
          tx.query("select " + sql + " as result", args),
        )
      ).rows[0].result;
    const { roomId } = await run(
      alice,
      "create_study_room($1,$2,$3,$4,$5,$6)",
      [
        "Open study",
        "Private description",
        "No spam",
        "UTC",
        "forest",
        "b".repeat(64),
      ],
    );
    const apply = (user, action, target = null, version = null) =>
      run(user, "room_application($1,$2,$3,$4)", [
        roomId,
        action,
        target,
        version,
      ]);
    const directory = async () =>
      (await run(bob, "room_directory()")).find((x) => x.id === roomId);
    const entry = await directory();
    assert.equal(entry.name, "Open study");
    assert.equal(entry.rules, null);
    assert.equal(entry.description, undefined);
    await assert.rejects(run(bob, "room_directory($1)", [roomId]), /Moderator/);
    await assert.rejects(
      asUser(bob, (tx) => tx.query("select * from room_join_requests")),
      /permission denied/,
    );
    assert.equal(await apply(bob, "finish", null, 1), "stale");
    assert.equal(await apply(bob, "request"), "ok");
    assert.equal(await apply(bob, "request"), "stale");
    await assert.rejects(apply(bob, "accept", bob), /Moderator/);
    assert.equal(await apply(alice, "decline", bob), "ok");
    assert.equal((await directory()).state, "declined");
    assert.equal(await apply(bob, "request"), "wait");
    await db.query(
      "update room_join_requests set changed_at=now()-interval '2 hours' where room_id=$1",
      [roomId],
    );
    assert.equal(await apply(bob, "request"), "ok");
    assert.equal(await apply(alice, "accept", bob), "ok");
    assert.equal((await directory()).rules, "No spam");
    assert.equal(await apply(bob, "finish", null, 0), "stale");
    assert.equal(await apply(bob, "finish", null, 1), "ok");
    assert.equal((await directory()).state, "member");
    const carol = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
      [carol, { display_name: "Carol" }],
    );
    await db.query("update study_rooms set capacity=2 where id=$1", [roomId]);
    assert.equal(await apply(carol, "request"), "full");
    await db.query("update study_rooms set capacity=3 where id=$1", [roomId]);
    assert.equal(await apply(carol, "request"), "ok");
    await assert.rejects(apply(bob, "accept", carol), /Moderator/);
    await db.query(
      "update room_members set role='admin' where room_id=$1 and user_id=$2",
      [roomId, bob],
    );
    assert.equal(await apply(bob, "accept", carol), "ok");
    await db.query("update study_rooms set capacity=2 where id=$1", [roomId]);
    assert.equal(await apply(carol, "finish", null, 1), "full");
    assert.equal((await run(alice, "room_directory($1)", [roomId])).length, 0);
    await db.query(
      "update room_members set status='banned' where user_id=$1 and room_id=$2",
      [bob, roomId],
    );
    assert.equal(await directory(), undefined);
    assert.equal(await apply(bob, "request"), "unavailable");
  } finally {
    await db.close();
  }
});
