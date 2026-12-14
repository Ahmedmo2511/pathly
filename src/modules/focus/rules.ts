export const STREAK_GOAL_SECONDS = 1500;
export const HEARTBEAT_MS = 30000;
export const FREE_CAP_SECONDS = 14400;
export const PRESETS = [25, 50, 60, 90] as const;

export type FocusState = "active" | "paused" | "completed" | "interrupted";
export type FocusMode = "free" | "countdown";

export type FocusView = {
  id: string;
  state: FocusState;
  mode: FocusMode;
  targetSeconds: number | null;
  taskId: string | null;
  taskTitle: string | null;
  skillId: string | null;
  skillTitle: string | null;
  roomId?: string | null;
  roomName?: string | null;
  revision: number;
  startedAt: string;
  endedAt: string | null;
  leaseUntil: string;
  serverNow: string;
  deadline: string | null;
  focusedSeconds: number;
};

export type GuestTimer = {
  isBreak?: boolean;
  mode: FocusMode;
  state: "active" | "paused";
  targetSeconds: number | null;
  label: string | null;
  elapsedBeforeMs: number;
  startedAtMs: number | null;
  deadlineMs: number | null;
};

export function elapsedSeconds(
  view: FocusView,
  receivedAtMs: number,
  nowMs: number,
): number {
  const limit = view.targetSeconds ?? FREE_CAP_SECONDS;
  if (view.state !== "active") {
    return Math.min(limit, Math.max(0, Math.floor(view.focusedSeconds)));
  }
  const delta = Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
  return Math.min(limit, Math.max(0, Math.floor(view.focusedSeconds) + delta));
}

export function remainingSeconds(
  view: FocusView,
  receivedAtMs: number,
  nowMs: number,
): number {
  if (view.targetSeconds === null) return 0;
  return Math.max(
    0,
    view.targetSeconds - elapsedSeconds(view, receivedAtMs, nowMs),
  );
}

export function startGuestTimer(
  mode: FocusMode,
  targetSeconds: number | null,
  label: string | null,
  nowMs: number,
): GuestTimer {
  const limitSeconds =
    mode === "countdown"
      ? Math.max(60, targetSeconds ?? 1500)
      : FREE_CAP_SECONDS;
  const trimmedLabel = label?.trim() || null;
  return {
    mode,
    state: "active",
    targetSeconds: mode === "countdown" ? limitSeconds : null,
    label: trimmedLabel,
    elapsedBeforeMs: 0,
    startedAtMs: nowMs,
    deadlineMs: nowMs + limitSeconds * 1000,
  };
}

function guestElapsedMs(timer: GuestTimer, nowMs: number): number {
  const limitMs = (timer.targetSeconds ?? FREE_CAP_SECONDS) * 1000;
  if (timer.state === "paused" || timer.startedAtMs === null) {
    return Math.min(limitMs, Math.max(0, timer.elapsedBeforeMs));
  }
  const running = Math.max(0, nowMs - timer.startedAtMs);
  return Math.min(limitMs, Math.max(0, timer.elapsedBeforeMs + running));
}

export function guestElapsedSeconds(timer: GuestTimer, nowMs: number): number {
  return Math.floor(guestElapsedMs(timer, nowMs) / 1000);
}

export function guestRemainingSeconds(
  timer: GuestTimer,
  nowMs: number,
): number {
  if (timer.targetSeconds === null) return 0;
  return Math.max(0, timer.targetSeconds - guestElapsedSeconds(timer, nowMs));
}

export function isGuestTimerFinished(
  timer: GuestTimer,
  nowMs: number,
): boolean {
  if (timer.state !== "active") return false;
  if (timer.deadlineMs !== null) return nowMs >= timer.deadlineMs;
  const limitMs = (timer.targetSeconds ?? FREE_CAP_SECONDS) * 1000;
  return guestElapsedMs(timer, nowMs) >= limitMs;
}

export function pauseGuestTimer(timer: GuestTimer, nowMs: number): GuestTimer {
  if (timer.state === "paused") return timer;
  return {
    ...timer,
    state: "paused",
    elapsedBeforeMs: guestElapsedMs(timer, nowMs),
    startedAtMs: null,
    deadlineMs: null,
  };
}

export function resumeGuestTimer(
  timer: GuestTimer,
  nowMs: number,
): GuestTimer | null {
  if (timer.state === "active") return timer;
  const limitMs = (timer.targetSeconds ?? FREE_CAP_SECONDS) * 1000;
  const remainingMs = Math.max(0, limitMs - timer.elapsedBeforeMs);
  if (remainingMs <= 0) return null;
  return {
    ...timer,
    state: "active",
    startedAtMs: nowMs,
    deadlineMs: nowMs + remainingMs,
  };
}

export function parseGuestTimer(raw: string | null): GuestTimer | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GuestTimer>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      (parsed.mode !== "free" && parsed.mode !== "countdown") ||
      (parsed.state !== "active" && parsed.state !== "paused") ||
      typeof parsed.elapsedBeforeMs !== "number" ||
      !Number.isFinite(parsed.elapsedBeforeMs) ||
      parsed.elapsedBeforeMs < 0
    ) {
      return null;
    }
    if (
      parsed.mode === "countdown" &&
      (typeof parsed.targetSeconds !== "number" ||
        !Number.isFinite(parsed.targetSeconds) ||
        parsed.targetSeconds < 60)
    ) {
      return null;
    }
    if (parsed.mode === "free" && parsed.targetSeconds !== null) {
      return null;
    }
    if (
      parsed.state === "active" &&
      (typeof parsed.startedAtMs !== "number" ||
        !Number.isFinite(parsed.startedAtMs) ||
        typeof parsed.deadlineMs !== "number" ||
        !Number.isFinite(parsed.deadlineMs))
    ) {
      return null;
    }
    return {
      ...(parsed.isBreak ? { isBreak: true } : {}),
      mode: parsed.mode,
      state: parsed.state,
      targetSeconds: parsed.targetSeconds ?? null,
      label: typeof parsed.label === "string" ? parsed.label : null,
      elapsedBeforeMs: parsed.elapsedBeforeMs,
      startedAtMs:
        typeof parsed.startedAtMs === "number" ? parsed.startedAtMs : null,
      deadlineMs:
        typeof parsed.deadlineMs === "number" ? parsed.deadlineMs : null,
    };
  } catch {
    return null;
  }
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
}

function prevIsoDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export function streak(
  days: { local_date: string; focus_seconds: number }[],
  today: string,
  goal = STREAK_GOAL_SECONDS,
): number {
  const byDate = new Map<string, number>();
  for (const day of days) {
    byDate.set(day.local_date, day.focus_seconds);
  }

  let count = 0;
  if ((byDate.get(today) ?? 0) >= goal) {
    count += 1;
  }

  let cursor = prevIsoDay(today);
  while ((byDate.get(cursor) ?? 0) >= goal) {
    count += 1;
    cursor = prevIsoDay(cursor);
  }
  return count;
}
