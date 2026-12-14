import "server-only";
import { addDays } from "@/modules/planner/rules";
import { workspace } from "@/modules/identity/session";
// Include the adjacent UTC dates so this covers local days across DST changes.
export async function sessionCount(today: string) {
  const { db, profile } = await workspace();
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: profile.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  let total = 0;
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db
      .from("study_sessions")
      .select("ended_at")
      .eq("user_id", profile.id)
      .eq("state", "completed")
      .gte("ended_at", addDays(today, -1) + "T00:00:00Z")
      .lt("ended_at", addDays(today, 2) + "T00:00:00Z")
      .order("id")
      .range(offset, offset + 499);
    if (error) throw error;
    total += data.filter(
      (x) => x.ended_at && local.format(new Date(x.ended_at)) === today,
    ).length;
    if (data.length < 500) return total;
  }
}
export async function recentSessions() {
  const { db, profile } = await workspace();
  const { data, error } = await db
    .from("study_sessions")
    .select(
      "id,started_at,ended_at,state,mode,room_id,task_id,focus_intervals(started_at,ended_at)",
    )
    .eq("user_id", profile.id)
    .in("state", ["completed", "interrupted"])
    .order("ended_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    when: row.started_at,
    ended: row.ended_at,
    task: row.task_id,
    room: row.room_id,
    mode: row.mode,
    state: row.state,
    day: new Intl.DateTimeFormat("en-CA", {
      timeZone: profile.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(row.ended_at ?? row.started_at)),
    seconds: Math.floor(
      row.focus_intervals.reduce(
        (sum, x) =>
          sum +
          (x.ended_at
            ? Math.max(0, Date.parse(x.ended_at) - Date.parse(x.started_at))
            : 0),
        0,
      ) / 1000,
    ),
  }));
}
export type HistoryItem = Awaited<ReturnType<typeof recentSessions>>[number];
