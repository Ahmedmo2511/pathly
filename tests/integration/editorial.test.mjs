import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "./harness.mjs";

let db, asUser, alice, bob;
const curator = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const admin = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

before(async () => {
  ({ db, asUser, alice, bob } = await createDatabase());
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2),($3,$4)",
    [
      curator,
      { display_name: "Curator" },
      admin,
      { display_name: "Admin" },
    ],
  );
  await db.query(
    "insert into public.platform_roles(user_id, role) values ($1,'curator'),($2,'admin')",
    [curator, admin],
  );
});

after(async () => {
  await db.close();
});

test("mandatory release workflow: draft isolation, preview, atomic publish, and preserved canonical completion", async () => {
  // Create a dedicated track with Release 1 published
  const trackId = (
    await db.query(
      "insert into public.tracks(slug,title,description,title_en,description_en) values ('isolated-track','مسار تجريبي','وصف','Isolated Track','Desc') returning id",
    )
  ).rows[0].id;
  const r1Id = (
    await db.query(
      "insert into public.roadmap_releases(track_id,version,state,revision) values ($1,1,'draft',1) returning id",
      [trackId],
    )
  ).rows[0].id;
  const modId = (
    await db.query(
      "insert into public.release_modules(release_id,slug,title_en,title_ar,sort_order) values ($1,'m1','Module 1','الوحدة 1',1) returning id",
      [r1Id],
    )
  ).rows[0].id;
  const canonicalSkillId = (
    await db.query(
      "insert into public.skills(slug,title,description,exercise) values ('iso-skill-1','مهارة قديمة','شرح قديم','تمرين قديم') returning id",
    )
  ).rows[0].id;
  const oldResId = (
    await db.query(
      "select id from public.resources where youtube_id = '7F_4DYQG6LM'",
    )
  ).rows[0].id;
  const n1Id = (
    await db.query(
      `insert into public.official_nodes(
        release_id, skill_id, module_id, required, pos_x, pos_y, sort_order,
        title_en, title_ar, description_en, description_ar,
        outcome_en, outcome_ar, exercise_en, exercise_ar,
        answer_check_en, answer_check_ar
      ) values (
        $1, $2, $3, true, 0, 100, 1,
        'Old English Title', 'مهارة قديمة', 'Old desc', 'شرح قديم',
        'Old outcome', 'نتيجة قديمة', 'Old exercise', 'تمرين قديم',
        'Old check', 'تحقق قديم'
      ) returning id`,
      [r1Id, canonicalSkillId, modId],
    )
  ).rows[0].id;
  await db.query(
    "insert into public.official_node_resources(release_id, node_id, resource_id, role, sort_order) values ($1,$2,$3,'primary',0)",
    [r1Id, n1Id, oldResId],
  );
  await db.query("select public.publish_release($1)", [r1Id]);

  // Learner A (alice) completes the canonical skill on Release 1
  await asUser(alice, (tx) =>
    tx.query("select set_skill_progress($1,'completed')", [canonicalSkillId]),
  );

  // Curator creates draft Release 2 and edits EN title, AR exercise, and primary resource
  const draft = (
    await asUser(curator, (tx) =>
      tx.query("select * from create_draft_release($1)", [trackId]),
    )
  ).rows[0];
  assert.equal(draft.version, 2);
  assert.equal(draft.state, "draft");

  const saved = (
    await asUser(curator, (tx) =>
      tx.query("select * from save_draft_release($1,$2,$3)", [
        draft.id,
        1,
        {
          summary_en: "Updated v2",
          summary_ar: "نسخة محدثة",
          modules: [
            {
              slug: "m1",
              title_en: "Module 1",
              title_ar: "الوحدة 1",
              summary_en: "",
              summary_ar: "",
              sort_order: 1,
            },
          ],
          nodes: [
            {
              slug: "iso-skill-1",
              module_slug: "m1",
              required: true,
              pos_x: 0,
              pos_y: 100,
              sort_order: 1,
              title_en: "New English Title",
              title_ar: "مهارة قديمة",
              description_en: "Old desc",
              description_ar: "شرح قديم",
              outcome_en: "Old outcome",
              outcome_ar: "نتيجة قديمة",
              exercise_en: "Old exercise",
              exercise_ar: "تمرين عربي محدّث",
              answer_check_en: "Old check",
              answer_check_ar: "تحقق قديم",
              resources: [
                {
                  youtube_id: "newVid12345",
                  title: "Updated Primary Video",
                  channel_name: "Elzero Web School",
                  language: "ar",
                  role: "primary",
                  source_url: "https://www.youtube.com/watch?v=newVid12345",
                  sort_order: 0,
                },
              ],
            },
          ],
          edges: [],
        },
      ]),
    )
  ).rows[0];
  assert.equal(saved.revision, 2);

  // Before publication: two independent guest (anon) reads see ONLY Release 1 content; curator preview sees all 3 draft changes
  for (let i = 0; i < 2; i++) {
    await db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      const currentRel = (
        await tx.query("select current_release_id from tracks where id = $1", [
          trackId,
        ])
      ).rows[0].current_release_id;
      assert.equal(currentRel, r1Id);

      const guestNode = (
        await tx.query(
          "select title_en, exercise_ar from official_nodes where release_id = $1",
          [currentRel],
        )
      ).rows[0];
      assert.equal(guestNode.title_en, "Old English Title");
      assert.equal(guestNode.exercise_ar, "تمرين قديم");

      const guestRes = (
        await tx.query(
          "select r.youtube_id from official_node_resources nr join resources r on r.id = nr.resource_id where nr.release_id = $1",
          [currentRel],
        )
      ).rows;
      assert.deepEqual(guestRes, [{ youtube_id: "7F_4DYQG6LM" }]);

      // Draft release and un-published resource are hidden from guests
      assert.equal(
        (
          await tx.query("select * from roadmap_releases where id = $1", [
            draft.id,
          ])
        ).rows.length,
        0,
      );
      assert.equal(
        (
          await tx.query(
            "select * from resources where youtube_id = 'newVid12345'",
          )
        ).rows.length,
        0,
      );
    });
  }

  await asUser(curator, async (tx) => {
    const previewNode = (
      await tx.query(
        "select title_en, exercise_ar from official_nodes where release_id = $1",
        [draft.id],
      )
    ).rows[0];
    assert.equal(previewNode.title_en, "New English Title");
    assert.equal(previewNode.exercise_ar, "تمرين عربي محدّث");
    const previewRes = (
      await tx.query(
        "select r.youtube_id from official_node_resources nr join resources r on r.id = nr.resource_id where nr.release_id = $1",
        [draft.id],
      )
    ).rows;
    assert.deepEqual(previewRes, [{ youtube_id: "newVid12345" }]);
  });

  // Curator submits for review; curator CANNOT publish (42501)
  const submitted = (
    await asUser(curator, (tx) =>
      tx.query("select * from submit_draft_for_review($1,$2)", [
        draft.id,
        saved.revision,
      ]),
    )
  ).rows[0];
  assert.equal(submitted.state, "in_review");

  await assert.rejects(
    asUser(curator, (tx) =>
      tx.query("select * from publish_draft_release($1,$2)", [
        draft.id,
        submitted.revision,
      ]),
    ),
    { code: "42501" },
  );

  // Stale publish revision -> PT409
  await assert.rejects(
    asUser(admin, (tx) =>
      tx.query("select * from publish_draft_release($1,$2)", [draft.id, 1]),
    ),
    { code: "PT409" },
  );

  // Admin publishes Release 2 atomically
  const published = (
    await asUser(admin, (tx) =>
      tx.query("select * from publish_draft_release($1,$2)", [
        draft.id,
        submitted.revision,
      ]),
    )
  ).rows[0];
  assert.equal(published.state, "published");

  // Fresh guest read sees all 3 changes together
  await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    const currentRel = (
      await tx.query("select current_release_id from tracks where id = $1", [
        trackId,
      ])
    ).rows[0].current_release_id;
    assert.equal(currentRel, draft.id);

    const guestNode = (
      await tx.query(
        "select title_en, exercise_ar from official_nodes where release_id = $1",
        [currentRel],
      )
    ).rows[0];
    assert.equal(guestNode.title_en, "New English Title");
    assert.equal(guestNode.exercise_ar, "تمرين عربي محدّث");

    const guestRes = (
      await tx.query(
        "select r.youtube_id from official_node_resources nr join resources r on r.id = nr.resource_id where nr.release_id = $1",
        [currentRel],
      )
    ).rows;
    assert.deepEqual(guestRes, [{ youtube_id: "newVid12345" }]);
  });

  // Learner A's completion still belongs to the same canonical skill, and Release 1 remains intact
  await asUser(alice, async (tx) => {
    const done = (
      await tx.query(
        "select n.skill_id, p.state from official_nodes n join skill_progress p on p.skill_id = n.skill_id where n.release_id = $1",
        [draft.id],
      )
    ).rows;
    assert.deepEqual(done, [{ skill_id: canonicalSkillId, state: "completed" }]);
  });

  const storedR1 = (
    await db.query(
      "select title_en, exercise_ar from public.official_nodes where release_id = $1",
      [r1Id],
    )
  ).rows[0];
  assert.equal(storedR1.title_en, "Old English Title");
  assert.equal(storedR1.exercise_ar, "تمرين قديم");
});

