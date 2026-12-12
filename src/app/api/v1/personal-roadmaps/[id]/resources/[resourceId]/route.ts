import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const DELETE = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]/resources/[resourceId]">,
) =>
  endpoint(request, async ({ db }) => {
    const { id, resourceId } = await ctx.params;
    if (!uuid(id) || !uuid(resourceId)) {
      throw new Failure(404, "not_found", "Resource unavailable.");
    }

    const { expectedRevision } = await body(request);
    if (
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    ) {
      throw invalid();
    }

    const { data, error } = await db.rpc("remove_personal_node_resource", {
      p_roadmap: id,
      p_resource: resourceId,
      p_expected_revision: expectedRevision,
    });
    if (error) throw error;
    return data;
  });
