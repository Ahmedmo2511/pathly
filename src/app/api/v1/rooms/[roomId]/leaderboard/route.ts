import { endpoint, Failure, invalid, isoDate, uuid } from "@/shared/api";
import { loadRoomLeaderboard } from "@/modules/rooms/server";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/leaderboard">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const params = new URL(request.url).searchParams;
    const rawPeriod = params.get("period") ?? "day";
    const dateParam = params.get("date");

    if (rawPeriod !== "day" && rawPeriod !== "week") {
      throw invalid();
    }
    if (dateParam !== null && !isoDate(dateParam)) {
      throw invalid();
    }

    const board = await loadRoomLeaderboard(
      db,
      roomId,
      rawPeriod,
      dateParam ?? undefined,
    );
    if (!board) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }
    return board;
  });
