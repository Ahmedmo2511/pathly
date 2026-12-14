import { type Locale, words } from "@/shared/locale";
export function duration(seconds: number, lang: Locale) {
  const m = Math.floor(seconds / 60);
  return (
    (m >= 60 ? Math.floor(m / 60) + words(lang, " س ", "h ") : "") +
    (m % 60) +
    words(lang, " د", "m")
  );
}
