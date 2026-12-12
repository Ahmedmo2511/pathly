import { body, endpoint, invalid, uuid } from "@/shared/api";
import { loadNotifications } from "@/modules/notifications/server";

export const GET = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const rawLimit = new URL(request.url).searchParams.get("limit");
    const limit = rawLimit ? Number(rawLimit) : 30;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw invalid();
    }
    return loadNotifications(db, limit);
  });

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    let ids: string[] | undefined;
    try {
      const payload = await body(request);
      if (payload.ids !== undefined) {
        if (
          !Array.isArray(payload.ids) ||
          payload.ids.some((id) => !uuid(id))
        ) {
          throw invalid();
        }
        ids = payload.ids as string[];
      }
    } catch (err) {
      if (err instanceof Error && "status" in err) {
        const st = (err as { status: number }).status;
        if (st === 422) throw err;
      }
    }

    const { data, error } = await db.rpc("mark_notifications_read", {
      p_ids: ids,
    });
    if (error) throw error;
    return { markedRead: Number(data ?? 0) };
  });
