import { Failure, publicEndpoint, uuid } from "@/shared/api";
import { loadRoadmap, tracks } from "@/modules/learning/catalog";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/tracks/[id]/map">,
) =>
  publicEndpoint(request, async ({ db, user }) => {
    const { id } = await ctx.params;
    const track = uuid(id) && (await tracks(db)).find((t) => t.id === id);
    if (!track) throw new Failure(404, "not_found", "Track unavailable.");
    return loadRoadmap(db, track, user?.id ?? null);
  });
