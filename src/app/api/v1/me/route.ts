import { body, endpoint, invalid } from "@/shared/api";
export const GET = (request: Request) =>
  endpoint(request, async ({ db, user }) => {
    const result = await db
      .from("profiles")
      .select("id,display_name,bio,has_avatar,timezone,locale")
      .eq("id", user.id)
      .single();
    if (result.error) throw result.error;
    return result.data;
  });
export const PATCH = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { display_name, timezone, locale, bio } = await body(request);
    if (
      (display_name !== undefined &&
        (typeof display_name !== "string" ||
          !display_name.trim() ||
          display_name.trim().length > 80)) ||
      (timezone !== undefined &&
        (typeof timezone !== "string" || timezone.length > 100)) ||
      (locale !== undefined && locale !== "en" && locale !== "ar") ||
      (bio !== undefined && (typeof bio !== "string" || bio.length > 240)) ||
      [display_name, timezone, locale, bio].every((v) => v === undefined)
    )
      throw invalid();
    const result = await db.rpc("update_my_profile", {
      p_name: display_name,
      p_timezone: timezone,
      p_locale: locale,
      p_bio: bio,
    });
    if (result.error) throw result.error;
    return result.data;
  });
