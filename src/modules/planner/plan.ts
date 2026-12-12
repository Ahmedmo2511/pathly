import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import type { Task } from "./rules";

export type { Priority, Task } from "./rules";
export const taskFields =
  "id,title,due_date,state,priority,estimate_seconds,sort_order,skill_id,revision";

export function dayInZone(zone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function loadPlan(
  db: SupabaseClient<Database>,
  userId: string,
  day: string,
) {
  const { data, error } = await db
    .from("tasks")
    .select(taskFields)
    .eq("user_id", userId)
    .is("archived_at", null)
    .or("due_date.eq." + day + ",and(due_date.lt." + day + ",state.eq.open)")
    .order("due_date")
    .order("sort_order")
    .order("id");
  if (error) throw error;
  return data as Task[];
}

export async function loadTasks(
  db: SupabaseClient<Database>,
  userId: string,
  day: string,
) {
  const { data, error } = await db
    .from("tasks")
    .select(taskFields)
    .eq("user_id", userId)
    .is("archived_at", null)
    .or("due_date.gte." + day + ",and(due_date.lt." + day + ",state.eq.open)")
    .order("due_date")
    .order("sort_order")
    .order("id")
    .limit(200);
  if (error) throw error;
  return data as Task[];
}
