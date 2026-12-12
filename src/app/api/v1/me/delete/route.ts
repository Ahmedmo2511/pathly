import { body, endpoint, invalid } from "@/shared/api";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { confirmPhrase } = await body(request);
    if (typeof confirmPhrase !== "string" || confirmPhrase.trim() !== "DELETE") {
      throw invalid();
    }

    const { data, error } = await db.rpc("delete_my_account", {
      p_confirm_phrase: confirmPhrase.trim(),
    });
    if (error) throw error;

    await db.auth.signOut();
    return data;
  });
