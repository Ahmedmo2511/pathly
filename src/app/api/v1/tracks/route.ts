import { publicEndpoint } from "@/shared/api";
import { tracks } from "@/modules/learning/catalog";

export const GET = (request: Request) =>
  publicEndpoint(request, ({ db }) => tracks(db));
