import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/preferences">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { hideFromLeaderboard } = await body(request);
    if (typeof hideFromLeaderboard !== "boolean") {
      throw invalid();
    }

    const { data, error } = await db.rpc("set_room_member_preferences", {
      p_room: roomId,
      p_hide_from_leaderboard: hideFromLeaderboard,
    });
    if (error) throw error;
    return data;
  });
