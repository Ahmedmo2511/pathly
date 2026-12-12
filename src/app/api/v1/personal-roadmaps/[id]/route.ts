import { body, endpoint, Failure, invalid, uuid } from "@/shared/api";
import { loadPersonalRoadmap } from "@/modules/learning/personal";
import { hasCycle } from "@/modules/learning/rules";
import { locale } from "@/modules/identity/session";

export const GET = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]">,
) =>
  endpoint(request, async ({ db, user }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) {
      throw new Failure(404, "not_found", "Personal roadmap unavailable.");
    }
    const lang = await locale();
    const map = await loadPersonalRoadmap(db, id, user.id, lang);
    if (!map) {
      throw new Failure(404, "not_found", "Personal roadmap unavailable.");
    }
    return map;
  });

export const PATCH = (
  request: Request,
  ctx: RouteContext<"/api/v1/personal-roadmaps/[id]">,
) =>
  endpoint(request, async ({ db, user }) => {
    const { id } = await ctx.params;
    if (!uuid(id)) {
      throw new Failure(404, "not_found", "Personal roadmap unavailable.");
    }

    const raw = await body(request);
    const { expectedRevision, title, nodes, edges } = raw;

    if (
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 ||
      (title !== undefined &&
        (typeof title !== "string" ||
          !title.trim() ||
          title.trim().length > 120)) ||
      !Array.isArray(nodes) ||
      !Array.isArray(edges)
    ) {
      throw invalid();
    }

    const refKeys = new Set<string>();
    const cleanNodes = nodes.map((n, idx) => {
      if (!n || typeof n !== "object") throw invalid();
      const rec = n as Record<string, unknown>;
      const nodeId = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : undefined;
      const tempKey =
        typeof rec.tempKey === "string" && rec.tempKey.trim()
          ? rec.tempKey.trim()
          : undefined;

      if (!nodeId && !tempKey) throw invalid();
      if (nodeId && !uuid(nodeId)) throw invalid();
      if (nodeId) refKeys.add(nodeId);
      if (tempKey) refKeys.add(tempKey);

      const isCustom = rec.is_custom === true;
      const titleOverride =
        typeof rec.title_override === "string" ? rec.title_override : null;
      const descOverride =
        typeof rec.description_override === "string"
          ? rec.description_override
          : null;

      if (isCustom && (!titleOverride || !titleOverride.trim())) {
        throw new Failure(
          422,
          "validation_failed",
          "Custom steps require a title.",
        );
      }

      return {
        ...(nodeId ? { id: nodeId } : {}),
        ...(tempKey ? { tempKey } : {}),
        is_custom: isCustom,
        title_override: titleOverride,
        description_override: descOverride,
        required: typeof rec.required === "boolean" ? rec.required : true,
        hidden: typeof rec.hidden === "boolean" ? rec.hidden : false,
        sort_order:
          typeof rec.sort_order === "number" && Number.isInteger(rec.sort_order)
            ? rec.sort_order
            : idx + 1,
        pos_x:
          typeof rec.pos_x === "number" && Number.isFinite(rec.pos_x)
            ? Math.round(rec.pos_x)
            : idx * 240,
        pos_y:
          typeof rec.pos_y === "number" && Number.isFinite(rec.pos_y)
            ? Math.round(rec.pos_y)
            : 100,
        module_id:
          typeof rec.module_id === "string" && rec.module_id.trim()
            ? rec.module_id.trim()
            : null,
      };
    });

    const edgeSet = new Set<string>();
    const cleanEdges = edges.map((e) => {
      if (!e || typeof e !== "object") throw invalid();
      const rec = e as Record<string, unknown>;
      const sourceRef =
        typeof rec.sourceRef === "string" ? rec.sourceRef.trim() : "";
      const targetRef =
        typeof rec.targetRef === "string" ? rec.targetRef.trim() : "";

      if (!sourceRef || !targetRef || !refKeys.has(sourceRef) || !refKeys.has(targetRef)) {
        throw new Failure(
          422,
          "validation_failed",
          "Prerequisite references a step outside this personal map.",
        );
      }
      if (sourceRef === targetRef) {
        throw new Failure(
          422,
          "validation_failed",
          "A step cannot depend on itself.",
        );
      }
      const key = `${sourceRef}->${targetRef}`;
      if (edgeSet.has(key)) {
        throw new Failure(
          422,
          "validation_failed",
          "Duplicate prerequisite link.",
        );
      }
      edgeSet.add(key);
      return { sourceRef, targetRef };
    });

    if (
      hasCycle(
        Array.from(refKeys),
        cleanEdges.map((e) => ({
          source_id: e.sourceRef,
          target_id: e.targetRef,
        })),
      )
    ) {
      throw new Failure(
        422,
        "validation_failed",
        "Cyclic prerequisite graph is not allowed.",
      );
    }

    const { error } = await db.rpc("save_personal_roadmap", {
      p_roadmap: id,
      p_expected_revision: expectedRevision,
      p_payload: {
        ...(typeof title === "string" ? { title: title.trim() } : {}),
        nodes: cleanNodes,
        edges: cleanEdges,
      },
    });
    if (error) throw error;

    const lang = await locale();
    return loadPersonalRoadmap(db, id, user.id, lang);
  });
