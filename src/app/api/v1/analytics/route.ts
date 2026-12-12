import { endpoint, invalid, isoDate } from "@/shared/api";
import { dayInZone } from "@/modules/planner/plan";
import { addDays } from "@/modules/planner/rules";
import { loadGoalConfig } from "@/modules/analytics/server";
import { sumPeriodSeconds } from "@/modules/analytics/rules";

export const GET = (request: Request) =>
  endpoint(request, async ({ db, user }) => {
    const profile = await db
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .single();
    if (profile.error) throw profile.error;

    const today = dayInZone(profile.data.timezone);
    const params = new URL(request.url).searchParams;
    const from = params.get("from") ?? addDays(today, -6);
    const to = params.get("to") ?? today;

    if (!isoDate(from) || !isoDate(to) || to < from) throw invalid();
    const spanDays =
      (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) /
      86400000;
    if (spanDays > 366) throw invalid();

    const [result, goalCfg] = await Promise.all([
      db.rpc("my_focus_days", {
        p_from: from,
        p_to: to,
      }),
      loadGoalConfig(db, user.id),
    ]);
    if (result.error) throw result.error;

    const rows = (result.data ?? []).map((row) => ({
      local_date: row.local_date,
      focus_seconds: Number(row.focus_seconds ?? 0),
    }));

    return {
      timezone: profile.data.timezone,
      from,
      to,
      goalSeconds: goalCfg.dailyGoalSeconds,
      totalSeconds: sumPeriodSeconds(rows, from, to),
      freshness: new Date().toISOString(),
      days: rows.map((row) => ({
        date: row.local_date,
        focusSeconds: row.focus_seconds,
      })),
    };
  });
