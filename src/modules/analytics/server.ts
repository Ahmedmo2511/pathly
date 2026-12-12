import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import { addDays } from "@/modules/planner/rules";
import { STREAK_GOAL_SECONDS } from "@/modules/focus/rules";
import {
  dailyPlanCompletion,
  goalForDate,
  heatmapIntensity,
  streakWithGoalHistory,
  sumPeriodSeconds,
  type DayBucket,
  type GoalHistoryEntry,
} from "./rules";

export type HeatmapDay = {
  date: string;
  focusSeconds: number;
  goalSeconds: number;
  level: 0 | 1 | 2 | 3 | 4;
};

export type PeriodMetric = {
  from: string;
  to: string;
  seconds: number;
  previousFrom: string;
  previousTo: string;
  previousSeconds: number;
  deltaSeconds: number;
  days: { date: string; focusSeconds: number }[];
};

export type TrackProgressSummary = {
  trackId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  requiredTotal: number;
  requiredCompleted: number;
  percent: number;
};

export type PersonalAnalytics = {
  timezone: string;
  today: string;
  dailyGoalSeconds: number;
  todaySeconds: number;
  streak: number;
  day: PeriodMetric;
  week: PeriodMetric;
  month: PeriodMetric;
  heatmap: HeatmapDay[];
  todayPlan: {
    scheduled: number;
    completed: number;
    percent: number | null;
  };
  completedTasksLast30: number;
  tracks: TrackProgressSummary[];
  generatedAt: string;
};

export async function loadGoalConfig(
  db: SupabaseClient<Database>,
  userId: string,
): Promise<{ dailyGoalSeconds: number; history: GoalHistoryEntry[] }> {
  const [prefRes, histRes] = await Promise.all([
    db
      .from("user_preferences")
      .select("daily_goal_seconds")
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("goal_history")
      .select("effective_date, goal_seconds")
      .eq("user_id", userId)
      .order("effective_date", { ascending: true }),
  ]);
  if (prefRes.error) throw prefRes.error;
  if (histRes.error) throw histRes.error;

  return {
    dailyGoalSeconds: prefRes.data?.daily_goal_seconds ?? STREAK_GOAL_SECONDS,
    history: (histRes.data ?? []).map((row) => ({
      effective_date: row.effective_date,
      goal_seconds: row.goal_seconds,
    })),
  };
}

