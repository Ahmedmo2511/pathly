import type { Metadata } from "next";
import { locale, themePreference } from "@/modules/identity/session";
import { THEME_INIT_SCRIPT } from "@/shared/theme";
import { words } from "@/shared/locale";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-500.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return {
    title: words(
      lang,
      "Pathly | مسارات التعلّم",
      "Pathly | Learning Workspace",
    ),
    description: words(
      lang,
      "مساحة لتخطيط يومك وتعلّم هندسة البيانات والتركيز.",
      "Plan your day, follow curated data roadmaps, and stay focused with Pomodoro sessions.",
    ),
  };
}

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [lang, cookieTheme] = await Promise.all([locale(), themePreference()]);
  return (
    <html
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
      data-theme={cookieTheme}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
