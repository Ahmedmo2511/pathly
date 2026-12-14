"use client";
import { useSyncExternalStore } from "react";
import { Sun, MoonStar, Sunset } from "lucide-react";
import { words, type Locale } from "@/shared/locale";
const subscribe = (cb: () => void) => {
  const id = setInterval(cb, 60000);
  return () => clearInterval(id);
};
export function Greeting({
  lang,
  name,
  timeZone,
  stamp,
}: {
  lang: Locale;
  name?: string;
  timeZone?: string;
  stamp: number;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  const minute = useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / 60000),
    () => Math.floor(stamp / 60000),
  );
  const now = new Date(minute * 60000);
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const zone = timeZone ?? (ready ? undefined : "UTC");
  const hour = Number(
    new Intl.DateTimeFormat("en", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: zone,
    }).format(now),
  );
  const Icon = hour < 5 || hour >= 18 ? MoonStar : hour < 12 ? Sun : Sunset;
  return (
    <div className="greeting">
      <h1>
        <span>
          {hour < 5 || hour >= 18
            ? t("مساء الخير", "Good evening")
            : hour < 12
              ? t("صباح الخير", "Good morning")
              : t("طاب يومك", "Good afternoon")}
          {name && (
            <>
              {t("، ", ", ")}
              <bdi>{name.trim().split(/\s+/)[0]}</bdi>
            </>
          )}
        </span>
        <Icon size={30} />
      </h1>
      <p>
        {new Intl.DateTimeFormat(lang, {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone: zone,
        }).format(now)}
      </p>
    </div>
  );
}
