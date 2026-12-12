import { body, endpoint, invalid, uuid } from "@/shared/api";
export const PUT = (
  request: Request,
  ctx: RouteContext<"/api/v1/progress/skills/[id]">,
) =>
  endpoint(request, async ({ db }) => {
    const { id } = await ctx.params,
      { state } = await body(request);
    if (
      !uuid(id) ||
      typeof state !== "string" || !["not_started", "in_progress", "completed"].includes(state)
    )
      throw invalid();
    const result = await db.rpc("set_skill_progress", {
      p_skill: id,
      p_state: state,
    });
    if (result.error) throw result.error;
    return result.data;
  });
