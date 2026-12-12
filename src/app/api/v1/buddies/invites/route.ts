import { body, endpoint, invalid } from "@/shared/api";
import { generateBuddyToken, hashBuddyToken } from "@/modules/buddies/server";

export const POST = (request: Request) =>
  endpoint(
    request,
    async ({ db }) => {
      let ttlHours = 72;
      try {
        const payload = await body(request);
        if (payload.ttlHours !== undefined) {
          if (
            typeof payload.ttlHours !== "number" ||
            !Number.isInteger(payload.ttlHours) ||
            payload.ttlHours < 1 ||
            payload.ttlHours > 168
          ) {
            throw invalid();
          }
          ttlHours = payload.ttlHours;
        }
      } catch (err) {
        if (err instanceof Error && "status" in err) {
          const st = (err as { status: number }).status;
          if (st === 422) throw err;
        }
      }

      const rawToken = generateBuddyToken();
      const tokenHash = hashBuddyToken(rawToken);

      const { data, error } = await db.rpc("create_buddy_invite", {
        p_token_hash: tokenHash,
        p_ttl_hours: ttlHours,
      });
      if (error) throw error;

      const created = data as {
        id: string;
        expiresAt: string;
        createdAt: string;
      };
      return {
        ...created,
        inviteToken: rawToken,
      };
    },
    201,
  );
