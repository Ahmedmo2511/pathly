import Link from "next/link";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { loadBuddies } from "@/modules/buddies/server";
import { BuddiesView } from "@/modules/buddies/buddies-view";
import { words } from "@/shared/locale";

export default async function BuddiesPage({
  searchParams,
}: PageProps<"/buddies">) {
  const [{ db, profile }, lang, sp] = await Promise.all([
    optionalWorkspace(),
    locale(),
    searchParams,
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);
  const rawInvite = typeof sp.invite === "string" ? sp.invite : "";

  if (!db || !profile) {
    const nextPath = rawInvite
      ? `/buddies?invite=${encodeURIComponent(rawInvite)}`
      : "/buddies";
    return (
      <section className="panel">
        <h1>{t("رفقاء الدراسة", "Study buddies")}</h1>
        <p className="intro">
          {t(
            "سجّل الدخول أو أنشئ حساباً للاتصال برفقاء الدراسة ومقارنة تقدّم المسار الرسمي بخصوصية كاملة.",
            "Sign in or create an account to connect with study buddies via single-use invite links and compare official track progress with opt-in privacy.",
          )}
        </p>
        <div className="detail-actions">
          <Link
            className="primary"
            href={`/sign-in?mode=signup&next=${encodeURIComponent(nextPath)}`}
          >
            {t("إنشاء حساب", "Create account")}
          </Link>
          <Link
            className="secondary"
            href={`/sign-in?next=${encodeURIComponent(nextPath)}`}
          >
            {t("تسجيل الدخول", "Sign in")}
          </Link>
        </div>
      </section>
    );
  }

  const initial = await loadBuddies(db);
  return (
    <BuddiesView
      initial={initial}
      initialInviteToken={rawInvite}
      lang={lang}
    />
  );
}
