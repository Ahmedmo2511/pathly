import { body, endpoint, invalid, uuid } from "@/shared/api";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { targetUserId, block } = await body(request);
    if (!uuid(targetUserId)) throw invalid();
    if (block !== undefined && typeof block !== "boolean") throw invalid();

    const { data, error } = await db.rpc("remove_or_block_buddy", {
      p_target_user_id: targetUserId,
      p_block: block ?? false,
    });
    if (error) throw error;
    return data;
  });

export const DELETE = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { targetUserId } = await body(request);
    if (!uuid(targetUserId)) throw invalid();

    const { data, error } = await db.rpc("unblock_user", {
      p_target_user_id: targetUserId,
    });
    if (error) throw error;
    return data;
  });
