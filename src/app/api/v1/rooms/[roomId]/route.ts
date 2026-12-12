import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";
import { ROOM_ACCENTS, type RoomAccent } from "@/modules/rooms/rules";
import { loadRoomSnapshot } from "@/modules/rooms/server";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }
    const params = new URL(request.url).searchParams;
    const rawLimit = params.get("limit");
    const limit = rawLimit ? Number(rawLimit) : 40;
    const beforeCreatedAt = params.get("beforeCreatedAt") ?? undefined;
    const beforeId = params.get("beforeId") ?? undefined;

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (beforeId && !uuid(beforeId)) ||
      (beforeCreatedAt && Number.isNaN(Date.parse(beforeCreatedAt)))
    ) {
      throw invalid();
    }

    const snapshot = await loadRoomSnapshot(db, roomId, {
      limit,
      beforeCreatedAt,
      beforeId,
    });
    if (!snapshot) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }
    return snapshot;
  });

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const {
      name,
      description,
      rulesText,
      timezone,
      accentColor,
      leaderboardEnabled,
    } = await body(request);

    if (
      (name !== undefined &&
        (typeof name !== "string" || !name.trim() || name.trim().length > 80)) ||
      (description !== undefined &&
        (typeof description !== "string" || description.length > 400)) ||
      (rulesText !== undefined &&
        (typeof rulesText !== "string" || rulesText.length > 1200)) ||
      (timezone !== undefined && typeof timezone !== "string") ||
      (accentColor !== undefined &&
        !ROOM_ACCENTS.includes(accentColor as RoomAccent)) ||
      (leaderboardEnabled !== undefined &&
        typeof leaderboardEnabled !== "boolean")
    ) {
      throw invalid();
    }

    const { error } = await db.rpc("update_room_settings", {
      p_room: roomId,
      p_name: typeof name === "string" ? name.trim() : undefined,
      p_description:
        typeof description === "string" ? description.trim() : undefined,
      p_rules: typeof rulesText === "string" ? rulesText.trim() : undefined,
      p_timezone:
        typeof timezone === "string" && timezone.trim()
          ? timezone.trim()
          : undefined,
      p_accent: typeof accentColor === "string" ? accentColor : undefined,
      p_leaderboard_enabled:
        typeof leaderboardEnabled === "boolean"
          ? leaderboardEnabled
          : undefined,
    });
    if (error) throw error;

    return loadRoomSnapshot(db, roomId);
  });
