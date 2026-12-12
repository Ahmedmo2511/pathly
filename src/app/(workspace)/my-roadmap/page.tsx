import Link from "next/link";
import { GitBranch } from "lucide-react";
import { locale, workspace } from "@/modules/identity/session";
import { listPersonalRoadmaps } from "@/modules/learning/personal";
import { words } from "@/shared/locale";

export default async function MyRoadmapsPage() {
  const [{ db, profile }, lang] = await Promise.all([workspace(), locale()]);
  const maps = await listPersonalRoadmaps(db, profile.id, lang);
  const t = (ar: string, en: string) => words(lang, ar, en);

  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <div className="eyeline">
            <GitBranch size={16} />
            {t("مساراتي الخاصة", "Personal roadmaps")}
          </div>
          <h1>{t("خرائطي التعليمية المخصّصة", "My Roadmaps")}</h1>
        </div>
        <Link className="secondary" href="/roadmap">
          {t("استكشف المسار الرسمي", "Explore official roadmap")}
        </Link>
      </div>

      {maps.length === 0 ? (
        <div className="empty-card">
          <p>
            {t(
              "لم تنشئ نسخة شخصية بعد. افتح المسار الرسمي واضغط «تخصيص المسار» للبدء.",
              "You have not customized a roadmap yet. Open the official roadmap and click “Customize roadmap” to start your private copy.",
            )}
          </p>
          <Link className="primary" href="/roadmap">
            {t("اذهب إلى المسار الرسمي", "Go to official roadmap")}
          </Link>
        </div>
      ) : (
        <div className="personal-list">
          {maps.map((m) => (
            <article key={m.id} className="personal-card">
              <div>
                <h2 dir="auto">{m.title}</h2>
                <p className="personal-hint">
                  {m.trackTitle} · {t("الإصدار المنسوخ", "Source")} v
                  {m.sourceVersion}
                </p>
              </div>
              <Link className="primary" href={`/my-roadmap/${m.id}`}>
                {t("فتح وتعديل", "Open my roadmap")}
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
