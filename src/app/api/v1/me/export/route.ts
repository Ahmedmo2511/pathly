import { endpoint } from "@/shared/api";

export const GET = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { data, error } = await db.rpc("export_my_data");
    if (error) throw error;
    return data;
  });
