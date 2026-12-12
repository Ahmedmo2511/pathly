import { body, endpoint, invalid, isoDate, uuid } from "@/shared/api";

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/tasks/[id]">,
) =>
  endpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    const {
      expectedRevision,
      title,
      dueDate,
      priority,
      estimateSeconds,
      state,
      move,
    } = await body(request);

    if (
      !uuid(id) ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    )
      throw invalid();

    if (move !== undefined) {
      if (
        (move !== "up" && move !== "down") ||
        [title, dueDate, priority, estimateSeconds, state].some(
          (v) => v !== undefined,
        )
      )
        throw invalid();

      const result = await db.rpc("move_task", {
        p_id: id,
        p_revision: expectedRevision,
        p_direction: move,
      });
      if (result.error) throw result.error;
      return result.data;
    }

    if (
      [title, dueDate, priority, estimateSeconds, state].every(
        (v) => v === undefined,
      ) ||
      (title !== undefined &&
        (typeof title !== "string" ||
          !title.trim() ||
          title.trim().length > 160)) ||
      (dueDate !== undefined && !isoDate(dueDate)) ||
      (priority !== undefined &&
        (typeof priority !== "number" ||
          !Number.isInteger(priority) ||
          priority < 0 ||
          priority > 3)) ||
      (estimateSeconds !== undefined &&
        estimateSeconds !== null &&
        (typeof estimateSeconds !== "number" ||
          !Number.isInteger(estimateSeconds) ||
          estimateSeconds < 60 ||
          estimateSeconds > 86400)) ||
      (state !== undefined && state !== "open" && state !== "completed")
    )
      throw invalid();

    const result = await db.rpc("update_task", {
      p_id: id,
      p_revision: expectedRevision,
      p_title: title as string | undefined,
      p_due_date: dueDate as string | undefined,
      p_priority: priority as number | undefined,
      p_estimate: typeof estimateSeconds === "number" ? estimateSeconds : undefined,
      p_clear_estimate: estimateSeconds === null,
      p_state: state as string | undefined,
    });
    if (result.error) throw result.error;
    return result.data;
  });

export const DELETE = (
  request: Request,
  ctx: RouteContext<"/api/v1/tasks/[id]">,
) =>
  endpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    const { expectedRevision } = await body(request);
    if (
      !uuid(id) ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    )
      throw invalid();

    const result = await db.rpc("archive_task", {
      p_id: id,
      p_revision: expectedRevision,
    });
    if (result.error) throw result.error;
    return result.data;
  });
