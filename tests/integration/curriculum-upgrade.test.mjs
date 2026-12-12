import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

test("upgrading an existing Release 1 DB preserves learner accounts, tasks, focus, and canonical skill progress", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;
      alter default privileges in schema public grant all on tables to anon,authenticated;
      alter default privileges in schema public grant all on functions to anon,authenticated;`);

    const allMigrations = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const prePhase3 = allMigrations.filter(
      (f) => f < "20261209000200_curriculum_and_editorial.sql",
    );
    const phase3 = allMigrations.filter(
      (f) => f >= "20261209000200_curriculum_and_editorial.sql",
    );

    for (const file of prePhase3) {
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    }

    // Seed original 3-skill Release 1 (before Phase 3 expansion)
    await db.exec(`
      do $$
      declare
        v_track_id uuid; release_id uuid; skill_id uuid; resource_id uuid; node_id uuid;
        previous_node uuid; lesson record;
      begin
        insert into public.tracks(slug,title,description) values ('data-engineering','هندسة البيانات','مدخل عملي')
          on conflict(slug) do nothing;
        select id into strict v_track_id from public.tracks where slug='data-engineering';
        insert into public.roadmap_releases(track_id,version) values(v_track_id,1) returning id into release_id;
        for lesson in select * from (values
          (1,'relational-tables','فهم الجداول','شرح','تمرين','7F_4DYQG6LM','مقدمة'),
          (2,'sql-insert','إدخال السجلات','شرح','تمرين','JCjGtiKCYO4','إدخال'),
          (3,'sql-select','استرجاع البيانات','شرح','تمرين','vYkNQmwGTpQ','استرجاع')
        ) as lessons(position,slug,title,summary,exercise,video,resource_title) order by position loop
          insert into public.skills(slug,title,description,exercise)
            values(lesson.slug,lesson.title,lesson.summary,lesson.exercise) returning id into skill_id;
          insert into public.resources(youtube_id,title,channel_name,language,state)
            values(lesson.video,lesson.resource_title,'Elzero Web School','ar','published') returning id into resource_id;
          insert into public.skill_resources(skill_id,resource_id) values (skill_id,resource_id);
          insert into public.official_nodes(release_id,skill_id,pos_x,pos_y,sort_order)
            values(release_id,skill_id,(lesson.position-1)*215,0,lesson.position) returning id into node_id;
          if previous_node is not null then
            insert into public.official_edges(release_id,source_id,target_id) values(release_id,previous_node,node_id);
          end if;
          previous_node := node_id;
        end loop;
        perform public.publish_release(release_id);
      end $$;
    `);

    const alice = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
      [alice, { display_name: "Alice", timezone: "Africa/Cairo" }],
    );

    const tablesSkillId = (
      await db.query("select id from public.skills where slug = 'relational-tables'")
    ).rows[0].id;

    // Alice completes 'relational-tables', creates a task, and finishes a focus session
    await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [alice]);
      await tx.query("select set_skill_progress($1,'completed')", [tablesSkillId]);
      await tx.query("select create_task($1,'Finish tables')", [randomUUID()]);
      const sess = (
        await tx.query("select start_focus($1,'free') as v", [randomUUID()])
      ).rows[0].v;
      await tx.query("select focus_action($1,'stop',1)", [sess.id]);
    });

    // Apply Phase 3 upgrade migrations without resetting
    for (const file of phase3) {
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    }

    // Track is now on Release 2 with 14 nodes & 5 modules; Release 1 remains intact
    const track = (
      await db.query(
        "select current_release_id, title_en from public.tracks where slug = 'data-engineering'",
      )
    ).rows[0];
    assert.equal(track.title_en, "Data Engineering");

    const v2 = (
      await db.query(
        "select id, version, state from public.roadmap_releases where id = $1",
        [track.current_release_id],
      )
    ).rows[0];
    assert.equal(v2.version, 2);
    assert.equal(v2.state, "published");

    const v2Nodes = (
      await db.query(
        "select n.skill_id, s.slug from public.official_nodes n join public.skills s on s.id = n.skill_id where n.release_id = $1",
        [v2.id],
      )
    ).rows;
    assert.equal(v2Nodes.length, 14);
    assert.equal(
      v2Nodes.find((r) => r.slug === "relational-tables")?.skill_id,
      tablesSkillId,
    );

    const v1Nodes = (
      await db.query(
        "select n.id, n.title_en from public.official_nodes n join public.roadmap_releases r on r.id = n.release_id where r.version = 1",
      )
    ).rows;
    assert.equal(v1Nodes.length, 3);
    assert.ok(v1Nodes.every((n) => n.title_en.length > 0));

    // Alice still has her completed skill, task, and session
    await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [alice]);
      const prog = (await tx.query("select skill_id, state from public.skill_progress")).rows;
      assert.deepEqual(prog, [{ skill_id: tablesSkillId, state: "completed" }]);
      assert.equal((await tx.query("select * from public.tasks")).rows.length, 1);
      assert.equal(
        (await tx.query("select * from public.study_sessions")).rows.length,
        1,
      );
    });
  } finally {
    await db.close();
  }
});