test("role isolation, stale draft conflict, and invalid release rejection", async () => {
  const trackId = (
    await db.query(
      "select id, current_release_id from public.tracks where slug = 'data-engineering'",
    )
  ).rows[0];

  // Learner (bob) cannot self-grant roles or call any editorial RPC or read audit
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("insert into public.platform_roles(user_id, role) values ($1,'admin')", [
        bob,
      ]),
    ),
    { code: "42501" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select * from create_draft_release($1)", [trackId.id]),
    ),
    { code: "42501" },
  );
  await assert.rejects(
    asUser(bob, (tx) =>
      tx.query("select * from validate_release($1)", [
        trackId.current_release_id,
      ]),
    ),
    { code: "42501" },
  );
  await asUser(bob, async (tx) => {
    assert.equal((await tx.query("select * from editorial_audit")).rows.length, 0);
  });

  // Curator creates draft, tests stale revision PT409 and invalid content PT422
  const draft = (
    await asUser(curator, (tx) =>
      tx.query("select * from create_draft_release($1)", [trackId.id]),
    )
  ).rows[0];

  // Save missing bilingual fields & cycle -> validation fails & publish fails (previous release stays current)
  const badSaved = (
    await asUser(curator, (tx) =>
      tx.query("select * from save_draft_release($1,$2,$3)", [
        draft.id,
        1,
        {
          summary_en: "",
          summary_ar: "",
          modules: [
            {
              slug: "m-bad",
              title_en: "",
              title_ar: "",
              summary_en: "",
              summary_ar: "",
              sort_order: 1,
            },
          ],
          nodes: [
            {
              slug: "bad-a",
              module_slug: "m-bad",
              required: true,
              pos_x: 0,
              pos_y: 0,
              sort_order: 1,
              title_en: "A",
              title_ar: "",
              description_en: "",
              description_ar: "",
              outcome_en: "",
              outcome_ar: "",
              exercise_en: "",
              exercise_ar: "",
              answer_check_en: "",
              answer_check_ar: "",
              resources: [],
            },
            {
              slug: "bad-b",
              module_slug: "m-bad",
              required: true,
              pos_x: 200,
              pos_y: 0,
              sort_order: 2,
              title_en: "B",
              title_ar: "ب",
              description_en: "D",
              description_ar: "ش",
              outcome_en: "O",
              outcome_ar: "ن",
              exercise_en: "E",
              exercise_ar: "ت",
              answer_check_en: "C",
              answer_check_ar: "ح",
              resources: [],
            },
          ],
          edges: [
            { source_slug: "bad-a", target_slug: "bad-b" },
            { source_slug: "bad-b", target_slug: "bad-a" },
          ],
        },
      ]),
    )
  ).rows[0];

  // Stale revision write -> PT409
  await assert.rejects(
    asUser(curator, (tx) =>
      tx.query("select * from save_draft_release($1,$2,$3)", [
        draft.id,
        1,
        { modules: [], nodes: [], edges: [] },
      ]),
    ),
    { code: "PT409" },
  );

  const val = (
    await asUser(curator, (tx) =>
      tx.query("select validate_release($1) as v", [draft.id]),
    )
  ).rows[0].v;
  assert.equal(val.valid, false);
  assert.ok(val.errors.some((e) => e.code === "cycle"));
  assert.ok(val.errors.some((e) => e.code === "missing_title_ar"));
  assert.ok(val.errors.some((e) => e.code === "missing_resource"));

  await assert.rejects(
    asUser(admin, (tx) =>
      tx.query("select * from publish_draft_release($1,$2)", [
        draft.id,
        badSaved.revision,
      ]),
    ),
    { code: "PT422" },
  );

  // Previous release remains current & readable
  const currentAfterFailed = (
    await db.query("select current_release_id from public.tracks where id = $1", [
      trackId.id,
    ])
  ).rows[0].current_release_id;
  assert.equal(currentAfterFailed, trackId.current_release_id);
});
