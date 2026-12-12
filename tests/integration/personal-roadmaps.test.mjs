import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob, release;
const curator = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const reqA = "11111111-1111-4111-8111-111111111111";
const reqB = "22222222-2222-4222-8222-222222222222";
const reqOther = "33333333-3333-4333-8333-333333333333";

before(async () => {
  ({ db, asUser, alice, bob, release } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
    [curator, { display_name: "Staff Curator" }],
  );
  await db.query("insert into platform_roles(user_id, role) values ($1, 'curator')", [
    curator,
  ]);
});

after(() => db.close());

test("forking creates isolated retry-safe snapshots pinned to the published release", async () => {
  // Draft official release cannot be forked by a learner
  const draftRelease = (
    await asUser(curator, (tx) =>
      tx.query("select (create_draft_release(id)).id as id from tracks limit 1"),
    )
  ).rows[0].id;

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqOther, draftRelease]),
    ),
    { code: "PT404" },
  );

  // Fork published release for Alice
  const mapA = (
    await asUser(alice, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqA, release]),
    )
  ).rows[0];
  assert.equal(mapA.owner_id, alice);
  assert.equal(mapA.source_release_id, release);
  assert.equal(mapA.source_version, 2);
  assert.equal(mapA.revision, 1);

  // Retrying with the same request_id returns the exact same personal map
  const retryA = (
    await asUser(alice, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqA, release]),
    )
  ).rows[0];
  assert.equal(retryA.id, mapA.id);

  // Separate learner gets an isolated copy of the same release
  const mapB = (
    await asUser(bob, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqB, release]),
    )
  ).rows[0];
  assert.notEqual(mapB.id, mapA.id);
  assert.equal(mapB.owner_id, bob);

  const countA = Number(
    (
      await asUser(alice, (tx) =>
        tx.query("select count(*) from personal_nodes where roadmap_id = $1", [
          mapA.id,
        ]),
      )
    ).rows[0].count,
  );
  assert.equal(countA, 14);
});

