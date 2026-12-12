"use client";

import Link from "next/link";
import { Compass, Map as MapIcon, MoveUpRight, Timer } from "lucide-react";
import { useFocus } from "@/modules/focus/focus-provider";
import { GuestInvite } from "@/modules/identity/guest-invite";
import type { Roadmap } from "./catalog";
import { type Locale, words } from "@/shared/locale";

export function GuestHome({
  roadmap,
  lang,
}: {
  roadmap: Roadmap | null;
  lang: Locale;
}) {
  const { start, busy } = useFocus();
  const t = (ar: string, en: string) => words(lang, ar, en);

  return (
    <div className="guest-stack">
      <section className="panel guest-hero">
        <div className="eyeline">
          <Compass size={16} />
          {t("مساحة تعلّم مفتوحة", "Open learning workspace")}
        </div>
        <h1>
          {t(
            "تعلّم مسارات البيانات بهدوء وتركيز",
            "Explore data roadmaps and study with focus",
          )}
        </h1>
        <p className="intro">
          {t(
            "تصفّح المسارات الرسمية، شاهد الدروس العربية، وابدأ جلسة بومودورو مباشرة دون حساب.",
            "Browse published roadmaps, open Arabic video lessons, and start a Pomodoro right away without an account.",
          )}
        </p>
        <div className="guest-actions">
          <Link className="primary" href="/roadmap">
            <MapIcon size={18} />
            {t("استكشف المسارات", "Explore roadmaps")}
          </Link>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void start({ mode: "countdown", targetSeconds: 1500 })}
          >
            <Timer size={18} />
            {t("ابدأ بومودورو", "Start a Pomodoro")}
          </button>
        </div>
        <GuestInvite lang={lang} />
      </section>

      {roadmap && (
        <section className="panel">
          <div className="panel-title">
            <h2 dir="auto">{roadmap.track.title}</h2>
            <span className="count">
              {roadmap.modules.length} {t("وحدات", "modules")} ·{" "}
              {roadmap.topics.length} {t("مهارات", "skills")}
            </span>
          </div>
          <p className="intro" dir="auto">
            {roadmap.track.description}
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
        </section>
      )}
    </div>
  );
}
