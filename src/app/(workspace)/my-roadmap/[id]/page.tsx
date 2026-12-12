import Link from "next/link";
import { notFound } from "next/navigation";
import { locale, workspace } from "@/modules/identity/session";
import { loadPersonalRoadmap } from "@/modules/learning/personal";
import { PersonalRoadmapView } from "@/modules/learning/personal-roadmap-view";
import { uuid } from "@/shared/api";
import { words } from "@/shared/locale";

export default async function MyRoadmapDetailPage({
  params,
}: PageProps<"/my-roadmap/[id]">) {
  const { id } = await params;
  if (!uuid(id)) notFound();

  const [{ db, profile }, lang] = await Promise.all([workspace(), locale()]);
  const map = await loadPersonalRoadmap(db, id, profile.id, lang);

  if (!map) {
    return (
      <section className="panel">
        <h1>{words(lang, "المسار غير متاح", "Roadmap unavailable")}</h1>
        <p>
          {words(
            lang,
            "هذا المسار الشخصي غير موجود أو لا تملك صلاحية الوصول إليه.",
            "This personal roadmap does not exist or belongs to another account.",
          )}
        </p>
        <Link className="secondary" href="/roadmap">
          {words(lang, "العودة للمسار الرسمي", "Back to official roadmap")}
        </Link>
      </section>
    );
  }

  return <PersonalRoadmapView initialMap={map} lang={lang} />;
}
