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
import "./workspace.css";
import "./product.css";
import "./screens.css";
import "@/modules/rooms/community.css";

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return {
    title: words(
      lang,
      "Focuzzz | مسارات التعلّم",
      "Focuzzz | Focus better. Achieve more.",
    ),
    metadataBase: new URL(
      process.env.PATHLY_APP_ORIGIN ||
        (process.env.VERCEL_URL
          ? "https://" + process.env.VERCEL_URL
          : "http://127.0.0.1:3000"),
    ),
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
      apple: "/brand/app-icon.png",
    },
    openGraph: { images: ["/brand/social-preview.png"] },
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
      data-theme={cookieTheme ?? "light"}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
