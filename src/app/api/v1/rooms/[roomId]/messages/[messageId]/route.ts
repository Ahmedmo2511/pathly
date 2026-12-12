import { endpoint, Failure, uuid } from "@/shared/api";

export const DELETE = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/messages/[messageId]">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId, messageId } = await ctx.params;
    if (!uuid(roomId) || !uuid(messageId)) {
      throw new Failure(404, "not_found", "Message unavailable.");
    }

    const { data, error } = await db.rpc("delete_room_message", {
      p_room: roomId,
      p_message_id: messageId,
    });
    if (error) throw error;
    return data;
  });
