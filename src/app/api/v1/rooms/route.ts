import { body, endpoint, invalid } from "@/shared/api";
import { ROOM_ACCENTS, type RoomAccent } from "@/modules/rooms/rules";
import {
  generateInviteToken,
  hashInviteToken,
  loadMyRooms,
} from "@/modules/rooms/server";

export const GET = (request: Request) =>
  endpoint(request, async ({ db }) => loadMyRooms(db));

export const POST = (request: Request) =>
  endpoint(
    request,
    async ({ db, user }) => {
      const { name, description, rulesText, timezone, accentColor } =
        await body(request);

      if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 80 ||
        (description !== undefined &&
          (typeof description !== "string" || description.length > 400)) ||
        (rulesText !== undefined &&
          (typeof rulesText !== "string" || rulesText.length > 1200)) ||
        (timezone !== undefined && typeof timezone !== "string") ||
        (accentColor !== undefined &&
          !ROOM_ACCENTS.includes(accentColor as RoomAccent))
      ) {
        throw invalid();
      }

      let resolvedTimezone =
        typeof timezone === "string" && timezone.trim() ? timezone.trim() : "";
      if (!resolvedTimezone) {
        const { data: prof } = await db
          .from("profiles")
          .select("timezone")
          .eq("id", user.id)
          .maybeSingle();
        resolvedTimezone = prof?.timezone || "UTC";
      }

      const rawInvite = generateInviteToken();
      const inviteHash = hashInviteToken(rawInvite);

      const { data, error } = await db.rpc("create_study_room", {
        p_name: name.trim(),
        p_description:
          typeof description === "string" ? description.trim() : "",
        p_rules: typeof rulesText === "string" ? rulesText.trim() : "",
        p_timezone: resolvedTimezone,
        p_accent:
          typeof accentColor === "string"
            ? (accentColor as RoomAccent)
            : "forest",
        p_initial_invite_hash: inviteHash,
      });
      if (error) throw error;

      const created = data as { roomId: string; room: Record<string, unknown> };
      return {
        roomId: created.roomId,
        room: created.room,
        inviteToken: rawInvite,
      };
    },
    201,
  );
