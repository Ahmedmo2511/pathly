import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { config } from "./config";
import type { Database } from "./database.types";
export async function client() {
  const env = config();
  if (!env) throw new Error("Configure the local Supabase environment first.");
  const jar = await cookies();
  return createServerClient<Database>(env.url, env.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          for (const { name, value, options } of values)
            jar.set(name, value, options);
        } catch {
          /* Server Components are read-only. The proxy persists token refreshes. */
        }
      },
    },
  });
}
