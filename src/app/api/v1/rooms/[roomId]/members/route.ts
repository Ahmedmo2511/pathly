import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

const ALLOWED_ACTIONS = new Set([
  "leave",
  "remove",
  "ban",
  "unban",
  "promote_admin",
  "demote_member",
  "transfer_owner",
]);

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/members">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { action, targetUserId } = await body(request);
    if (
      typeof action !== "string" ||
      !ALLOWED_ACTIONS.has(action) ||
      (action !== "leave" && !uuid(targetUserId))
    ) {
      throw invalid();
    }

    const { data, error } = await db.rpc("manage_room_member", {
      p_room: roomId,
      p_action: action,
      p_target_user:
        typeof targetUserId === "string" ? targetUserId : undefined,
    });
    if (error) throw error;
    return data;
  });
