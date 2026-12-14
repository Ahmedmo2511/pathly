import Link from "next/link";
import {
  Award,
  Flame,
  Timer,
  BookOpenCheck,
  Users,
  GraduationCap,
} from "lucide-react";
import { words } from "@/shared/locale";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { loadFocusStats } from "@/modules/focus/stats";
import { loadMyRooms } from "@/modules/rooms/server";
import { dayInZone } from "@/modules/planner/plan";
import { Medal } from "@/modules/analytics/medal";
export default async function Achievements() {
  const [{ profile, db }, lang] = await Promise.all([
    optionalWorkspace(),
    locale(),
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);
  if (!db || !profile)
    return (
      <section className="panel account-gate">
        <h1>{t("الإنجازات", "Achievements")}</h1>
        <p className="intro">
          {t(
            "سجّل الدخول لمتابعة تقدمك.",
            "Sign in to see milestones for your study sessions, tasks and learning progress.",
          )}
        </p>
        <div className="detail-actions">
          <Link className="primary" href="/sign-in?next=/achievements">
            {t("تسجيل الدخول", "Sign in")}
          </Link>
        </div>
      </section>
    );
  const [sessions, tasks, skills, stats, rooms] = await Promise.all([
    db
      .from("study_sessions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", profile.id)
      .eq("state", "completed"),
    db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", profile.id)
      .eq("state", "completed"),
    db
      .from("skill_progress")
      .select("skill_id", { count: "exact", head: true })
      .eq("user_id", profile.id)
      .eq("state", "completed"),
    loadFocusStats(db, dayInZone(profile.timezone), profile.id),
    loadMyRooms(db),
  ]);
  if (sessions.error || tasks.error || skills.error)
    throw new Error("Progress unavailable");
  const count = sessions.count ?? 0;
  return (
    <div className="stack">
      <h1>{t("الإنجازات", "Achievements")}</h1>
      <p className="intro">
        {t(
          "تعكس هذه الشارات تقدمك الحالي.",
          "These badges reflect your current progress.",
        )}
      </p>
      <div className="achievements">
        <Medal
          icon={Award}
          lang={lang}
          title={t("أول خطوة", "First step")}
          description={t("أكمل أول جلسة", "Finish your first session")}
          value={count}
          goal={1}
        />
        <Medal
          icon={Timer}
          lang={lang}
          title={t("تركيز عميق", "Deep worker")}
          description={t("أكمل ١٠ جلسات", "Complete 10 focus sessions")}
          value={count}
          goal={10}
        />
        <Medal
          icon={Flame}
          lang={lang}
          title={t("الاستمرارية", "Consistency")}
          description={t(
            "حافظ على سلسلة ٧ أيام",
            "Maintain a seven-day streak",
          )}
          value={stats.streak}
          goal={7}
        />
        <Medal
          icon={Users}
          lang={lang}
          title={t("روح الفريق", "Team player")}
          description={t("كن عضواً في غرفة", "Belong to a study room")}
          value={rooms.length}
          goal={1}
        />
        <Medal
          icon={GraduationCap}
          lang={lang}
          title={t("المتعلم", "Explorer")}
          description={t("أكمل مهارة رسمية", "Complete an official skill")}
          value={skills.count ?? 0}
          goal={1}
        />
        <Medal
          icon={BookOpenCheck}
          lang={lang}
          title={t("إتقان المهام", "Task master")}
          description={t("أكمل ١٠٠ مهمة", "Complete 100 tasks")}
          value={tasks.count ?? 0}
          goal={100}
        />
      </div>
    </div>
  );
}
