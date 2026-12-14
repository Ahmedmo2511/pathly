"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Award,
  BarChart3,
  CalendarDays,
  CircleHelp,
  CircleUserRound,
  GraduationCap,
  House,
  ListChecks,
  LogOut,
  Menu,
  PanelLeft,
  PenTool,
  Search,
  Settings,
  Timer,
  Users,
  UserRoundCheck,
  Compass,
  Map,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "@/modules/identity/actions";
import type { Profile } from "@/modules/identity/session";
import { FocusTimer } from "@/modules/focus/focus-timer";
import { Greeting } from "@/modules/planner/greeting";
import { Brand } from "./brand";
import { Modal } from "./modal";
import { type Locale, words } from "./locale";

type Destination = [string, string, LucideIcon];
export function Navigation({
  lang,
  profile,
  studio,
  controls,
  stamp,
}: {
  stamp: number;
  lang: Locale;
  profile: Profile | null;
  studio: boolean;
  controls: ReactNode;
}) {
  const path = usePathname(),
    router = useRouter(),
    t = (ar: string, en: string) => words(lang, ar, en);
  const [panel, setPanel] = useState<"search" | "menu" | "help" | null>(null),
    [query, setQuery] = useState("");
  const groups: [string, Destination[]][] = [
    [
      t("مساحة العمل", "Workspace"),
      [
        ["/", profile ? t("اليوم", "Today") : t("الرئيسية", "Home"), House],
        ["/tasks", t("مهامي", "My tasks"), ListChecks],
        ["/focus", t("مؤقّت التركيز", "Focus timer"), Timer],
        ["/calendar", t("التقويم", "Calendar"), CalendarDays],
        ["/analytics", t("التحليلات", "Analytics"), BarChart3],
      ],
    ],
    [
      t("التعلم", "Learning"),
      [
        ["/roadmap", t("المسار", "Roadmap"), GraduationCap],
        ["/my-roadmap", t("مساراتي", "My roadmaps"), Map],
      ],
    ],
    [
      t("المجتمع", "Community"),
      [
        ["/rooms", t("غرف الدراسة", "Rooms"), Users],
        ["/buddies", t("الرفقاء", "Buddies"), UserRoundCheck],
      ],
    ],
    [
      t("شخصي", "Personal"),
      [
        ["/achievements", t("الإنجازات", "Achievements"), Award],
        ["/settings", t("حسابي", "Profile"), CircleUserRound],
        ["/preferences", t("الإعدادات", "Settings"), Settings],
      ],
    ],
  ];
  if (studio) groups[1][1].push(["/studio", t("التحرير", "Studio"), PenTool]);
  const all = groups.flatMap((g) => g[1]);
  const filtered = all.filter(([url, label]) =>
    (label + " " + url).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const active = (url: string) =>
    url === path || (url !== "/" && path.startsWith(url + "/"));
  const close = () => setPanel(null);
  const search = () => {
    setQuery("");
    setPanel("search");
  };
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "n") {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>(
          ".quick-add input,.task-create-fields input",
        );
        if (input) input.focus();
        else router.push("/tasks?new=1");
      } else if (e.key === "?") setPanel("help");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  const destination = ([href, name, Icon]: Destination) => (
    <Link
      key={href}
      href={href}
      title={name}
      aria-label={name}
      onClick={close}
      aria-current={active(href) ? "page" : undefined}
    >
      <Icon size={20} />
      <span>{name}</span>
    </Link>
  );
  const nav = (
    <nav
      className="destinations"
      aria-label={t("التنقل الرئيسي", "Main navigation")}
    >
      {groups.map(([name, links]) => (
        <div key={name}>
          <h3>{name}</h3>
          {links.map(destination)}
        </div>
      ))}
    </nav>
  );
  const support = (
    <div className="support">
      <Link
        href="/onboarding"
        onClick={close}
        title={t("جولة تعريفية", "Quick tour")}
      >
        <Compass size={19} />
        <span>{t("جولة تعريفية", "Quick tour")}</span>
      </Link>
      <button
        onClick={() => setPanel("help")}
        title={t("المساعدة", "Help & shortcuts")}
      >
        <CircleHelp size={19} />
        <span>{t("المساعدة", "Help & shortcuts")}</span>
      </button>
      {profile && (
        <form action={signOut}>
          <button aria-label={t("تسجيل الخروج", "Sign out")}>
            <LogOut size={19} />
            <span>{t("تسجيل الخروج", "Sign out")}</span>
          </button>
        </form>
      )}
    </div>
  );
  return (
    <>
      <aside className="side-nav">
        <div className="side-logo">
          <Brand />
          <button
            aria-label={t("تبديل الشريط الجانبي", "Toggle sidebar")}
            className="collapse-nav"
            onClick={() => {
              const d = document.documentElement,
                small = d.dataset.rail !== "yes";
              d.dataset.rail = small ? "yes" : "no";
              try {
                localStorage.setItem("focuzzz-rail", small ? "1" : "0");
              } catch {}
            }}
          >
            <PanelLeft size={18} />
          </button>
        </div>
        {nav}
        {support}
      </aside>
      <header className="topbar">
        <button
          className="mobile-menu quiet icon-btn"
          onClick={() => setPanel("menu")}
          aria-label={t("القائمة", "Menu")}
        >
          <Menu size={21} />
        </button>
        <div className="mobile-logo">
          <Brand />
        </div>
        {path === "/" && (
          <Greeting
            stamp={stamp}
            name={profile?.display_name}
            lang={lang}
            timeZone={profile?.timezone}
          />
        )}
        <button
          className="palette-key"
          onClick={search}
          aria-label={t("بحث", "Search")}
        >
          <Search size={18} />
          <span>{t("بحث", "Search workspace")}</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="header-controls">{controls}</div>
        {profile ? (
          <Link
            href="/settings"
            className="user-link"
            aria-label={t("إدارة الحساب", "Manage account")}
          >
            {profile.has_avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="avatar-img"
                src={"/api/v1/avatars/" + profile.id}
                alt=""
              />
            ) : (
              <span className="avatar">
                {Array.from(profile.display_name)[0]}
              </span>
            )}
            <bdi>{profile.display_name}</bdi>
          </Link>
        ) : (
          <div className="guest-links">
            <Link className="quiet" href="/sign-in">
              {t("تسجيل الدخول", "Sign in")}
            </Link>
            <Link className="primary" href="/sign-in?mode=signup">
              {t("إنشاء حساب", "Create account")}
            </Link>
          </div>
        )}
      </header>
      {path !== "/" && path !== "/focus" && <FocusTimer lang={lang} />}
      <nav className="mobile-dock" aria-label={t("وصول سريع", "Quick access")}>
        {["/", "/tasks", "/focus", "/rooms", "/settings"].map((url, i) => {
          const [, name, Icon] = all.find((a) => a[0] === url)!;
          return (
            <Link
              href={url}
              key={url}
              aria-current={active(url) ? "page" : undefined}
            >
              <Icon size={21} />
              {
                [
                  t("الرئيسية", "Home"),
                  t("المهام", "Tasks"),
                  t("تركيز", "Focus"),
                  t("الغرف", "Rooms"),
                  name,
                ][i]
              }
            </Link>
          );
        })}
      </nav>
      {panel && (
        <Modal
          close={close}
          closeLabel={t("إغلاق", "Close")}
          title={
            panel === "menu"
              ? t("القائمة", "Menu")
              : panel === "search"
                ? t("بحث", "Search workspace")
                : t("المساعدة", "Help & shortcuts")
          }
        >
          {panel === "menu" ? (
            <>
              <button className="secondary" onClick={search}>
                <Search size={17} />
                {t("بحث", "Search workspace")}
              </button>
              {nav}
              {support}
            </>
          ) : panel === "search" ? (
            <div className="destinations">
              <input
                data-first
                className="field"
                type="search"
                aria-label={t("الصفحات", "Pages")}
                placeholder={t("انتقل إلى…", "Go to…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filtered.length) {
                    close();
                    router.push(filtered[0][0]);
                  }
                }}
              />
              {filtered.map(destination)}
              {!filtered.length && (
                <p className="empty">{t("لا نتائج", "No pages found")}</p>
              )}
            </div>
          ) : (
            <div className="stack">
              {["Ctrl / ⌘ K", "N", "Space", "Esc", "?"].map((key, i) => (
                <div className="split" key={key}>
                  <kbd>{key}</kbd>
                  {
                    [
                      t("البحث", "Find a page"),
                      t("مهمة جديدة", "New task"),
                      t(
                        "تشغيل المؤقّت عند تحديده",
                        "Start or pause the selected timer",
                      ),
                      t("إغلاق", "Close dialog"),
                      t("المساعدة", "Help"),
                    ][i]
                  }
                </div>
              ))}
              <Link className="secondary" onClick={close} href="/onboarding">
                {t("جولة تعريفية", "Take the tour")}
              </Link>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
