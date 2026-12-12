export const DEFAULT_GOAL_SECONDS = 1500;

export type GoalHistoryEntry = {
  effective_date: string;
  goal_seconds: number;
};

export type DayBucket = {
  local_date: string;
  focus_seconds: number;
};

function prevIsoDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * Resolves the effective daily focus goal for a given local calendar date.
 * Goal changes apply prospectively from their effective_date forward.
 */
export function goalForDate(
  date: string,
  history: readonly GoalHistoryEntry[],
  fallback = DEFAULT_GOAL_SECONDS,
): number {
  if (!history.length) return fallback;
  let chosen: GoalHistoryEntry | null = null;
  for (const entry of history) {
    if (entry.effective_date <= date) {
      if (!chosen || entry.effective_date > chosen.effective_date) {
        chosen = entry;
      }
    }
  }
  return chosen ? chosen.goal_seconds : fallback;
}

/**
 * Consecutive local calendar days meeting each day's effective goal.
 * Today not yet met does not break an existing streak until the day closes.
 */
export function streakWithGoalHistory(
  days: readonly DayBucket[],
  today: string,
  history: readonly GoalHistoryEntry[],
  fallback = DEFAULT_GOAL_SECONDS,
): number {
  const byDate = new Map<string, number>();
  for (const day of days) {
    byDate.set(day.local_date, day.focus_seconds);
  }

  let count = 0;
  const todayGoal = goalForDate(today, history, fallback);
  if ((byDate.get(today) ?? 0) >= todayGoal) {
    count += 1;
  }

  let cursor = prevIsoDay(today);
  while (cursor >= "1970-01-01") {
    const secs = byDate.get(cursor);
    if (secs === undefined) break;
    const dayGoal = goalForDate(cursor, history, fallback);
    if (secs < dayGoal) break;
    count += 1;
    cursor = prevIsoDay(cursor);
  }
  return count;
}

/**
 * Maps daily credited seconds into 5 discrete intensity levels (0..4)
 * relative to that day's effective goal.
 */
export function heatmapIntensity(
  focusSeconds: number,
  goalSeconds = DEFAULT_GOAL_SECONDS,
): 0 | 1 | 2 | 3 | 4 {
  if (focusSeconds <= 0) return 0;
  const goal = Math.max(300, goalSeconds);
  if (focusSeconds < goal * 0.5) return 1;
  if (focusSeconds < goal) return 2;
  if (focusSeconds < goal * 2) return 3;
  return 4;
}

/**
 * Daily plan completion percentage. Zero scheduled tasks returns null
 * ("no plan"), never 100%, per Section 15 analytics contract.
 */
export function dailyPlanCompletion(
  completed: number,
  scheduled: number,
): number | null {
  if (scheduled <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((completed / scheduled) * 100)));
}

/**
 * Sums raw focus seconds across two equivalent calendar windows
 * (current vs previous) without aggregating pre-rounded minutes.
 */
export function sumPeriodSeconds(
  days: readonly DayBucket[],
  fromInclusive: string,
  toInclusive: string,
): number {
  let total = 0;
  for (const day of days) {
    if (day.local_date >= fromInclusive && day.local_date <= toInclusive) {
      total += Math.max(0, Math.floor(day.focus_seconds));
    }
  }
  return total;
}
