import { locale, optionalWorkspace } from "@/modules/identity/session";
import { loadRoadmap, tracks } from "@/modules/learning/catalog";
import { words } from "@/shared/locale";
import { RoadmapView } from "@/modules/learning/roadmap-view";

export default async function RoadmapPage({
  searchParams,
}: PageProps<"/roadmap">) {
  const [{ db, profile }, lang, query] = await Promise.all([
    optionalWorkspace(),
    locale(),
    searchParams,
  ]);

  const slug =
    typeof query.track === "string" && query.track.trim()
      ? query.track.trim()
      : "data-engineering";

  const track = db
    ? (await tracks(db)).find((t) => t.slug === slug)
    : undefined;

  if (!db || !track)
    return (
      <section>
        <h1>{words(lang, "المسارات", "Roadmaps")}</h1>
        <p>
          {words(
            lang,
            "لم يُنشر مسار بعد.",
            "There are no published roadmaps yet.",
          )}
        </p>
      </section>
    );

  const [map, existingPersonal] = await Promise.all([
    loadRoadmap(db, track, profile?.id ?? null),
    profile
      ? db
          .from("personal_roadmaps")
          .select("id")
          .eq("owner_id", profile.id)
          .eq("track_id", track.id)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const skill = query.skill;

  return (
    <RoadmapView
      map={map}
      lang={lang}
      authenticated={Boolean(profile)}
      existingPersonalRoadmapId={existingPersonal.data?.id ?? null}
      initial={typeof skill === "string" ? skill : undefined}
    />
  );
}