export async function loadPersonalAnalytics(
  db: SupabaseClient<Database>,
  userId: string,
  timezone: string,
  today: string,
): Promise<PersonalAnalytics> {
  const from365 = addDays(today, -365);
  const from30 = addDays(today, -29);

  const [focusRes, goalCfg, tasksRes, tracksRes, progressRes] =
    await Promise.all([
      db.rpc("my_focus_days", { p_from: from365, p_to: today }),
      loadGoalConfig(db, userId),
      db
        .from("tasks")
        .select("id, due_date, state, completed_at")
        .eq("user_id", userId)
        .is("archived_at", null)
        .gte("due_date", from30),
      db
        .from("tracks")
        .select("id, slug, title, title_en, current_release_id")
        .not("current_release_id", "is", null),
      db
        .from("skill_progress")
        .select("skill_id, state")
        .eq("user_id", userId),
    ]);

  if (focusRes.error) throw focusRes.error;
  if (tasksRes.error) throw tasksRes.error;
  if (tracksRes.error) throw tracksRes.error;
  if (progressRes.error) throw progressRes.error;

  const allDays: DayBucket[] = (focusRes.data ?? []).map((row) => ({
    local_date: row.local_date,
    focus_seconds: Number(row.focus_seconds ?? 0),
  }));

  const fallbackGoal = STREAK_GOAL_SECONDS;
  const currentGoal = goalCfg.dailyGoalSeconds;
  const effectiveHistory = goalCfg.history;

  const todaySeconds = sumPeriodSeconds(allDays, today, today);
  const currentStreak = streakWithGoalHistory(
    allDays,
    today,
    effectiveHistory,
    fallbackGoal,
  );

  function buildPeriod(spanDays: number): PeriodMetric {
    const from = addDays(today, -(spanDays - 1));
    const prevTo = addDays(from, -1);
    const prevFrom = addDays(prevTo, -(spanDays - 1));
    const seconds = sumPeriodSeconds(allDays, from, today);
    const previousSeconds = sumPeriodSeconds(allDays, prevFrom, prevTo);
    const slice = allDays
      .filter((d) => d.local_date >= from && d.local_date <= today)
      .map((d) => ({ date: d.local_date, focusSeconds: d.focus_seconds }));
    return {
      from,
      to: today,
      seconds,
      previousFrom: prevFrom,
      previousTo: prevTo,
      previousSeconds,
      deltaSeconds: seconds - previousSeconds,
      days: slice,
    };
  }

  const heatmapStart = addDays(today, -90);
  const heatmap: HeatmapDay[] = allDays
    .filter((d) => d.local_date >= heatmapStart && d.local_date <= today)
    .map((d) => {
      const g = goalForDate(d.local_date, effectiveHistory, fallbackGoal);
      return {
        date: d.local_date,
        focusSeconds: d.focus_seconds,
        goalSeconds: g,
        level: heatmapIntensity(d.focus_seconds, g),
      };
    });

  const tasks = tasksRes.data ?? [];
  const todayTasks = tasks.filter((t) => t.due_date === today);
  const todayCompleted = todayTasks.filter((t) => t.state === "completed").length;
  const completedTasksLast30 = tasks.filter((t) => t.state === "completed").length;

  const completedSkills = new Set(
    (progressRes.data ?? [])
      .filter((p) => p.state === "completed")
      .map((p) => p.skill_id),
  );

  const releaseIds = (tracksRes.data ?? [])
    .map((t) => t.current_release_id)
    .filter((id): id is string => Boolean(id));

  let nodesByRelease = new Map<string, Set<string>>();
  if (releaseIds.length > 0) {
    const nodesRes = await db
      .from("official_nodes")
      .select("release_id, skill_id, required")
      .in("release_id", releaseIds)
      .eq("required", true);
    if (nodesRes.error) throw nodesRes.error;
    nodesByRelease = new Map();
    for (const node of nodesRes.data ?? []) {
      const set = nodesByRelease.get(node.release_id) ?? new Set<string>();
      set.add(node.skill_id);
      nodesByRelease.set(node.release_id, set);
    }
  }

  const tracks: TrackProgressSummary[] = (tracksRes.data ?? []).map((tr) => {
    const reqSet = tr.current_release_id
      ? (nodesByRelease.get(tr.current_release_id) ?? new Set<string>())
      : new Set<string>();
    const requiredTotal = reqSet.size;
    let requiredCompleted = 0;
    for (const skillId of reqSet) {
      if (completedSkills.has(skillId)) requiredCompleted += 1;
    }
    const percent =
      requiredTotal > 0
        ? Math.round((requiredCompleted / requiredTotal) * 100)
        : 0;
    return {
      trackId: tr.id,
      slug: tr.slug,
      titleAr: tr.title,
      titleEn: tr.title_en || tr.title,
      requiredTotal,
      requiredCompleted,
      percent,
    };
  });

  return {
    timezone,
    today,
    dailyGoalSeconds: currentGoal,
    todaySeconds,
    streak: currentStreak,
    day: buildPeriod(1),
    week: buildPeriod(7),
    month: buildPeriod(30),
    heatmap,
    todayPlan: {
      scheduled: todayTasks.length,
      completed: todayCompleted,
      percent: dailyPlanCompletion(todayCompleted, todayTasks.length),
    },
    completedTasksLast30,
    tracks,
    generatedAt: new Date().toISOString(),
  };
}
