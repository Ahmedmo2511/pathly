import { endpoint, Failure, invalid, uuid } from "@/shared/api";
import { loadRoomWeeklyResults } from "@/modules/rooms/server";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/results">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const rawLimit = new URL(request.url).searchParams.get("limit");
    const limit = rawLimit ? Number(rawLimit) : 12;
    if (!Number.isInteger(limit) || limit < 1 || limit > 52) {
      throw invalid();
    }

    const results = await loadRoomWeeklyResults(db, roomId, limit);
    if (!results) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }
    return results;
  });
