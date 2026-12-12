import { endpoint, Failure, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/archive">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { data, error } = await db.rpc("archive_study_room", {
      p_room: roomId,
    });
    if (error) throw error;
    return data;
  });
