import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const PUT = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]/nodes/[nodeId]/progress">,
) =>
  endpoint(request, async ({ db }) => {
    const { id, nodeId } = await ctx.params;
    if (!uuid(id) || !uuid(nodeId)) {
      throw new Failure(404, "not_found", "Personal step unavailable.");
    }

    const { state } = await body(request);
    if (
      state !== "not_started" &&
      state !== "in_progress" &&
      state !== "completed"
    ) {
      throw invalid();
    }

    const { data, error } = await db.rpc("set_personal_node_progress", {
      p_roadmap: id,
      p_node: nodeId,
      p_state: state,
    });
    if (error) throw error;
    return data;
  });
