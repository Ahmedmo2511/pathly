import { endpoint, Failure, uuid } from "@/shared/api";

export const DELETE = (
  request: Request,
  ctx: RouteContext<"/api/v1/buddies/invites/[inviteId]">,
) =>
  endpoint(request, async ({ db }) => {
    const { inviteId } = await ctx.params;
    if (!uuid(inviteId)) {
      throw new Failure(404, "not_found", "Invite unavailable.");
    }

    const { data, error } = await db.rpc("revoke_buddy_invite", {
      p_invite_id: inviteId,
    });
    if (error) throw error;
    return data;
  });
