import Link from "next/link";
import { GraduationCap, MoveUpRight } from "lucide-react";
import type { Roadmap } from "./catalog";
import { type Locale, words } from "@/shared/locale";

export function GuestHome({
  roadmap,
  lang,
}: {
  roadmap: Roadmap | null;
  lang: Locale;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <section className="panel learning-preview">
      <div className="panel-title">
        <h2>
          <GraduationCap size={22} />
          {t("مسارك الدراسي", "Learning roadmap")}
        </h2>
        <Link className="card-link" href="/roadmap">
          {t("استكشف المسارات", "Explore roadmaps")}
          <MoveUpRight size={15} />
        </Link>
      </div>
      {roadmap ? (
        <>
          <h3 dir="auto">{roadmap.track.title}</h3>
          <p className="personal-hint">
            {roadmap.modules.length} {t("وحدات", "modules")} ·{" "}
            {roadmap.topics.length} {t("مهارات", "skills")}
          </p>
          <ul className="guest-skills">
            {(roadmap.modules.length > 0
              ? roadmap.modules.map((mod, index) => {
                  const modTopics = roadmap.topics.filter(
                    (item) => item.moduleId === mod.id,
                  );
                  const firstTopic = modTopics[0];
                  return {
                    id: mod.id,
                    num: index + 1,
                    title: mod.title,
                    count: modTopics.length,
                    href: firstTopic
                      ? "/roadmap?skill=" + firstTopic.id
                      : "/roadmap",
                  };
                })
              : roadmap.topics.map((topic, index) => ({
                  id: topic.id,
                  num: index + 1,
                  title: topic.title,
                  count: 0,
                  href: "/roadmap?skill=" + topic.id,
                }))
            ).map((entry) => (
              <li key={entry.id}>
                <Link href={entry.href}>
                  <span className="node-num">
                    {String(entry.num).padStart(2, "0")}
                  </span>
                  <span dir="auto">{entry.title}</span>
                  {entry.count > 0 && (
                    <span className="badge">
                      {entry.count} {t("مهارات", "skills")}
                    </span>
                  )}
                  <MoveUpRight size={15} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="empty">
          {t(
            "تعذر تحميل المسارات. حاول مجدداً.",
            "The catalog is unavailable. Try opening Roadmap again.",
          )}
        </p>
      )}
    </section>
  );
}
