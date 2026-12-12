import { endpoint } from "@/shared/api";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const result = await db.rpc("reschedule_overdue");
    if (result.error) throw result.error;
    return { moved: result.data };
  });
