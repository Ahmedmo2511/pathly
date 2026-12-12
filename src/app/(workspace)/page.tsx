import Link from "next/link";
import {
  BarChart3,
  CalendarDays,
  Flame,
  MoveUpRight,
  Route,
  Timer,
  Users,
} from "lucide-react";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { dayInZone, loadPlan } from "@/modules/planner/plan";
import { tracks, loadRoadmap } from "@/modules/learning/catalog";
import { GuestHome } from "@/modules/learning/guest-home";
import { loadFocusStats } from "@/modules/focus/stats";
import { loadMyRooms } from "@/modules/rooms/server";
import { words } from "@/shared/locale";
import { DailyPlan } from "@/modules/planner/daily-plan";

export default async function Home() {
  const [{ db, profile }, lang] = await Promise.all([
    optionalWorkspace(),
    locale(),
  ]);

  if (!db || !profile) {
    const catalog = db ? await tracks(db) : [];
    const first = catalog.find((track) => track.slug === "data-engineering");
    const roadmap =
      db && first ? await loadRoadmap(db, first, null) : null;
    return <GuestHome roadmap={roadmap} lang={lang} />;
  }

  const t = (ar: string, en: string) => words(lang, ar, en),
    today = dayInZone(profile.timezone);
  const [tasks, catalog, stats, myRooms] = await Promise.all([
    loadPlan(db, profile.id, today),
    tracks(db),
    loadFocusStats(db, today, profile.id),
    loadMyRooms(db),
  ]);
  const first = catalog.find((track) => track.slug === "data-engineering");
  const roadmap = first ? await loadRoadmap(db, first, profile.id) : null;
  const next = roadmap?.topics.find((topic) => topic.state !== "completed");
  const todayMinutes = Math.floor(stats.todaySeconds / 60);
  const goalMinutes = Math.round(stats.goalSeconds / 60);
  const maxWeekSeconds = Math.max(
    stats.goalSeconds,
    ...stats.week.map((d) => d.focus_seconds),
  );

  return (
    <>
      <div className="eyeline">
        <CalendarDays size={16} />
        {new Intl.DateTimeFormat(lang, {
          dateStyle: "full",
          timeZone: profile.timezone,
        }).format(new Date())}
      </div>
      <h1>{t("خطة اليوم", "Today’s plan")}</h1>
      <p className="intro">
        {t("أهلاً، ", "Welcome, ")}
        <bdi>{profile.display_name}</bdi>.
      </p>
      <div className="home-grid">
        <DailyPlan tasks={tasks} today={today} lang={lang} />
        <div className="home-side">
          {roadmap && (
            <aside className="track-card">
              <Route size={30} />
              <span className="card-kicker">
                {t("مسارك الدراسي", "Your learning roadmap")}
              </span>
              <h2 dir="auto">{roadmap.track.title}</h2>
              <p>
                {next
                  ? t("المهارة التالية", "Next skill")
                  : t("اكتمل المسار", "Roadmap complete")}
              </p>
              {next && <strong dir="auto">{next.title}</strong>}
              <Link
                className="light-link"
                href={next ? "/roadmap?skill=" + next.id : "/roadmap"}
              >
                {t("افتح المسار", "Open roadmap")}
                <MoveUpRight size={16} />
              </Link>
            </aside>
          )}
          <aside className="panel focus-card">
            <div className="panel-title">
              <h2>
                <Timer size={20} />
                {t("وقت التركيز", "Your focus")}
              </h2>
              <span className="count">
                <Flame size={15} />
                {stats.streak}{" "}
                {t("أيام", stats.streak === 1 ? "day" : "days")}
              </span>
            </div>
            <div className="focus-summary">
              <div>
                <strong dir="ltr">{todayMinutes}</strong>{" "}
                <span>{t("دقيقة اليوم", "min today")}</span>
              </div>
              <p>
                {t("الهدف اليومي للسلسلة:", "Daily streak goal:")}{" "}
                <span dir="ltr">{goalMinutes}</span> {t("دقيقة", "min")}
              </p>
            </div>
            <ul
              className="week-days"
              aria-label={t("تركيز آخر 7 أيام", "Last 7 days focus")}
            >
              {stats.week.map((day) => {
                const mins = Math.floor(day.focus_seconds / 60);
                const pct = Math.min(
                  100,
                  Math.round((day.focus_seconds / maxWeekSeconds) * 100),
                );
                return (
                  <li key={day.local_date}>
                    <span className="week-date" dir="ltr">
                      {day.local_date.slice(5)}
                    </span>
                    <span className="week-bar" aria-hidden="true">
                      <span style={{ width: pct + "%" }} />
                    </span>
                    <span className="week-min" dir="ltr">
                      {mins} {t("د", "m")}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="panel-footer-link">
              <Link className="quiet" href="/analytics">
                <BarChart3 size={15} />
                {t("كل التحليلات والأهداف", "Full analytics & goals")}
              </Link>
            </div>
          </aside>
          <aside className="panel rooms-preview-card">
            <div className="panel-title">
              <h2>
                <Users size={18} />
                {t("غرف الدراسة", "Study rooms")}
              </h2>
              <Link className="quiet" href="/rooms">
                {t("عرض الكل", "View all")}
              </Link>
            </div>
            {myRooms.length === 0 ? (
              <p className="personal-hint">
                {t(
                  "انضم إلى غرفة دراسة خاصة أو أنشئ واحدة للمذاكرة مع زملائك.",
                  "Create or join a private study room to focus alongside friends.",
                )}
              </p>
            ) : (
              <ul className="rooms-preview-list">
                {myRooms.slice(0, 3).map((rm) => (
                  <li key={rm.id}>
                    <Link href={`/rooms/${rm.id}`} className="room-preview-row">
                      <strong dir="auto">
                        <bdi>{rm.name}</bdi>
                      </strong>
                      <span className="badge" dir="ltr">
                        {rm.studyingCount} {t("يدرس", "studying")} ·{" "}
                        {rm.memberCount}/{rm.capacity}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </>
  );
}
