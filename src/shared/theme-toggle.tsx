"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { type Theme, THEME_COOKIE, THEME_STORAGE_KEY } from "./theme";
import { type Locale, words } from "./locale";

const THEME_EVENT = "pathly-theme-change";

function subscribeTheme(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  function sync() {
    const theme = readThemeSnapshot();
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    callback();
  }
  window.addEventListener("storage", sync);
  window.addEventListener(THEME_EVENT, sync);
  media.addEventListener("change", sync);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(THEME_EVENT, sync);
    media.removeEventListener("change", sync);
  };
}

function readThemeSnapshot(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "system")
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* ignore storage access errors */
  }
  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith(THEME_COOKIE + "="))
    ?.split("=")[1];
  if (cookie === "dark" || cookie === "light") return cookie;
  return "light";
}

export function ThemeToggle({
  lang,
  initialTheme,
}: {
  lang: Locale;
  initialTheme?: Theme;
}) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    readThemeSnapshot,
    () => initialTheme ?? "light",
  );
  const t = (ar: string, en: string) => words(lang, ar, en);
  const isDark = theme === "dark";

  function toggle() {
    const next: Theme = isDark ? "light" : "dark";
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  return (
    <button
      type="button"
      className="quiet theme-toggle"
      aria-pressed={isDark}
      aria-label={
        isDark
          ? t("التبديل إلى الوضع الفاتح", "Switch to light mode")
          : t("التبديل إلى الوضع الداكن", "Switch to dark mode")
      }
      title={
        isDark
          ? t("التبديل إلى الوضع الفاتح", "Switch to light mode")
          : t("التبديل إلى الوضع الداكن", "Switch to dark mode")
      }
      onClick={toggle}
    >
      {isDark ? <Sun size={17} /> : <Moon size={17} />}
      <span>{isDark ? t("فاتح", "Light") : t("داكن", "Dark")}</span>
    </button>
  );
}

export function SystemTheme({ lang }: { lang: Locale }) {
  return (
    <button
      type="button"
      className="secondary"
      onClick={() => {
        localStorage.setItem(THEME_STORAGE_KEY, "system");
        document.cookie = THEME_COOKIE + "=; path=/; max-age=0";
        window.dispatchEvent(new Event(THEME_EVENT));
      }}
    >
      {words(lang, "اتباع إعداد الجهاز", "Use system theme")}
    </button>
  );
}
