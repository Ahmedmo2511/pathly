"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { client } from "@/infrastructure/supabase/server";
import { config } from "@/infrastructure/supabase/config";
import { identity } from "@/modules/identity/session";

export async function requestReset(_: string, data: FormData) {
  const email = String(data.get("email") ?? "").trim();
  if (!config() || !email.includes("@")) return "error";
  const h = await headers();
  const origin = process.env.PATHLY_APP_ORIGIN || h.get("origin");
  if (!origin || new URL(origin).host !== h.get("host")) return "error";
  const db = await client();
  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("/reset-password", origin).href,
  });
  if (error && (!error.status || error.status === 429 || error.status >= 500))
    return "error";
  return "sent";
}
export async function resetPassword(_: string, data: FormData) {
  const password = String(data.get("password") ?? "");
  const code = String(data.get("code") ?? "");
  if (
    !config() ||
    password.length < 8 ||
    password.length > 256 ||
    password !== data.get("confirm")
  )
    return "invalid";
  const db = await client();
  if (code) {
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (error) return "expired";
  } else if (!(await identity())) return "expired";
  const { error } = await db.auth.updateUser({ password });
  if (error) return "error";
  redirect("/");
}
