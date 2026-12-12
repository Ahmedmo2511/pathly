import { body, Failure, invalid, staffEndpoint, uuid } from "@/shared/api";
import { loadDraftBundle } from "@/modules/studio/editorial";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/releases/[id]/submit">,
) =>
  staffEndpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    const { expectedRevision } = await body(request);
    if (
      !uuid(id) ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    ) {
      throw invalid();
    }
    const { error } = await db.rpc("submit_draft_for_review", {
      p_release: id,
      p_expected_revision: expectedRevision,
    });
    if (error) throw error;

    const bundle = await loadDraftBundle(db, id);
    if (!bundle) throw new Failure(404, "not_found", "Release unavailable.");
    return bundle;
  });
