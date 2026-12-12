import { Failure, staffEndpoint, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/releases/[id]/validate">,
) =>
  staffEndpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) throw new Failure(404, "not_found", "Release unavailable.");
    const { data, error } = await db.rpc("validate_release", { p_release: id });
    if (error) throw error;
    return data;
  });
