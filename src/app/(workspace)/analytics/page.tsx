import { RangeSummary } from "@/modules/analytics/range";
import { SessionHistory } from "@/modules/analytics/history";
import { recentSessions } from "@/modules/analytics/sessions";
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
      <section className="panel account-gate">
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
  const [analytics, history, taskList, roomList] = await Promise.all([
    loadPersonalAnalytics(db, profile.id, profile.timezone, today),
    recentSessions(),
    db.from("tasks").select("id,title").eq("user_id", profile.id).limit(1000),
    db.from("study_rooms").select("id,name"),
  ]);
  return (
    <div className="stack">
      <AnalyticsView analytics={analytics} lang={lang} />
      <RangeSummary
        today={today}
        weekSeconds={analytics.week.seconds}
        lang={lang}
        userId={profile.id}
      />
      <SessionHistory
        lang={lang}
        items={history}
        timezone={profile.timezone}
        tasks={Object.fromEntries(
          (taskList.data ?? []).map((r) => [r.id, r.title]),
        )}
        rooms={Object.fromEntries(
          (roomList.data ?? []).map((r) => [r.id, r.name]),
        )}
      />
    </div>
  );
}
