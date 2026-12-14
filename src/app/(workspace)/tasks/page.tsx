import { ListChecks } from "lucide-react";
import { locale, optionalWorkspace } from "@/modules/identity/session";
import { dayInZone, taskFields, type Task } from "@/modules/planner/plan";
import { Planner } from "@/modules/planner/planner";
import { words } from "@/shared/locale";

export default async function TasksPage() {
  const { db, profile } = await optionalWorkspace(),
    lang = await locale();
  const t = (ar: string, en: string) => words(lang, ar, en);
  const today = dayInZone(profile?.timezone ?? "UTC");
  const tasks: Task[] = [];
  if (db && profile) {
    const size = 500;
    for (;;) {
      const result = await db
        .from("tasks")
        .select(taskFields)
        .eq("user_id", profile.id)
        .is("archived_at", null)
        .order("due_date", { ascending: false })
        .order("sort_order")
        .order("id")
        .range(tasks.length, tasks.length + size - 1);
      if (result.error) throw result.error;
      tasks.push(...(result.data as Task[]));
      if (result.data.length < size) break;
    }
  }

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
      <Planner tasks={tasks} today={today} lang={lang} />
    </>
  );
}
