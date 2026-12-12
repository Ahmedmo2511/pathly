import { endpoint } from "@/shared/api";
import { loadBuddies } from "@/modules/buddies/server";

export const GET = (request: Request) =>
  endpoint(request, async ({ db }) => loadBuddies(db));
