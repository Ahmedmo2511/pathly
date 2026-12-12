import { body, endpoint, invalid, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/sessions/[id]/actions">,
) =>
  endpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    const { action, expectedRevision } = await body(request);
    if (
      !uuid(id) ||
      (action !== "pause" && action !== "resume" && action !== "stop") ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    )
      throw invalid();

    const result = await db.rpc("focus_action", {
      p_id: id,
      p_action: action,
      p_revision: expectedRevision,
    });
    if (result.error) throw result.error;
    return result.data;
  });
