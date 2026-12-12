import Link from "next/link";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { dayInZone } from "@/modules/planner/plan";
import { loadPersonalAnalytics } from "@/modules/analytics/server";
import { AnalyticsView } from "@/modules/analytics/analytics-view";
import { words } from "@/shared/locale";

export default async function AnalyticsPage() {
  const [{ db, profile }, lang] = await Promise.all([
    optionalWorkspace(),
    locale(),
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);

  if (!db || !profile) {
    return (
      <section className="panel">
        <h1>{t("التحليلات والأهداف", "Analytics & goals")}</h1>
        <p className="intro">
          {t(
            "سجّل الدخول أو أنشئ حساباً لمتابعة خريطة نشاطك وتخصيص هدف التركيز اليومي ومقارنة فتراتك.",
            "Sign in or create an account to track your focus heatmap, daily streak goals, plan completion, and weekly/monthly comparisons.",
          )}
        </p>
        <div className="detail-actions">
          <Link className="primary" href="/sign-in?mode=signup">
            {t("إنشاء حساب", "Create account")}
          </Link>
          <Link className="secondary" href="/sign-in">
            {t("تسجيل الدخول", "Sign in")}
          </Link>
        </div>
      </section>
    );
  }

  const today = dayInZone(profile.timezone);
  const analytics = await loadPersonalAnalytics(
    db,
    profile.id,
    profile.timezone,
    today,
  );
  return <AnalyticsView analytics={analytics} lang={lang} />;
}
