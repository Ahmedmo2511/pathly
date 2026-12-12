import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import type { RoomAccent } from "./rules";

export type RoomMemberPreview = {
  userId: string;
  displayName: string;
};

export type RoomCard = {
  id: string;
  name: string;
  description: string;
  accentColor: RoomAccent;
  capacity: number;
  myRole: "owner" | "admin" | "member";
  memberCount: number;
  studyingCount: number;
  memberPreviews: RoomMemberPreview[];
};

export type RoomMemberView = {
  userId: string;
  displayName: string;
  hasAvatar?: boolean;
  role: "owner" | "admin" | "member";
  joinedAt: string;
  mutedUntil?: string | null;
  online: boolean;
  focusState: "studying" | "paused" | "not_studying";
  focusMode: "free" | "countdown" | null;
  focusDeadline: string | null;
  todaySeconds?: number;
};

export type RoomReportItem = {
  id: string;
  reporterName: string;
  subjectUserId: string | null;
  subjectName: string | null;
  messageId: string | null;
  messageBody: string | null;
  reason: string;
  state: "open" | "resolved" | "dismissed";
  createdAt: string;
  resolvedAt: string | null;
};

export type BannedMemberView = {
  userId: string;
  displayName: string;
  removedAt: string | null;
};

export type RoomMessage = {
  id: string;
  kind?: "user" | "system";
  senderId: string | null;
  senderName: string;
  weeklyResultId?: string | null;
  body: string;
  createdAt: string;
};

export type RoomLeaderboardEntry = {
  userId: string;
  displayName: string;
  role: "owner" | "admin" | "member";
  focusSeconds: number;
  rank: number | null;
};

export type RoomLeaderboard = {
  roomId: string;
  timezone: string;
  period: "day" | "week";
  date: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  enabled: boolean;
  myHidden: boolean;
  totalSeconds: number;
  generatedAt: string;
  entries: RoomLeaderboardEntry[];
};

export type WeeklyResultEntry = {
  memberKey: string;
  userId: string | null;
  displayName: string;
  rank: number;
  focusSeconds: number;
};

export type WeeklyResult = {
  id: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  finalizedAt: string;
  totalSeconds: number;
  activeCount: number;
  entries: WeeklyResultEntry[];
};

export type RoomSnapshot = {
  room: {
    id: string;
    name: string;
    description: string;
    rulesText: string;
    rulesVersion: number;
    timezone: string;
    accentColor: RoomAccent;
    capacity: number;
    leaderboardEnabled?: boolean;
    weekStart?: number;
    hasActiveInvite: boolean;
  };
  myRole: "owner" | "admin" | "member";
  myAcceptedRulesVersion?: number;
  needsRulesAcceptance?: boolean;
  myHideFromLeaderboard?: boolean;
  myMutedUntil?: string | null;
  members: RoomMemberView[];
  bannedMembers: BannedMemberView[];
  messages: RoomMessage[];
  hasOlderMessages: boolean;
  serverNow: string;
};

export type InvitePreview = {
  roomId: string;
  name: string;
  description: string;
  rulesText: string;
  rulesVersion: number;
  accentColor: RoomAccent;
  capacity: number;
  activeMemberCount: number;
  alreadyMember: boolean;
};

export function generateInviteToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

export async function loadMyRooms(
  db: SupabaseClient<Database>,
): Promise<RoomCard[]> {
  const { data, error } = await db.rpc("list_my_rooms");
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as RoomCard[]) : [];
}

export async function loadRoomSnapshot(
  db: SupabaseClient<Database>,
  roomId: string,
  options?: { limit?: number; beforeCreatedAt?: string; beforeId?: string },
): Promise<RoomSnapshot | null> {
  const { data, error } = await db.rpc("get_room_snapshot", {
    p_room: roomId,
    p_limit: options?.limit ?? 40,
    p_before_created_at: options?.beforeCreatedAt,
    p_before_id: options?.beforeId,
  });
  if (error) {
    if (error.code === "PT404") return null;
    throw error;
  }
  return (data as unknown as RoomSnapshot) ?? null;
}

export async function loadRoomLeaderboard(
  db: SupabaseClient<Database>,
  roomId: string,
  period: "day" | "week" = "day",
  date?: string,
): Promise<RoomLeaderboard | null> {
  const { data, error } = await db.rpc("room_leaderboard", {
    p_room: roomId,
    p_period: period,
    p_date: date,
  });
  if (error) {
    if (error.code === "PT404") return null;
    throw error;
  }
  return (data as unknown as RoomLeaderboard) ?? null;
}

export async function loadRoomWeeklyResults(
  db: SupabaseClient<Database>,
  roomId: string,
  limit = 12,
): Promise<WeeklyResult[] | null> {
  const { data, error } = await db.rpc("get_room_weekly_results", {
    p_room: roomId,
    p_limit: limit,
  });
  if (error) {
    if (error.code === "PT404") return null;
    throw error;
  }
  return Array.isArray(data) ? (data as unknown as WeeklyResult[]) : [];
}
