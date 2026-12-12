export const ROOM_POLL_MS = 2500;
export const ROOM_MAX_CAPACITY = 50;

export const ROOM_ACCENTS = [
  "forest",
  "amber",
  "slate",
  "plum",
  "teal",
  "clay",
] as const;

export type RoomAccent = (typeof ROOM_ACCENTS)[number];

/**
 * Extracts a raw invite token from either a pasted token or a full `/rooms?invite=...` link.
 */
export function extractInviteToken(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.includes("://") || trimmed.startsWith("/")) {
    try {
      const url = new URL(trimmed, "http://127.0.0.1");
      const token = url.searchParams.get("invite")?.trim() ?? "";
      return token && /^[A-Za-z0-9_-]{16,128}$/.test(token) ? token : null;
    } catch {
      return null;
    }
  }

  return /^[A-Za-z0-9_-]{16,128}$/.test(trimmed) ? trimmed : null;
}

export function formatInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  return (
    (Array.from(parts[0])[0] ?? "") + (Array.from(parts[parts.length - 1])[0] ?? "")
  ).toUpperCase();
}

export type RankableMember = {
  userId: string;
  displayName: string;
  focusSeconds: number;
};

export type RankedMember<T extends RankableMember = RankableMember> = T & {
  rank: number | null;
};

/**
 * Competition ranking (1, 1, 3): positive focusSeconds ranked descending with
 * deterministic tie-breaking by userId ascending. Zero-time members are unranked.
 */
export function rankStandings<T extends RankableMember>(
  members: readonly T[],
): RankedMember<T>[] {
  const sorted = [...members].sort((a, b) => {
    const aPos = a.focusSeconds > 0 ? 1 : 0;
    const bPos = b.focusSeconds > 0 ? 1 : 0;
    if (aPos !== bPos) return bPos - aPos;
    if (a.focusSeconds !== b.focusSeconds) return b.focusSeconds - a.focusSeconds;
    return a.userId.localeCompare(b.userId);
  });

  let prevSeconds: number | null = null;
  let currentRank = 0;

  return sorted.map((item, idx) => {
    if (item.focusSeconds <= 0) {
      return { ...item, rank: null };
    }
    if (prevSeconds === null || item.focusSeconds < prevSeconds) {
      currentRank = idx + 1;
      prevSeconds = item.focusSeconds;
    }
    return { ...item, rank: currentRank };
  });
}

/**
 * Returns the week-start ISO date (YYYY-MM-DD) for a given calendar ISO date
 * and weekStart day (0 = Sunday, 1 = Monday, ..., 6 = Saturday).
 */
export function weekStartIso(isoDate: string, weekStart = 1): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const offset = (dow - weekStart + 7) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
}

export function formatFocusMinutes(seconds: number, lang: "ar" | "en" = "en"): string {
  const totalMins = Math.floor(Math.max(0, seconds) / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (lang === "ar") {
    if (hrs > 0 && mins > 0) return `${hrs} س ${mins} د`;
    if (hrs > 0) return `${hrs} س`;
    return `${mins} د`;
  }
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}
