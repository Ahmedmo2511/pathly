import Link from "next/link";
import { TourInvitation } from "./onboarding/tour";
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  CheckCircle2,
  Clock3,
  Flame,
  Timer,
  Target,
  Users,
  GraduationCap,
} from "lucide-react";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { dayInZone, loadPlan } from "@/modules/planner/plan";
import { tracks, loadRoadmap } from "@/modules/learning/catalog";
import { GuestHome } from "@/modules/learning/guest-home";
import { FocusTimer } from "@/modules/focus/focus-timer";
import { loadFocusStats } from "@/modules/focus/stats";
import { loadMyRooms } from "@/modules/rooms/server";
import { words } from "@/shared/locale";
import { Planner } from "@/modules/planner/planner";
import { duration } from "@/modules/analytics/duration";
import { Bars, Ring } from "@/modules/analytics/visuals";
import { sessionCount } from "@/modules/analytics/sessions";

export default async function Home() {
  const [{ db, profile }, lang] = await Promise.all([
    optionalWorkspace(),
    locale(),
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);
  const today = dayInZone(profile?.timezone ?? "UTC");
  async function course() {
    if (!db) return null;
    const catalog = await tracks(db);
    const first = catalog.find((track) => track.slug === "data-engineering");
    return first ? loadRoadmap(db, first, profile?.id ?? null) : null;
  }
  const [roadmap, tasks, stats, rooms, sessions] = await Promise.all([
    course().catch(() => null),
    db && profile ? loadPlan(db, profile.id, today) : [],
    db && profile ? loadFocusStats(db, today, profile.id) : null,
    db && profile ? loadMyRooms(db) : [],
    profile ? sessionCount(today) : 0,
  ]);
  const next = roadmap?.topics.find((topic) => topic.state !== "completed");
  const scheduled = tasks.filter((x) => x.due_date === today);
  const metrics = stats
    ? [
        {
          icon: Clock3,
          label: t("وقت التركيز", "Focus time"),
          value: duration(stats.todaySeconds, lang),
        },
        {
          icon: CheckCircle2,
          label: t("مهام مكتملة", "Tasks done"),
          value:
            scheduled.filter((x) => x.state === "completed").length +
            " / " +
            scheduled.length,
        },
        {
          icon: Flame,
          label: t("سلسلة متواصلة", "Current streak"),
          value:
            stats.streak + " " + t("أيام", stats.streak === 1 ? "day" : "days"),
        },
        { icon: Timer, label: t("الجلسات", "Sessions"), value: sessions },
      ]
    : [];
  const study = (
    <section className="panel study-preview">
      <div className="panel-title">
        <h2>
          <Users size={21} />
          {t("غرف الدراسة", "Study rooms")}
        </h2>
        <Link className="card-link" href="/rooms">
          {t("استكشف", "Explore")}
          <ArrowUpRight size={16} />
        </Link>
      </div>
      {rooms.length ? (
        <div className="stack">
          {rooms.slice(0, 3).map((room) => (
            <Link
              key={room.id}
              className="room-preview-row"
              href={"/rooms/" + room.id}
            >
              <bdi>{room.name}</bdi>
              <span className="badge">
                {room.studyingCount} {t("يركزون", "focusing")} ·{" "}
                {room.memberCount}/{room.capacity}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <Link className="study-cover" href="/rooms">
          <span>{t("ركّز مع أصدقائك", "Focus together")}</span>
          <small>
            {t("أنشئ غرفة خاصة أو انضم إليها", "Create or join a private room")}
          </small>
        </Link>
      )}
    </section>
  );
  return (
    <div className="dashboard">
      <FocusTimer lang={lang} variant="hero" tasks={tasks} />
      {stats && (
        <div className="overview panel">
          {metrics.map(({ icon: Icon, label, value }) => (
            <div key={label}>
              <span>
                <Icon size={22} />
              </span>
              <div>
                <strong dir="auto">{value}</strong>
                <small>{label}</small>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="dashboard-grid">
        <div className="stack">
          <Planner tasks={tasks} today={today} lang={lang} view="home" />
          {!profile ? (
            <GuestHome roadmap={roadmap} lang={lang} />
          ) : (
            roadmap && (
              <aside className="panel learning-preview">
                <div className="panel-title">
                  <h2>
                    <GraduationCap size={22} />
                    {roadmap.track.title}
                  </h2>
                  <Link
                    className="card-link"
                    href={next ? "/roadmap?skill=" + next.id : "/roadmap"}
                  >
                    {t("افتح المسار", "Open roadmap")}
                    <ArrowUpRight size={16} />
                  </Link>
                </div>
                <p className="personal-hint">
                  {next
                    ? t("المهارة التالية", "Next skill")
                    : t("اكتمل المسار", "Roadmap complete")}
                </p>
                {next && <strong dir="auto">{next.title}</strong>}
              </aside>
            )
          )}
        </div>
        <div className="stack">
          {stats && (
            <>
              <section className="panel">
                <div className="panel-title">
                  <h2>
                    <ChartNoAxesColumn size={21} />
                    {t("تركيزك", "Your focus")}
                  </h2>
                  <Link href="/analytics" className="card-link">
                    {t("التفاصيل", "Details")}
                    <ArrowUpRight size={16} />
                  </Link>
                </div>
                <div className="split">
                  <strong>
                    {duration(
                      stats.week.reduce((s, x) => s + x.focus_seconds, 0),
                      lang,
                    )}
                  </strong>
                  <small>{t("آخر ٧ أيام", "Last 7 days")}</small>
                </div>
                <Bars
                  days={stats.week.map((x) => ({
                    date: x.local_date,
                    focusSeconds: x.focus_seconds,
                  }))}
                  goal={stats.goalSeconds}
                  lang={lang}
                />
              </section>
              <section className="panel goal">
                <Ring
                  percent={(stats.todaySeconds * 100) / stats.goalSeconds}
                />
                <div>
                  <h2>
                    <Target size={18} />
                    {t("هدف اليوم", "Daily goal")}
                  </h2>
                  <p>
                    {duration(stats.todaySeconds, lang)} /{" "}
                    {duration(stats.goalSeconds, lang)}
                  </p>
                  <Link className="card-link" href="/analytics#goal">
                    {t("تعديل الهدف", "Edit goal")}
                  </Link>
                </div>
              </section>
            </>
          )}
          {study}
          {!profile && <TourInvitation lang={lang} />}
        </div>
      </div>
    </div>
  );
}
