import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/messages">,
) =>
  endpoint(
    request,
    async ({ db }) => {
      const { roomId } = await ctx.params;
      if (!uuid(roomId)) {
        throw new Failure(404, "not_found", "Room unavailable.");
      }

      const { body: messageBody } = await body(request);
      if (
        typeof messageBody !== "string" ||
        !messageBody.trim() ||
        messageBody.trim().length > 1000
      ) {
        throw invalid();
      }

      const { data, error } = await db.rpc("post_room_message", {
        p_room: roomId,
        p_body: messageBody.trim(),
      });
      if (error) throw error;
      return data;
    },
    201,
  );
