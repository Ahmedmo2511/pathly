import Link from "next/link";
import {
  locale,
  themePreference,
  optionalWorkspace,
} from "@/modules/identity/session";
import { ThemeToggle, SystemTheme } from "@/shared/theme-toggle";
import { Language } from "@/shared/language";
import { FocusOptions } from "@/modules/focus/preferences";
import { words } from "@/shared/locale";
import { Settings, Palette, Timer, UserRound } from "lucide-react";
export default async function Preferences() {
  const [lang, theme, { profile }] = await Promise.all([
    locale(),
    themePreference(),
    optionalWorkspace(),
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <div className="stack preferences">
      <h1>{t("الإعدادات", "Settings")}</h1>
      <section className="panel stack">
        <h2>
          <Palette />
          {t("المظهر واللغة", "Appearance & language")}
        </h2>
        <div className="detail-actions">
          <ThemeToggle lang={lang} initialTheme={theme} />
          <SystemTheme lang={lang} />
        </div>
        <Language lang={lang} />
      </section>
      <section className="panel stack">
        <h2>
          <Timer />
          {t("المؤقّت", "Timer")}
        </h2>
        <FocusOptions lang={lang} />
      </section>
      <section className="panel stack">
        <h2>
          <UserRound />
          {t("الحساب والخصوصية", "Account & privacy")}
        </h2>
        <Link href="/settings" className="secondary">
          <Settings size={18} />
          {profile
            ? t(
                "الملف الشخصي والمنطقة الزمنية والبيانات",
                "Profile, time zone & account data",
              )
            : t("تسجيل الدخول", "Sign in")}
        </Link>
        <Link href="/buddies" className="card-link">
          {t("إعدادات المشاركة", "Manage buddy sharing")}
        </Link>
        <Link href="/analytics#goal" className="card-link">
          {t("الهدف اليومي", "Daily goal")}
        </Link>
      </section>
    </div>
  );
}
