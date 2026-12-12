import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/mute">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { targetUserId, minutes } = await body(request);
    if (
      !uuid(targetUserId) ||
      typeof minutes !== "number" ||
      !Number.isInteger(minutes) ||
      (minutes !== 0 && (minutes < 5 || minutes > 1440))
    ) {
      throw invalid();
    }

    const { data, error } = await db.rpc("mute_room_member", {
      p_room: roomId,
      p_target_user: targetUserId,
      p_minutes: minutes,
    });
    if (error) throw error;
    return data;
  });
