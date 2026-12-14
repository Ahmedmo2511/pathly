import { locale, optionalWorkspace } from "@/modules/identity/session";
import { dayInZone, taskFields, type Task } from "@/modules/planner/plan";
import { addDays } from "@/modules/planner/rules";
import { CalendarView } from "@/modules/planner/calendar-view";
import { isoDate } from "@/shared/api";

export default async function Calendar({
  searchParams,
}: PageProps<"/calendar">) {
  const [{ db, profile }, lang, { date }] = await Promise.all([
    optionalWorkspace(),
    locale(),
    searchParams,
  ]);
  const today = dayInZone(profile?.timezone ?? "UTC"),
    selected =
      typeof date === "string" &&
      isoDate(date) &&
      date >= "1901-01-01" &&
      date < "9999-01-01"
        ? date
        : today;
  const start = selected.slice(0, 8) + "01",
    from = addDays(start, -7),
    to = addDays(start, 40);
  let tasks: Task[] = [],
    days: { local_date: string; focus_seconds: number }[] = [];
  if (profile && db) {
    const [rows, focus] = await Promise.all([
      db
        .from("tasks")
        .select(taskFields)
        .eq("user_id", profile.id)
        .is("archived_at", null)
        .gte("due_date", from)
        .lte("due_date", to)
        .order("sort_order"),
      db.rpc("my_focus_days", { p_from: from, p_to: to }),
    ]);
    if (rows.error || focus.error) throw new Error("Calendar unavailable");
    tasks = rows.data as Task[];
    days = focus.data;
  }
  return (
    <CalendarView
      key={selected}
      selected={selected}
      useToday={!date}
      today={today}
      tasks={tasks}
      days={days}
      lang={lang}
    />
  );
}
