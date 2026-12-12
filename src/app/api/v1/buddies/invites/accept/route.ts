import { body, endpoint, invalid } from "@/shared/api";
import { extractBuddyInviteToken } from "@/modules/buddies/rules";
import { hashBuddyToken } from "@/modules/buddies/server";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { token } = await body(request);
    if (typeof token !== "string") throw invalid();
    const extracted = extractBuddyInviteToken(token);
    if (!extracted) throw invalid();

    const { data, error } = await db.rpc("redeem_buddy_invite", {
      p_token_hash: hashBuddyToken(extracted),
    });
    if (error) throw error;
    return data;
  });
