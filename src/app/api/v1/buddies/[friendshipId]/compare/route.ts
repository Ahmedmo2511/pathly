import { endpoint, Failure, uuid } from "@/shared/api";
import { loadBuddyComparison } from "@/modules/buddies/server";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/buddies/[friendshipId]/compare">,
) =>
  endpoint(request, async ({ db }) => {
    const { friendshipId } = await ctx.params;
    if (!uuid(friendshipId)) {
      throw new Failure(404, "not_found", "Friendship unavailable.");
    }
    const track =
      new URL(request.url).searchParams.get("track") ?? "data-engineering";
    const comparison = await loadBuddyComparison(db, friendshipId, track);
    if (!comparison) {
      throw new Failure(404, "not_found", "Friendship unavailable.");
    }
    return comparison;
  });
