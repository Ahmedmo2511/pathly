import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { client } from "@/infrastructure/supabase/server";
import { config } from "@/infrastructure/supabase/config";
import { type Locale, localeCookie } from "@/shared/locale";
import { type Theme, THEME_COOKIE } from "@/shared/theme";

export type StaffRole = "curator" | "admin";

export type Profile = {
  id: string;
  display_name: string;
  bio: string;
  has_avatar: boolean;
  timezone: string;
  locale: Locale;
};

export const identity = cache(async () => {
  if (!config()) return null;
  const db = await client();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error && error.status && error.status >= 500) throw error;
  if (!user) return null;
  return { db, user };
});

export const locale = cache(async (): Promise<Locale> => {
  const chosen = (await cookies()).get(localeCookie)?.value;
  if (chosen === "ar" || chosen === "en") return chosen;
  const session = await identity();
  if (session) {
    const { data } = await session.db
      .from("profiles")
      .select("locale")
      .eq("id", session.user.id)
      .single();
    if (data?.locale === "ar") return "ar";
  }
  return "en";
});

export const themePreference = cache(async (): Promise<Theme | undefined> => {
  const value = (await cookies()).get(THEME_COOKIE)?.value;
  return value === "dark" || value === "light" ? value : undefined;
});

export const optionalWorkspace = cache(async () => {
  if (!config()) return { db: null, user: null, profile: null };
  const session = await identity();
  if (!session) return { db: await client(), user: null, profile: null };
  const { data, error } = await session.db
    .from("profiles")
    .select("id,display_name,bio,has_avatar,timezone,locale")
    .eq("id", session.user.id)
    .single<Profile>();
  if (error) throw error;
  return { ...session, profile: data };
});

export const workspace = cache(async () => {
  const session = await optionalWorkspace();
  if (!session.db || !session.user || !session.profile) redirect("/sign-in");
  return { db: session.db, user: session.user, profile: session.profile };
});

export const userRoles = cache(async (): Promise<StaffRole[]> => {
  const session = await identity();
  if (!session) return [];
  const { data, error } = await session.db
    .from("platform_roles")
    .select("role")
    .eq("user_id", session.user.id);
  if (error) return [];
  return (data ?? []).flatMap((r) =>
    r.role === "curator" || r.role === "admin" ? [r.role] : [],
  );
});

export const staffWorkspace = cache(async (adminOnly = false) => {
  const session = await workspace();
  const roles = await userRoles();
  const authorized = adminOnly ? roles.includes("admin") : roles.length > 0;
  return { ...session, roles, authorized };
});
