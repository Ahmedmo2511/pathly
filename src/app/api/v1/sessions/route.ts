import { body, endpoint, invalid, uuid } from "@/shared/api";

export const POST = (request: Request) =>
  endpoint(
    request,
    async ({ db }) => {
      const key = request.headers.get("idempotency-key");
      const { mode, targetSeconds, taskId, skillId, roomId } = await body(request);

      if (
        !uuid(key) ||
        (mode !== "free" && mode !== "countdown") ||
        (mode === "countdown" &&
          (typeof targetSeconds !== "number" ||
            !Number.isInteger(targetSeconds) ||
            targetSeconds < 300 ||
            targetSeconds > 14400)) ||
        (mode === "free" &&
          targetSeconds !== undefined &&
          targetSeconds !== null) ||
        (taskId !== undefined && taskId !== null && !uuid(taskId)) ||
        (skillId !== undefined && skillId !== null && !uuid(skillId)) ||
        (roomId !== undefined && roomId !== null && !uuid(roomId))
      )
        throw invalid();

      const result = await db.rpc("start_focus", {
        p_request: key,
        p_mode: mode,
        p_target: typeof targetSeconds === "number" ? targetSeconds : undefined,
        p_task: typeof taskId === "string" ? taskId : undefined,
        p_skill: typeof skillId === "string" ? skillId : undefined,
        p_room: typeof roomId === "string" ? roomId : undefined,
      });
      if (result.error) throw result.error;
      return result.data;
    },
    201,
  );
