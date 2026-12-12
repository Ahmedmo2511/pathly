import { body, endpoint, Failure, invalid } from "@/shared/api";
import { extractInviteToken } from "@/modules/rooms/rules";
import { hashInviteToken } from "@/modules/rooms/server";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { invite, acceptedRulesVersion } = await body(request);
    if (
      typeof invite !== "string" ||
      typeof acceptedRulesVersion !== "number" ||
      !Number.isSafeInteger(acceptedRulesVersion) ||
      acceptedRulesVersion < 1
    ) {
      throw invalid();
    }
    const token = extractInviteToken(invite);
    if (!token) {
      throw new Failure(422, "invalid_invite", "Enter a valid room invite link or code.");
    }
    const tokenHash = hashInviteToken(token);
    const { data, error } = await db.rpc("join_room_by_invite", {
      p_token_hash: tokenHash,
      p_accepted_rules_version: acceptedRulesVersion,
    });
    if (error) throw error;
    return data;
  });
