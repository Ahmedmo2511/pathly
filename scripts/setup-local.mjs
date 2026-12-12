import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
const require = createRequire(import.meta.url);
const binDir = dirname(require.resolve("supabase/package.json"));
const cli = resolve(binDir, "dist", "supabase.js");
function run(args, capture = false) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const diagnostics = (result.stdout ?? "")
      .split(/\r?\n/)
      .filter(
        (line) =>
          !/anon_key|service_role|secret|publishable_key|eyJ|sb_secret/i.test(
            line,
          ),
      )
      .slice(-10);
    console.error(diagnostics.join("\n"));
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}
console.log(
  "Starting the Pathly development database and authentication service…",
);
run(
  [
    "start",
    "-x",
    "studio,storage-api,imgproxy,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit",
  ],
  true,
);
const local = JSON.parse(run(["status", "--output", "json"], true));
const key = local.PUBLISHABLE_KEY || local.ANON_KEY;
if (!local.API_URL || !key)
  throw new Error("Local Supabase URL or public key missing.");
if (!existsSync(".env.local")) {
  writeFileSync(
    ".env.local",
    "NEXT_PUBLIC_SUPABASE_URL=" +
      local.API_URL +
      "\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=" +
      key +
      "\n",
    { flag: "wx" },
  );
  console.log("Wrote local public connection settings to .env.local");
} else {
  console.log("Keeping the existing .env.local configuration.");
}
