import { Failure, staffEndpoint, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/tracks/[id]/drafts">,
) =>
  staffEndpoint(
    request,
    async ({ db }) => {
      const { id } = await ctx.params;
      if (!uuid(id)) throw new Failure(404, "not_found", "Track unavailable.");
      const { data, error } = await db.rpc("create_draft_release", {
        p_track: id,
      });
      if (error) throw error;
      return data;
    },
    { status: 201 },
  );
