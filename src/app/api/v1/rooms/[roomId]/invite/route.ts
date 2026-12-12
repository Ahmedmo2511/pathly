import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";
import { generateInviteToken, hashInviteToken } from "@/modules/rooms/server";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/invite">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { action } = await body(request);
    if (action !== "rotate" && action !== "revoke") {
      throw invalid();
    }

    if (action === "revoke") {
      const { data, error } = await db.rpc("rotate_room_invite", {
        p_room: roomId,
      });
      if (error) throw error;
      return data;
    }

    const rawInvite = generateInviteToken();
    const inviteHash = hashInviteToken(rawInvite);
    const { error } = await db.rpc("rotate_room_invite", {
      p_room: roomId,
      p_new_hash: inviteHash,
    });
    if (error) throw error;

    return {
      roomId,
      active: true,
      inviteToken: rawInvite,
    };
  });
