import { Failure, staffEndpoint, uuid } from "@/shared/api";
import { loadRoadmap, tracks } from "@/modules/learning/catalog";
import type { Locale } from "@/shared/locale";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/releases/[id]/preview">,
) =>
  staffEndpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) throw new Failure(404, "not_found", "Release unavailable.");

    const url = new URL(request.url);
    const langParam = url.searchParams.get("lang");
    const lang: Locale = langParam === "ar" ? "ar" : "en";

    const { data: rel, error } = await db
      .from("roadmap_releases")
      .select("id,track_id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!rel) throw new Failure(404, "not_found", "Release unavailable.");

    const track = (await tracks(db, lang)).find((t) => t.id === rel.track_id);
    if (!track) throw new Failure(404, "not_found", "Track unavailable.");

    return loadRoadmap(db, track, null, { releaseId: id, lang });
  });
