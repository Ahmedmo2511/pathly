import Link from "next/link";
import { redirect } from "next/navigation";
import { Map } from "lucide-react";
import { locale, identity, themePreference } from "@/modules/identity/session";
import { Brand } from "@/shared/brand";
import { Language } from "@/shared/language";
import { ThemeToggle } from "@/shared/theme-toggle";
import { Recovery } from "./recovery";
import { words } from "@/shared/locale";
import { safeNextPath } from "@/modules/identity/rules";
import { AuthForm } from "./form";

export default async function SignIn({ searchParams }: PageProps<"/sign-in">) {
  const query = await searchParams;
  const nextPath = safeNextPath(
    typeof query.next === "string" ? query.next : undefined,
  );
  if (await identity()) redirect(nextPath);
  const [lang, cookieTheme] = await Promise.all([locale(), themePreference()]);
  const t = (ar: string, en: string) => words(lang, ar, en);
  const initialMode = query.mode === "signup" ? "signup" : "signin";

  return (
    <div className="login">
      <aside className="login-aside">
        <Brand />
        <h2>
          {t("ركّز أكثر.", "Focus better.")}
          <span>{t("أنجز أكثر.", "Achieve more.")}</span>
        </h2>
      </aside>
      <main className="login-main">
        <header>
          <Brand />
          <div className="header-controls">
            <Link className="quiet" href="/roadmap">
              <Map size={17} />
              {t("استكشف المسارات", "Explore roadmaps")}
            </Link>
            <Language lang={lang} />
            <ThemeToggle lang={lang} initialTheme={cookieTheme} />
          </div>
        </header>
        {query.mode === "forgot" ? (
          <Recovery lang={lang} />
        ) : (
          <AuthForm
            lang={lang}
            expired={query.confirmation === "expired"}
            initialMode={initialMode}
            nextPath={nextPath}
          />
        )}
      </main>
    </div>
  );
}
