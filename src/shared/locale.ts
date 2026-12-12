export type Locale = "ar" | "en";
export const words = (locale: Locale, ar: string, en: string) =>
  locale === "ar" ? ar : en;
export const localeCookie = "pathly-locale";
