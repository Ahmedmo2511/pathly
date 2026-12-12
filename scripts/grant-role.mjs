import { spawnSync } from "node:child_process";

const [, , email, role, flag] = process.argv;
const VALID_ROLES = new Set(["curator", "admin"]);

if (!email || !VALID_ROLES.has(role) || (flag && flag !== "--revoke")) {
  console.error(
    "Usage: node scripts/grant-role.mjs <email> <curator|admin> [--revoke]",
  );
  process.exit(1);
}

const check = spawnSync(
  "docker",
  ["inspect", "-f", "{{.State.Running}}", "supabase_db_pathly"],
  { encoding: "utf8" },
);

if (check.status !== 0 || check.stdout.trim() !== "true") {
  console.error(
    "Local container supabase_db_pathly is not running. Start it with: npm run setup:local",
  );
  process.exit(1);
}

const sql =
  flag === "--revoke"
    ? `
with target as (
  select id from auth.users where lower(email) = lower(:'email')
)
delete from public.platform_roles
where user_id in (select id from target) and role = :'role'
returning user_id, role;
`
    : `
do $$
declare
  v_user uuid;
  v_email text := :'email';
  v_role text := :'role';
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then
    raise exception 'No local user found for email %', v_email;
  end if;
  insert into public.profiles(id, display_name) values (v_user, 'Staff') on conflict do nothing;
  insert into public.platform_roles(user_id, role) values (v_user, v_role) on conflict do nothing;
end $$;
select u.email, r.role, r.granted_at
from public.platform_roles r
join auth.users u on u.id = r.user_id
where lower(u.email) = lower(:'email');
`;

const result = spawnSync(
  "docker",
  [
    "exec",
    "-i",
    "supabase_db_pathly",
    "psql",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    `email=${email}`,
    "-v",
    `role=${role}`,
  ],
  { input: sql, encoding: "utf8" },
);

if (result.status !== 0) {
  console.error(result.stderr || "Role command failed.");
  process.exit(result.status ?? 1);
}

console.log(result.stdout.trim());
