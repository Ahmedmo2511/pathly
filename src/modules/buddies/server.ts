import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";

export type BuddyItem = {
  friendshipId: string;
  buddyId: string;
  buddyName: string;
  acceptedAt: string | null;
  myShareSkills: boolean;
  myShareTime: boolean;
  buddyShareSkills: boolean;
  buddyShareTime: boolean;
};

export type BuddyInviteSummary = {
  id: string;
  expiresAt: string;
  createdAt: string;
};

export type BlockedUserSummary = {
  userId: string;
  displayName: string;
  createdAt: string;
};

export type BuddiesState = {
  buddies: BuddyItem[];
  activeInvites: BuddyInviteSummary[];
  blocked: BlockedUserSummary[];
};

export type BuddyComparisonSkill = {
  skillId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  required: boolean;
  myState: "not_started" | "in_progress" | "completed";
  buddyState: "not_started" | "in_progress" | "completed" | null;
};

export type BuddyComparison = {
  friendshipId: string;
  buddyId: string;
  buddyName: string;
  track: {
    id: string;
    slug: string;
    titleAr: string;
    titleEn: string;
    releaseId: string;
    version: number;
  };
  period: {
    timezone: string;
    weekStart: string;
    periodStart: string;
    periodEnd: string;
  };
  consent: {
    myShareSkills: boolean;
    myShareTime: boolean;
    buddyShareSkills: boolean;
    buddyShareTime: boolean;
  };
  summary: {
    requiredSkills: number;
    myCompletedRequired: number;
    buddyCompletedRequired: number | null;
    myWeekSeconds: number;
    buddyWeekSeconds: number | null;
  };
  skills: BuddyComparisonSkill[];
};

export function generateBuddyToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashBuddyToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

export async function loadBuddies(
  db: SupabaseClient<Database>,
): Promise<BuddiesState> {
  const { data, error } = await db.rpc("list_buddies");
  if (error) throw error;
  const parsed = (data as unknown as Partial<BuddiesState>) ?? {};
  return {
    buddies: Array.isArray(parsed.buddies) ? parsed.buddies : [],
    activeInvites: Array.isArray(parsed.activeInvites)
      ? parsed.activeInvites
      : [],
    blocked: Array.isArray(parsed.blocked) ? parsed.blocked : [],
  };
}

export async function loadBuddyComparison(
  db: SupabaseClient<Database>,
  friendshipId: string,
  trackSlug = "data-engineering",
): Promise<BuddyComparison | null> {
  const { data, error } = await db.rpc("compare_buddy", {
    p_friendship_id: friendshipId,
    p_track_slug: trackSlug,
  });
  if (error) {
    if (error.code === "PT404") return null;
    throw error;
  }
  return (data as unknown as BuddyComparison) ?? null;
}
