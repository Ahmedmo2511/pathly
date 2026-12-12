import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

export const alice = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const bob = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export async function createDatabase() {
  const db = new PGlite();

  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant all on functions to anon,authenticated;`);

  for (const file of (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
  }

  const seed = await readFile("supabase/seed.sql", "utf8");
  await db.exec(seed);
  await db.exec(seed);

  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2),($3,$4)",
    [
      alice,
      { display_name: "Alice", timezone: "Africa/Cairo" },
      bob,
      { display_name: "Bob" },
    ],
  );

  const skill = (await db.query("select id from skills order by slug limit 1"))
    .rows[0].id;
  const release = (await db.query("select current_release_id from tracks"))
    .rows[0].current_release_id;

  async function asUser(id, fn) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        id,
      ]);
      return fn(tx);
    });
  }

  return { db, asUser, alice, bob, skill, release, seed };
}
