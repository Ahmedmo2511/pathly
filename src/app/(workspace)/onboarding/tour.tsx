"use client";
import { useState, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { type Locale, words } from "@/shared/locale";
import { usePreference } from "@/shared/preference";

export function TourInvitation({ lang }: { lang: Locale }) {
  const [done] = usePreference("tour", "0");
  if (done === "1") return null;
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <Link href="/onboarding" className="panel tour-link">
      <span>
        <strong>{t("جديد هنا؟", "New to Focuzzz?")}</strong>
        <small>{t("جولة في مساحة العمل", "Take a quick tour")}</small>
      </span>
      <ArrowUpRight size={20} />
    </Link>
  );
}

export function Tour({ lang, signedIn }: { lang: Locale; signedIn: boolean }) {
  const router = useRouter(),
    t = (ar: string, en: string) => words(lang, ar, en);
  const [step, go] = useState(0),
    touch = useRef(0);
  const [, finish] = usePreference("tour", "0");
  const slides = [
    [
      "plan",
      t("نظّم يومك.", "Organize your day."),
      t(
        "خطط للمهام وحدد أولوياتك.",
        "Plan your tasks, set priorities, and stay on top of what matters.",
      ),
    ],
    [
      "timer",
      t("اعثر على تركيزك.", "Find your focus."),
      t(
        "حوّل التشتت إلى جلسات تركيز منتجة.",
        "Turn distractions into productive sessions with a timer built around you.",
      ),
    ],
    [
      "library",
      t("ركّزوا معاً.", "Focus together."),
      t(
        "انضم إلى غرفة دراسة وشارك أصدقاءك وقت التركيز.",
        "Join study rooms, stay accountable, and work alongside your friends.",
      ),
    ],
    [
      "trophy",
      t("تابع تقدمك.", "See your progress."),
      t(
        "تابع إنجازاتك واحتفل بتقدمك.",
        "Track your achievements, build streaks, and celebrate every milestone.",
      ),
    ],
  ];
  const [art, title, description] = slides[step];
  function exit(signup = false) {
    finish("1");
    router.push(signup && !signedIn ? "/sign-in?mode=signup" : "/");
  }
  return (
    <section
      className="tour panel"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const delta =
          (touch.current - e.changedTouches[0].clientX) *
          (lang === "ar" ? -1 : 1);
        if (Math.abs(delta) > 60)
          go(Math.min(3, Math.max(0, step + Math.sign(delta))));
      }}
    >
      <div className="split">
        <span dir="ltr">{step + 1} / 4</span>
        <button className="quiet" onClick={() => exit()}>
          {t("تخطّ", "Skip")}
        </button>
      </div>
      <Image
        key={art}
        src={"/brand/" + art + ".webp"}
        width={440}
        height={440}
        alt=""
        unoptimized
      />
      <div className="dots">
        {slides.map(([name], i) => (
          <i key={name} aria-current={step === i ? "step" : undefined} />
        ))}
      </div>
      <h1 aria-live="polite">{title}</h1>
      <p className="intro">{description}</p>
      <div className="split">
        <button className="quiet" disabled={!step} onClick={() => go(step - 1)}>
          {t("رجوع", "Back")}
        </button>
        <button
          className="primary"
          onClick={() => (step === 3 ? exit(true) : go(step + 1))}
        >
          {step === 3 ? t("ابدأ", "Get started") : t("التالي", "Next")}
        </button>
      </div>
      {!signedIn && (
        <Link href="/sign-in" className="card-link">
          {t("لديك حساب؟ سجل الدخول", "Already have an account? Sign in")}
        </Link>
      )}
    </section>
  );
}
