import { body, endpoint, invalid, uuid } from "@/shared/api";
import { listPersonalRoadmaps } from "@/modules/learning/personal";
import { locale } from "@/modules/identity/session";

export const GET = (request: Request) =>
  endpoint(request, async ({ db, user }) => {
    const lang = await locale();
    return listPersonalRoadmaps(db, user.id, lang);
  });

export const POST = (request: Request) =>
  endpoint(
    request,
    async ({ db }) => {
      const key = request.headers.get("idempotency-key");
      const { releaseId, title } = await body(request);

      if (
        !uuid(key) ||
        !uuid(releaseId) ||
        (title !== undefined &&
          (typeof title !== "string" || title.trim().length > 120))
      ) {
        throw invalid();
      }

      const { data, error } = await db.rpc("fork_roadmap", {
        p_request: key,
        p_release: releaseId,
        p_title: typeof title === "string" && title.trim() ? title.trim() : undefined,
      });
      if (error) throw error;
      return data;
    },
    201,
  );
