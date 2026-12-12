import { endpoint } from "@/shared/api";

export const GET = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const result = await db.rpc("get_active_focus");
    if (result.error) throw result.error;
    return result.data;
  });
