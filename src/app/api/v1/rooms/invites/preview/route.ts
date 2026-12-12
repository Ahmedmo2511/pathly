import { body, endpoint, Failure } from "@/shared/api";
import { extractInviteToken } from "@/modules/rooms/rules";
import { hashInviteToken } from "@/modules/rooms/server";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { invite } = await body(request);
    if (typeof invite !== "string") {
      throw new Failure(422, "invalid_invite", "Enter a valid room invite link or code.");
    }
    const token = extractInviteToken(invite);
    if (!token) {
      throw new Failure(422, "invalid_invite", "Enter a valid room invite link or code.");
    }
    const tokenHash = hashInviteToken(token);
    const { data, error } = await db.rpc("preview_room_invite", {
      p_token_hash: tokenHash,
    });
    if (error) throw error;
    return data;
  });
