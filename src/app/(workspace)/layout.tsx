import Link from "next/link";
import {
  BarChart3,
  CalendarDays,
  Home as HomeIcon,
  ListChecks,
  LogOut,
  Map,
  PenTool,
  Settings,
  UserCheck,
  Users,
} from "lucide-react";
import {
  locale,
  optionalWorkspace,
  themePreference,
  userRoles,
} from "@/modules/identity/session";
import { signOut } from "@/modules/identity/actions";
import { FocusProvider } from "@/modules/focus/focus-provider";
import { FocusTimer } from "@/modules/focus/focus-timer";
import type { FocusView } from "@/modules/focus/rules";
import { loadNotifications, type NotificationsState } from "@/modules/notifications/server";
import { NotificationsBell } from "@/modules/notifications/notifications-bell";
import { Brand } from "@/shared/brand";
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
      <div className="workspace">
        <a className="skip-link" href="#main-content">
          {t("انتقل إلى المحتوى الرئيسي", "Skip to main content")}
        </a>
        <header className="app-header">
          <div className="header-inside">
            <Brand />
            <nav aria-label={t("التنقل الرئيسي", "Main navigation")}>
              {profile ? (
                <>
                  <Link href="/">
                    <CalendarDays />
                    {t("خطة اليوم", "Today")}
                  </Link>
                  <Link href="/tasks">
                    <ListChecks />
                    {t("مهامي", "My tasks")}
                  </Link>
                  <Link href="/roadmap">
                    <Map />
                    {t("المسار", "Roadmap")}
                  </Link>
                  <Link href="/rooms">
                    <Users />
                    {t("غرف الدراسة", "Rooms")}
                  </Link>
                  <Link href="/buddies">
                    <UserCheck />
                    {t("الرفقاء", "Buddies")}
                  </Link>
                  <Link href="/analytics">
                    <BarChart3 />
                    {t("التحليلات", "Analytics")}
                  </Link>
                  {roles.length > 0 && (
                    <Link href="/studio">
                      <PenTool />
                      {t("التحرير", "Studio")}
                    </Link>
                  )}
                  <Link href="/settings">
                    <Settings />
                    {t("حسابي", "Profile")}
                  </Link>
                </>
              ) : (
                <>
                  <Link href="/">
                    <HomeIcon />
                    {t("الرئيسية", "Home")}
                  </Link>
                  <Link href="/roadmap">
                    <Map />
                    {t("المسار", "Roadmap")}
                  </Link>
                  <Link href="/rooms">
                    <Users />
                    {t("غرف الدراسة", "Rooms")}
                  </Link>
                </>
              )}
            </nav>
            <FocusTimer lang={lang} />
            <div className="header-controls">
              <Language lang={lang} />
              <ThemeToggle lang={lang} initialTheme={cookieTheme} />
            </div>
            <div className="account">
              {profile ? (
                <>
                  <NotificationsBell initial={notifications} lang={lang} />
                  {profile.has_avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className="avatar-img"
                      src={`/api/v1/avatars/${profile.id}`}
                      alt={profile.display_name}
                      title={profile.display_name}
                    />
                  ) : (
                    <span className="avatar" title={profile.display_name}>
                      {Array.from(profile.display_name)[0]}
                    </span>
                  )}
                  <form action={signOut}>
                    <button
                      className="quiet"
                      aria-label={t("تسجيل الخروج", "Sign out")}
                      title={t("تسجيل الخروج", "Sign out")}
                    >
                      <LogOut size={18} />
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <Link className="quiet" href="/sign-in">
                    {t("تسجيل الدخول", "Sign in")}
                  </Link>
                  <Link className="primary" href="/sign-in?mode=signup">
                    {t("إنشاء حساب", "Create account")}
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>
        <main id="main-content" className="workspace-main">
          {children}
        </main>
        <footer className="workspace-footer">
          <div className="footer-inside">
            <span>Pathly</span>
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
