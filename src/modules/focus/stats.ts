import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import { addDays } from "@/modules/planner/rules";
import { STREAK_GOAL_SECONDS } from "./rules";
import { loadGoalConfig } from "@/modules/analytics/server";
import { streakWithGoalHistory } from "@/modules/analytics/rules";

export type FocusDay = {
  local_date: string;
  focus_seconds: number;
};

export type FocusStats = {
  todaySeconds: number;
  week: FocusDay[];
  streak: number;
  goalSeconds: number;
};

export async function loadFocusStats(
  db: SupabaseClient<Database>,
  today: string,
  userId?: string,
): Promise<FocusStats> {
  const from = addDays(today, -365);
  const [{ data, error }, goalCfg] = await Promise.all([
    db.rpc("my_focus_days", {
      p_from: from,
      p_to: today,
    }),
    userId
      ? loadGoalConfig(db, userId)
      : Promise.resolve({
          dailyGoalSeconds: STREAK_GOAL_SECONDS,
          history: [],
        }),
  ]);
  if (error) throw error;
  const days: FocusDay[] = (data ?? []).map((row) => ({
    local_date: row.local_date,
    focus_seconds: Number(row.focus_seconds ?? 0),
  }));
  const todayRow = days.find((d) => d.local_date === today);
  return {
    todaySeconds: todayRow?.focus_seconds ?? 0,
    week: days.slice(-7),
    streak: streakWithGoalHistory(
      days,
      today,
      goalCfg.history,
      STREAK_GOAL_SECONDS,
    ),
    goalSeconds: goalCfg.dailyGoalSeconds,
  };
}
