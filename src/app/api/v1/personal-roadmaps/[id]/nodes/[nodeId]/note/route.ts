import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const PUT = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]/nodes/[nodeId]/note">,
) =>
  endpoint(request, async ({ db }) => {
    const { id, nodeId } = await ctx.params;
    if (!uuid(id) || !uuid(nodeId)) {
      throw new Failure(404, "not_found", "Personal step unavailable.");
    }

    const { body: noteBody } = await body(request);
    if (typeof noteBody !== "string" || noteBody.length > 10000) {
      throw invalid();
    }

    const { data, error } = await db.rpc("save_personal_node_note", {
      p_roadmap: id,
      p_node: nodeId,
      p_body: noteBody,
    });
    if (error) throw error;
    return data;
  });
