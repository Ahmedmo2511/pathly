import { Completion } from "@/modules/focus/completion";
import Link from "next/link";
import { Navigation } from "@/shared/navigation";
import {
  locale,
  optionalWorkspace,
  themePreference,
  userRoles,
} from "@/modules/identity/session";

import { FocusProvider } from "@/modules/focus/focus-provider";

import type { FocusView } from "@/modules/focus/rules";
import {
  loadNotifications,
  type NotificationsState,
} from "@/modules/notifications/server";
import { NotificationsBell } from "@/modules/notifications/notifications-bell";

import { Language } from "@/shared/language";
import { ThemeToggle } from "@/shared/theme-toggle";
import { words } from "@/shared/locale";

export default async function Shell({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ db, profile }, roles, lang, cookieTheme] = await Promise.all([
    optionalWorkspace(),
    userRoles(),
    locale(),
    themePreference(),
  ]);

  let activeFocus: FocusView | null = null;
  let notifications: NotificationsState = { unreadCount: 0, items: [] };
  if (db && profile) {
    const [focusRes, notifRes] = await Promise.all([
      db.rpc("get_active_focus"),
      loadNotifications(db, 20),
    ]);
    if (focusRes.error) throw focusRes.error;
    activeFocus = (focusRes.data as FocusView | null) ?? null;
    notifications = notifRes;
  }

  const t = (ar: string, en: string) => words(lang, ar, en);

  return (
    <FocusProvider
      authenticated={Boolean(profile)}
      initial={activeFocus}
      lang={lang}
    >
      <Completion lang={lang} />
      <div className="workspace">
        <a className="skip-link" href="#main-content">
          {t("انتقل إلى المحتوى الرئيسي", "Skip to main content")}
        </a>
        <Navigation
          stamp={new Date().getTime()}
          lang={lang}
          profile={profile}
          studio={roles.length > 0}
          controls={
            <>
              <Language lang={lang} />
              <ThemeToggle lang={lang} initialTheme={cookieTheme} />
              {profile && (
                <NotificationsBell initial={notifications} lang={lang} />
              )}
            </>
          }
        />
        <main id="main-content" className="workspace-main">
          {children}
        </main>
        <footer className="workspace-footer">
          <div className="footer-inside">
            <span>Focuzzz</span>
            <nav aria-label={t("روابط قانونية", "Legal & support")}>
              <Link href="/privacy">{t("الخصوصية", "Privacy")}</Link>
              <Link href="/terms">{t("الشروط", "Terms")}</Link>
              {profile && (
                <Link href="/settings">
                  {t("تصدير وحذف البيانات", "Data & account")}
                </Link>
              )}
            </nav>
          </div>
        </footer>
      </div>
    </FocusProvider>
  );
}
