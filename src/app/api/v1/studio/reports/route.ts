import { body, invalid, staffEndpoint, uuid } from "@/shared/api";

export const GET = (request: Request) =>
  staffEndpoint(request, async ({ db }) => {
    const state = new URL(request.url).searchParams.get("state") ?? "open";
    if (!["open", "resolved", "dismissed", "all"].includes(state)) {
      throw invalid();
    }
    const { data, error } = await db.rpc("list_resource_reports", {
      p_state: state,
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  });

export const POST = (request: Request) =>
  staffEndpoint(request, async ({ db }) => {
    const { reportId, state } = await body(request);
    if (!uuid(reportId) || (state !== "resolved" && state !== "dismissed")) {
      throw invalid();
    }
    const { data, error } = await db.rpc("resolve_resource_report", {
      p_report: reportId,
      p_state: state,
    });
    if (error) throw error;
    return data;
  });
