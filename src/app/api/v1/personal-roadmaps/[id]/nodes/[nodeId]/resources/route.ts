import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";
import { parseYouTubeUrl } from "@/modules/learning/rules";

export const POST = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]/nodes/[nodeId]/resources">,
) =>
  endpoint(
    request,
    async ({ db }) => {
      const { id, nodeId } = await ctx.params;
      if (!uuid(id) || !uuid(nodeId)) {
        throw new Failure(404, "not_found", "Personal step unavailable.");
      }

      const raw = await body(request);
      const {
        expectedRevision,
        title,
        youtubeUrl,
        channelName,
        language,
      } = raw;

      if (
        typeof expectedRevision !== "number" ||
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 1 ||
        typeof title !== "string" ||
        !title.trim() ||
        title.trim().length > 160 ||
        typeof youtubeUrl !== "string"
      ) {
        throw invalid();
      }

      const youtubeId = parseYouTubeUrl(youtubeUrl);
      if (!youtubeId) {
        throw new Failure(
          422,
          "validation_failed",
          "Enter a valid YouTube video URL or 11-character video ID.",
        );
      }

      const cleanUrl = youtubeUrl.trim().startsWith("http")
        ? youtubeUrl.trim()
        : `https://www.youtube.com/watch?v=${youtubeId}`;

      const { data, error } = await db.rpc("add_personal_node_resource", {
        p_roadmap: id,
        p_node: nodeId,
        p_expected_revision: expectedRevision,
        p_title: title.trim(),
        p_youtube_id: youtubeId,
        p_source_url: cleanUrl,
        p_channel_name:
          typeof channelName === "string" ? channelName.trim().slice(0, 120) : "",
        p_language: language === "ar" ? "ar" : "en",
      });
      if (error) throw error;
      return data;
    },
    201,
  );
