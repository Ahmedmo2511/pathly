import { access, readFile, readdir, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const REQUIRED_CURRICULUM_FILES = [
  "public/curriculum/orders-pipeline/customers.csv",
  "public/curriculum/orders-pipeline/orders_raw.csv",
  "public/curriculum/orders-pipeline/data_dictionary.md",
  "public/curriculum/orders-pipeline/starter_pipeline.py",
  "public/curriculum/orders-pipeline/solution/reference_pipeline.py",
];

async function verifyFiles() {
  for (const rel of REQUIRED_CURRICULUM_FILES) {
    await access(rel, constants.R_OK);
    const st = await stat(rel);
    if (st.size === 0) {
      throw new Error(`Curriculum file is empty: ${rel}`);
    }
  }
}

async function verifyCatalogAndSecurity() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      alter default privileges in schema public grant all on functions to anon, authenticated;
    `);

    const migrations = (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of migrations) {
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    }

    const seed = await readFile("supabase/seed.sql", "utf8");
    await db.exec(seed);
    await db.exec(seed); // Idempotency check

    // 1. Verify published Data Engineering release
    const trackRes = await db.query(
      `select t.slug, t.title, t.title_en, t.current_release_id, r.version, r.state
       from tracks t
       join roadmap_releases r on r.id = t.current_release_id
       where t.slug = 'data-engineering'`,
    );
    if (trackRes.rows.length !== 1) {
      throw new Error("Published data-engineering track missing");
    }
    const track = trackRes.rows[0];
    if (track.state !== "published") {
      throw new Error(`Expected published release, got ${track.state}`);
    }

    // 2. Validate DAG, bilingual completeness, and resources via DB validator
    const staffId = "11111111-1111-4111-8111-111111111111";
    await db.query(
      "insert into auth.users(id, raw_user_meta_data) values ($1, $2)",
      [staffId, { display_name: "QA Auditor", locale: "en" }],
    );
    await db.query(
      "insert into platform_roles(user_id, role) values ($1, 'admin')",
      [staffId],
    );

    const validation = await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
        staffId,
      ]);
      const res = await tx.query("select validate_release($1)", [
        track.current_release_id,
      ]);
      return res.rows[0].validate_release;
    });
    if (!validation.valid) {
      throw new Error(
        `Published release failed validation: ${JSON.stringify(validation.issues)}`,
      );
    }

    // 3. Verify every node has a valid published YouTube resource & bilingual copy
    const nodesRes = await db.query(
      `select n.id, n.title_en, n.title_ar, n.required,
              count(r.id) filter (where r.state = 'published' and r.youtube_id ~ '^[A-Za-z0-9_-]{11}$') as valid_videos
       from official_nodes n
       left join official_node_resources nr on nr.release_id = n.release_id and nr.node_id = n.id
       left join resources r on r.id = nr.resource_id
       where n.release_id = $1
       group by n.id`,
      [track.current_release_id],
    );
    if (nodesRes.rows.length < 14) {
      throw new Error(
        `Expected at least 14 official nodes, found ${nodesRes.rows.length}`,
      );
    }
    for (const node of nodesRes.rows) {
      if (!node.title_en?.trim() || !node.title_ar?.trim()) {
        throw new Error(`Node ${node.id} missing bilingual title`);
      }
      if (Number(node.valid_videos) < 1) {
        throw new Error(`Node ${node.id} (${node.title_en}) has no valid published video`);
      }
    }

    // 4. Verify cron-only jobs are NOT executable by anon or authenticated
    for (const role of ["anon", "authenticated"]) {
      for (const fn of [
        "public.reconcile_focus_sessions()",
        "public.finalize_due_room_weeks(integer)",
        "public.finalize_room_week(uuid, date, integer)",
      ]) {
        const priv = (
          await db.query("select has_function_privilege($1, $2, 'EXECUTE') as ok", [
            role,
            fn,
          ])
        ).rows[0].ok;
        if (priv) {
          throw new Error(`Security violation: role ${role} can execute ${fn}`);
        }
      }
    }

    console.log(
      `Content & Release QA passed: ${migrations.length} migrations, Data Engineering v${track.version} (${nodesRes.rows.length} bilingual skills with valid YouTube embeds), ${REQUIRED_CURRICULUM_FILES.length} dataset files, cron privilege guards verified.`,
    );
  } finally {
    await db.close();
  }
}

await verifyFiles();
await verifyCatalogAndSecurity();
