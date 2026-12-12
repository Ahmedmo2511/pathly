import { body, endpoint, invalid } from "@/shared/api";

export const PATCH = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { dailyGoalSeconds } = await body(request);
    if (
      typeof dailyGoalSeconds !== "number" ||
      !Number.isInteger(dailyGoalSeconds) ||
      dailyGoalSeconds < 300 ||
      dailyGoalSeconds > 28800
    ) {
      throw invalid();
    }

    const { data, error } = await db.rpc("update_daily_goal", {
      p_goal_seconds: dailyGoalSeconds,
    });
    if (error) throw error;
    return data;
  });
