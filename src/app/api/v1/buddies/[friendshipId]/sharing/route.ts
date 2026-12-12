import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/buddies/[friendshipId]/sharing">,
) =>
  endpoint(request, async ({ db }) => {
    const { friendshipId } = await ctx.params;
    if (!uuid(friendshipId)) {
      throw new Failure(404, "not_found", "Friendship unavailable.");
    }

    const { shareSkills, shareTime } = await body(request);
    if (typeof shareSkills !== "boolean" || typeof shareTime !== "boolean") {
      throw invalid();
    }

    const { data, error } = await db.rpc("update_buddy_sharing", {
      p_friendship_id: friendshipId,
      p_share_skills: shareSkills,
      p_share_time: shareTime,
    });
    if (error) throw error;
    return data;
  });
