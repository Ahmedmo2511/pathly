import { locale, optionalWorkspace } from "@/modules/identity/session";
import { loadTasks, dayInZone } from "@/modules/planner/plan";
import { FocusTimer } from "@/modules/focus/focus-timer";
export default async function Focus() {
  const [{ profile, db }, lang] = await Promise.all([
    optionalWorkspace(),
    locale(),
  ]);
  const tasks =
    db && profile
      ? await loadTasks(db, profile.id, dayInZone(profile.timezone))
      : [];
  return <FocusTimer lang={lang} variant="full" tasks={tasks} />;
}
