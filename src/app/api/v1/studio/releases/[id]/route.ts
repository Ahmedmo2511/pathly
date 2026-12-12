import { body, Failure, invalid, staffEndpoint, uuid } from "@/shared/api";
import { parseYouTubeUrl } from "@/modules/learning/rules";
import { loadDraftBundle } from "@/modules/studio/editorial";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/releases/[id]">,
) =>
  staffEndpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) throw new Failure(404, "not_found", "Release unavailable.");
    const bundle = await loadDraftBundle(db, id);
    if (!bundle) throw new Failure(404, "not_found", "Release unavailable.");
    return bundle;
  });

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/studio/releases/[id]">,
) =>
  staffEndpoint(request, async ({ db }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) throw new Failure(404, "not_found", "Release unavailable.");

    const raw = await body(request);
    const { expectedRevision, summary_en, summary_ar, modules, nodes, edges } =
      raw;

    if (
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 ||
      !Array.isArray(modules) ||
      !Array.isArray(nodes) ||
      !Array.isArray(edges)
    ) {
      throw invalid();
    }

    const cleanModules = modules.map((m, idx) => {
      if (!m || typeof m !== "object") throw invalid();
      const rec = m as Record<string, unknown>;
      const slug = typeof rec.slug === "string" ? rec.slug.trim() : "";
      if (!SLUG_RE.test(slug)) throw invalid();
      return {
        slug,
        title_en: typeof rec.title_en === "string" ? rec.title_en : "",
        title_ar: typeof rec.title_ar === "string" ? rec.title_ar : "",
        summary_en: typeof rec.summary_en === "string" ? rec.summary_en : "",
        summary_ar: typeof rec.summary_ar === "string" ? rec.summary_ar : "",
        sort_order:
          typeof rec.sort_order === "number" && Number.isInteger(rec.sort_order)
            ? rec.sort_order
            : idx + 1,
      };
    });

    const cleanNodes = nodes.map((n, idx) => {
      if (!n || typeof n !== "object") throw invalid();
      const rec = n as Record<string, unknown>;
      const slug = typeof rec.slug === "string" ? rec.slug.trim() : "";
      if (!SLUG_RE.test(slug)) throw invalid();

      const rawResources = Array.isArray(rec.resources) ? rec.resources : [];
      const cleanResources = rawResources.map((r, rIdx) => {
        if (!r || typeof r !== "object") throw invalid();
        const rRec = r as Record<string, unknown>;
        const rawUrl =
          typeof rRec.source_url === "string" && rRec.source_url.trim()
            ? rRec.source_url
            : typeof rRec.youtube_id === "string"
              ? rRec.youtube_id
              : "";
        const vid = parseYouTubeUrl(rawUrl);
        if (!vid) {
          throw new Failure(
            422,
            "invalid_youtube_url",
            `Invalid YouTube URL or video ID on skill "${slug}".`,
          );
        }
        return {
          youtube_id: vid,
          source_url: `https://www.youtube.com/watch?v=${vid}`,
          title: typeof rRec.title === "string" ? rRec.title : "",
          channel_name:
            typeof rRec.channel_name === "string" ? rRec.channel_name : "",
          language: rRec.language === "en" ? "en" : "ar",
          role: rRec.role === "alternate" ? "alternate" : "primary",
          sort_order:
            typeof rRec.sort_order === "number" &&
            Number.isInteger(rRec.sort_order)
              ? rRec.sort_order
              : rIdx,
        };
      });

      return {
        slug,
        module_slug:
          typeof rec.module_slug === "string" ? rec.module_slug.trim() : "",
        required: typeof rec.required === "boolean" ? rec.required : true,
        is_capstone:
          typeof rec.is_capstone === "boolean" ? rec.is_capstone : false,
        dataset_downloadable:
          typeof rec.dataset_downloadable === "boolean"
            ? rec.dataset_downloadable
            : false,
        pos_x: typeof rec.pos_x === "number" ? rec.pos_x : idx * 240,
        pos_y: typeof rec.pos_y === "number" ? rec.pos_y : 100,
        sort_order:
          typeof rec.sort_order === "number" && Number.isInteger(rec.sort_order)
            ? rec.sort_order
            : idx + 1,
        title_en: typeof rec.title_en === "string" ? rec.title_en : "",
        title_ar: typeof rec.title_ar === "string" ? rec.title_ar : "",
        description_en:
          typeof rec.description_en === "string" ? rec.description_en : "",
        description_ar:
          typeof rec.description_ar === "string" ? rec.description_ar : "",
        outcome_en: typeof rec.outcome_en === "string" ? rec.outcome_en : "",
        outcome_ar: typeof rec.outcome_ar === "string" ? rec.outcome_ar : "",
        exercise_en: typeof rec.exercise_en === "string" ? rec.exercise_en : "",
        exercise_ar: typeof rec.exercise_ar === "string" ? rec.exercise_ar : "",
        answer_check_en:
          typeof rec.answer_check_en === "string" ? rec.answer_check_en : "",
        answer_check_ar:
          typeof rec.answer_check_ar === "string" ? rec.answer_check_ar : "",
        resources: cleanResources,
      };
    });

    const cleanEdges = edges.map((e) => {
      if (!e || typeof e !== "object") throw invalid();
      const rec = e as Record<string, unknown>;
      const source_slug =
        typeof rec.source_slug === "string" ? rec.source_slug.trim() : "";
      const target_slug =
        typeof rec.target_slug === "string" ? rec.target_slug.trim() : "";
      if (!SLUG_RE.test(source_slug) || !SLUG_RE.test(target_slug))
        throw invalid();
      return { source_slug, target_slug };
    });

    const { error } = await db.rpc("save_draft_release", {
      p_release: id,
      p_expected_revision: expectedRevision,
      p_payload: {
        summary_en: typeof summary_en === "string" ? summary_en : "",
        summary_ar: typeof summary_ar === "string" ? summary_ar : "",
        modules: cleanModules,
        nodes: cleanNodes,
        edges: cleanEdges,
      },
    });
    if (error) throw error;

    const bundle = await loadDraftBundle(db, id);
    if (!bundle) throw new Failure(404, "not_found", "Release unavailable.");
    return bundle;
  });
