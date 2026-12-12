import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/resources/[resourceId]/report">,
) =>
  endpoint(
    request,
    async ({ db }) => {
      const { resourceId } = await ctx.params;
      if (!uuid(resourceId)) {
        throw new Failure(404, "not_found", "Resource unavailable.");
      }

      const { reason } = await body(request);
      if (
        typeof reason !== "string" ||
        reason.trim().length < 3 ||
        reason.trim().length > 500
      ) {
        throw invalid();
      }

      const { data, error } = await db.rpc("report_resource", {
        p_resource: resourceId,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      return data;
    },
    201,
  );
