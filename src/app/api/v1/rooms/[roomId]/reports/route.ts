import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/reports">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }
    const { data, error } = await db.rpc("list_room_reports", {
      p_room: roomId,
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  });

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/reports">,
) =>
  endpoint(
    request,
    async ({ db }) => {
      const { roomId } = await ctx.params;
      if (!uuid(roomId)) {
        throw new Failure(404, "not_found", "Room unavailable.");
      }

      const { reason, messageId, subjectUserId } = await body(request);
      if (
        typeof reason !== "string" ||
        reason.trim().length < 3 ||
        reason.trim().length > 500 ||
        (messageId !== undefined && messageId !== null && !uuid(messageId)) ||
        (subjectUserId !== undefined &&
          subjectUserId !== null &&
          !uuid(subjectUserId))
      ) {
        throw invalid();
      }

      const { data, error } = await db.rpc("report_room_item", {
        p_room: roomId,
        p_reason: reason.trim(),
        p_message_id: typeof messageId === "string" ? messageId : undefined,
        p_subject_user_id:
          typeof subjectUserId === "string" ? subjectUserId : undefined,
      });
      if (error) throw error;
      return data;
    },
    201,
  );

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/rooms/[roomId]/reports">,
) =>
  endpoint(request, async ({ db }) => {
    const { roomId } = await ctx.params;
    if (!uuid(roomId)) {
      throw new Failure(404, "not_found", "Room unavailable.");
    }

    const { reportId, state } = await body(request);
    if (!uuid(reportId) || (state !== "resolved" && state !== "dismissed")) {
      throw invalid();
    }

    const { data, error } = await db.rpc("resolve_room_report", {
      p_room: roomId,
      p_report: reportId,
      p_state: state,
    });
    if (error) throw error;
    return data;
  });
