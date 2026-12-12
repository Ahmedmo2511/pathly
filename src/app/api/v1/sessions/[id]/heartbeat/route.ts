import { endpoint, invalid, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/sessions/[id]/heartbeat">,
) =>
  endpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) throw invalid();
    const result = await db.rpc("focus_heartbeat", { p_id: id });
    if (result.error) throw result.error;
    return result.data;
  });
