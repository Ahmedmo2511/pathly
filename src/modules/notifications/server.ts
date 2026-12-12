import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";

export type NotificationItem = {
  id: string;
  type: "buddy_accepted" | "weekly_recap" | "room_moderation";
  payload: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
};

export type NotificationsState = {
  unreadCount: number;
  items: NotificationItem[];
};

export async function loadNotifications(
  db: SupabaseClient<Database>,
  limit = 30,
): Promise<NotificationsState> {
  const { data, error } = await db.rpc("my_notifications", { p_limit: limit });
  if (error) throw error;
  const parsed = (data as unknown as Partial<NotificationsState>) ?? {};
  return {
    unreadCount: Number(parsed.unreadCount ?? 0),
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}