test("personal edits, notes, resources, progress, and ownership isolation", async () => {
  const mapA = (
    await asUser(alice, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqA, release]),
    )
  ).rows[0];
  const mapB = (
    await asUser(bob, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqB, release]),
    )
  ).rows[0];

  const nodesA = (
    await asUser(alice, (tx) =>
      tx.query(
        "select * from personal_nodes where roadmap_id = $1 order by sort_order",
        [mapA.id],
      ),
    )
  ).rows;
  const nodesB = (
    await asUser(bob, (tx) =>
      tx.query(
        "select * from personal_nodes where roadmap_id = $1 order by sort_order",
        [mapB.id],
      ),
    )
  ).rows;
  const edgesA = (
    await asUser(alice, (tx) =>
      tx.query("select * from personal_edges where roadmap_id = $1", [mapA.id]),
    )
  ).rows;

  // Reject cross-map edge endpoint and cycles without mutating state
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from save_personal_roadmap($1, $2, $3::jsonb)", [
        mapA.id,
        mapA.revision,
        JSON.stringify({
          nodes: nodesA.map((n) => ({
            id: n.id,
            is_custom: n.is_custom,
            required: n.required,
            hidden: n.hidden,
            sort_order: n.sort_order,
            pos_x: n.pos_x,
            pos_y: n.pos_y,
          })),
          edges: [{ sourceRef: nodesA[0].id, targetRef: nodesB[0].id }],
        }),
      ]),
    ),
    { code: "PT422" },
  );

  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from save_personal_roadmap($1, $2, $3::jsonb)", [
        mapA.id,
        mapA.revision,
        JSON.stringify({
          nodes: nodesA.map((n) => ({
            id: n.id,
            is_custom: n.is_custom,
            required: n.required,
            hidden: n.hidden,
            sort_order: n.sort_order,
            pos_x: n.pos_x,
            pos_y: n.pos_y,
          })),
          edges: [
            { sourceRef: nodesA[0].id, targetRef: nodesA[1].id },
            { sourceRef: nodesA[1].id, targetRef: nodesA[0].id },
          ],
        }),
      ]),
    ),
    { code: "PT422" },
  );

  // Add custom step "Practice SQL joins" before the capstone, hide step 2, override step 1 title
  const lastOfficial = nodesA[nodesA.length - 1];
  const editedMap = (
    await asUser(alice, (tx) =>
      tx.query("select * from save_personal_roadmap($1, $2, $3::jsonb)", [
        mapA.id,
        mapA.revision,
        JSON.stringify({
          nodes: [
            ...nodesA.map((n, idx) => ({
              id: n.id,
              is_custom: n.is_custom,
              title_override: idx === 0 ? "Custom Intro Title" : n.title_override,
              required: n.required,
              hidden: idx === 1 ? true : false,
              sort_order: idx + 1,
              pos_x: n.pos_x,
              pos_y: n.pos_y,
            })),
            {
              tempKey: "joins-step",
              is_custom: true,
              title_override: "Practice SQL joins",
              description_override: "Join customers and orders locally.",
              required: true,
              hidden: false,
              sort_order: nodesA.length + 1,
              pos_x: 900,
              pos_y: 120,
            },
          ],
          edges: [
            ...edgesA.map((e) => ({
              sourceRef: e.source_node_id,
              targetRef: e.target_node_id,
            })),
            { sourceRef: "joins-step", targetRef: lastOfficial.id },
          ],
        }),
      ]),
    )
  ).rows[0];
  assert.equal(editedMap.revision, 2);

  // Stale edit (revision 1) is rejected with PT409
  await assert.rejects(
    asUser(alice, (tx) =>
      tx.query("select * from save_personal_roadmap($1, $2, $3::jsonb)", [
        mapA.id,
        1,
        JSON.stringify({ nodes: [], edges: [] }),
      ]),
    ),
    { code: "PT409" },
  );

  const customNode = (
    await asUser(alice, (tx) =>
      tx.query(
        "select * from personal_nodes where roadmap_id = $1 and is_custom = true",
        [mapA.id],
      ),
    )
  ).rows[0];
  assert.equal(customNode.title_override, "Practice SQL joins");

  // Save a private note & attach private YouTube resource
  await asUser(alice, (tx) =>
    tx.query("select save_personal_node_note($1, $2, $3)", [
      mapA.id,
      customNode.id,
      "Check left joins vs inner joins carefully.",
    ]),
  );
  const resSaved = (
    await asUser(alice, (tx) =>
      tx.query(
        "select add_personal_node_resource($1, $2, $3, $4, $5, $6, $7, $8)",
        [
          mapA.id,
          customNode.id,
          2,
          "SQL Joins Private Video",
          "JCjGtiKCYO4",
          "https://www.youtube.com/watch?v=JCjGtiKCYO4",
          "Elzero Web School",
          "ar",
        ],
      ),
    )
  ).rows[0].add_personal_node_resource;
  assert.equal(resSaved.revision, 3);

  // Official resources catalog must NOT contain private attachment metadata or pollute Bob
  const bobNodesCount = Number(
    (
      await asUser(bob, (tx) =>
        tx.query("select count(*) from personal_nodes where roadmap_id = $1", [
          mapB.id,
        ]),
      )
    ).rows[0].count,
  );
  assert.equal(bobNodesCount, 14);

  // Anonymous and cross-owner reads + writes (including child IDs) fail
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      return tx.query("select * from personal_roadmaps");
    }),
    /permission denied/i,
  );

  await asUser(bob, async (tx) => {
    assert.equal(
      (
        await tx.query("select * from personal_nodes where id = $1", [
          customNode.id,
        ])
      ).rows.length,
      0,
    );
  });

  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select save_personal_node_note($1, $2, $3)", [
        mapA.id,
        customNode.id,
        "Hijacked",
      ]),
    ),
    { code: "PT404" },
  );

  // Curator / staff account cannot read learner private notes
  await asUser(curator, async (tx) => {
    assert.equal(
      (
        await tx.query("select * from personal_node_notes where node_id = $1", [
          customNode.id,
        ])
      ).rows.length,
      0,
    );
  });

  // Canonical progress is shared across personal and official maps even when hidden; custom completion stays private
  await asUser(alice, (tx) =>
    tx.query("select set_personal_node_progress($1, $2, 'completed')", [
      mapA.id,
      nodesA[1].id, // hidden canonical step
    ]),
  );
  await asUser(alice, (tx) =>
    tx.query("select set_personal_node_progress($1, $2, 'completed')", [
      mapA.id,
      customNode.id,
    ]),
  );

  const canonicalDone = (
    await asUser(alice, (tx) =>
      tx.query(
        "select state from skill_progress where user_id = $1 and skill_id = $2",
        [alice, nodesA[1].skill_id],
      ),
    )
  ).rows[0];
  assert.equal(canonicalDone.state, "completed");

  const officialCount = (
    await db.query(
      "select count(*) from resources where title = 'SQL Joins Private Video'",
    )
  ).rows[0].count;
  assert.equal(Number(officialCount), 0);
});

test("publishing a newer official v3 release leaves an existing v2 personal copy intact", async () => {
  const mapA = (
    await asUser(alice, (tx) =>
      tx.query("select * from fork_roadmap($1, $2)", [reqA, release]),
    )
  ).rows[0];

  const v3Draft = (
    await asUser(curator, (tx) =>
      tx.query("select (create_draft_release(id)).id as id from tracks limit 1"),
    )
  ).rows[0];
  // First get fresh draft if prior test left an earlier draft unused, and publish it directly as operator
  const freshDraft = v3Draft.id;
  await db.query("select publish_release($1)", [freshDraft]);

  const mapAfterV3 = (
    await asUser(alice, (tx) =>
      tx.query("select * from personal_roadmaps where id = $1", [mapA.id]),
    )
  ).rows[0];
  assert.equal(mapAfterV3.source_release_id, release);
  assert.equal(mapAfterV3.source_version, 2);

  // Historical source release nodes remain readable by Alice under RLS
  const sourceOfficialNodes = await asUser(alice, (tx) =>
    tx.query("select id from official_nodes where release_id = $1", [
      mapAfterV3.source_release_id,
    ]),
  );
  assert.equal(sourceOfficialNodes.rows.length, 14);
});
