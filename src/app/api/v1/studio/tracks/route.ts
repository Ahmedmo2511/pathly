import { staffEndpoint } from "@/shared/api";
import { loadStudioOverview } from "@/modules/studio/editorial";

export const GET = (request: Request) =>
  staffEndpoint(request, ({ db }) => loadStudioOverview(db));
