import { body, endpoint, invalid, isoDate, uuid } from "@/shared/api";
import { taskFields } from "@/modules/planner/plan";

export const POST = (request: Request) =>
  endpoint(
    request,
    async ({ db }) => {
      const { title, dueDate, priority, estimateSeconds, skillId } =
        await body(request);
      const key = request.headers.get("idempotency-key");
      if (
        !uuid(key) ||
        typeof title !== "string" ||
        !title.trim() ||
        title.trim().length > 160 ||
        (dueDate !== undefined && !isoDate(dueDate)) ||
        (priority !== undefined &&
          (typeof priority !== "number" ||
            !Number.isInteger(priority) ||
            priority < 0 ||
            priority > 3)) ||
        (estimateSeconds !== undefined &&
          (typeof estimateSeconds !== "number" ||
            !Number.isInteger(estimateSeconds) ||
            estimateSeconds < 60 ||
            estimateSeconds > 86400)) ||
        (skillId !== undefined && !uuid(skillId))
      )
        throw invalid();

      const result = await db.rpc("create_task", {
        p_request: key,
        p_title: title,
        p_due_date: dueDate,
        p_priority: priority,
        p_estimate: estimateSeconds,
        p_skill: skillId,
      });
      if (result.error) throw result.error;
      return result.data;
    },
    201,
  );

export const GET = (request: Request) =>
  endpoint(request, async ({ db, user }) => {
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get("limit") ?? 25),
      cursor = params.get("after");
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (cursor && !uuid(cursor))
    )
      throw invalid();
    let query = db
      .from("tasks")
      .select(taskFields)
      .eq("user_id", user.id)
      .is("archived_at", null)
      .order("id")
      .limit(limit);
    if (cursor) query = query.gt("id", cursor);
    const date = params.get("date"),
      state = params.get("state");
    if (date) {
      if (!isoDate(date)) throw invalid();
      query = query.eq("due_date", date);
    }
    if (state) {
      if (!["open", "completed"].includes(state)) throw invalid();
      query = query.eq("state", state);
    }
    const result = await query;
    if (result.error) throw result.error;
    return result.data;
  });
