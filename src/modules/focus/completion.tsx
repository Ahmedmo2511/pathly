"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Modal } from "@/shared/modal";
import { words, type Locale } from "@/shared/locale";
import { usePreference } from "@/shared/preference";
import { useFocus } from "./focus-provider";
export function Completion({ lang }: { lang: Locale }) {
  const [seconds, show] = useState(0);
  const { startBreak, start, guestTimer, session } = useFocus();
  const [count, setCount] = usePreference("cycle", "0"),
    [interval] = usePreference("interval", "4");
  const [short] = usePreference("short", "5"),
    [long] = usePreference("long", "15");
  useEffect(() => {
    const done = (e: Event) => {
      setCount(String((+count + 1) % Number(interval)));
      show((e as CustomEvent<number>).detail);
    };
    window.addEventListener("focus-complete", done);
    return () => window.removeEventListener("focus-complete", done);
  }, [count, setCount, interval]);
  if (!seconds || guestTimer || session) return null;
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <Modal
      title={t("أحسنت!", "Great work!")}
      close={() => show(0)}
      closeLabel={t("إغلاق", "Close")}
    >
      <div className="stack">
        <div className="celebrate" />
        <p>
          {t("دقائق التركيز", "Minutes focused")} · {Math.floor(seconds / 60)}
        </p>
        <button
          className={count === "0" ? "secondary" : "primary"}
          onClick={() => {
            show(0);
            startBreak(+short);
          }}
        >
          {t("استراحة قصيرة", "Short break")} · {short} min
        </button>
        <button
          className={count === "0" ? "primary" : "secondary"}
          onClick={() => {
            show(0);
            startBreak(+long);
          }}
        >
          {t("استراحة طويلة", "Long break")} · {long} min
        </button>
        <button
          className="secondary"
          onClick={() => {
            show(0);
            void start();
          }}
        >
          {t("جلسة أخرى", "Another session")}
        </button>
        <Link href="/" className="quiet" onClick={() => show(0)}>
          {t("الرئيسية", "Back to dashboard")}
        </Link>
      </div>
    </Modal>
  );
}
