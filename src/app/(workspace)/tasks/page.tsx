import { ListChecks } from "lucide-react";
import { locale, workspace } from "@/modules/identity/session";
import { dayInZone, loadTasks } from "@/modules/planner/plan";
import { TaskBoard } from "@/modules/planner/task-board";
import { words } from "@/shared/locale";

export default async function TasksPage() {
  const { db, profile } = await workspace(),
    lang = await locale();
  const t = (ar: string, en: string) => words(lang, ar, en);
  const today = dayInZone(profile.timezone);
  const tasks = await loadTasks(db, profile.id, today);

  return (
    <>
      <div className="eyeline">
        <ListChecks size={16} />
        {t("إدارة المهام", "Task planner")}
      </div>
      <h1>{t("مهامي", "My tasks")}</h1>
      <p className="intro">
        {t(
          "نظّم مهام اليوم والأيام القادمة وحدّد الأولوية والمدة.",
          "Organize today and upcoming tasks with priorities and time estimates.",
        )}
      </p>
      <TaskBoard tasks={tasks} today={today} lang={lang} />
    </>
  );
}
