"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import type { NotificationItem, NotificationsState } from "./server";

function describeNotification(
  item: NotificationItem,
  lang: Locale,
): {
  text: string;
  href: string | null;
} {
  const t = (ar: string, en: string) => words(lang, ar, en);
  const p = item.payload ?? {};

  if (item.type === "buddy_accepted") {
    const name =
      typeof p.buddyName === "string" ? p.buddyName : t("متعلّم", "A learner");
    return {
      text: t(
        `انضم ${name} كرفيق دراسة لك.`,
        `${name} connected with you as a study buddy.`,
      ),
      href: "/buddies",
    };
  }

  if (item.type === "weekly_recap") {
    const roomName =
      typeof p.roomName === "string"
        ? p.roomName
        : t("غرفة الدراسة", "Study room");
    const weekStart = typeof p.weekStart === "string" ? p.weekStart : "";
    const roomId = typeof p.roomId === "string" ? p.roomId : "";
    return {
      text: t(
        `نُشر الملخص الأسبوعي (${weekStart}) في غرفة ${roomName}.`,
        `Weekly study recap (${weekStart}) published in ${roomName}.`,
      ),
      href: roomId ? `/rooms/${roomId}` : "/rooms",
    };
  }

  const roomName =
    typeof p.roomName === "string"
      ? p.roomName
      : t("غرفة الدراسة", "Study room");
  const action = typeof p.action === "string" ? p.action : "";
  const roomId = typeof p.roomId === "string" ? p.roomId : "";
  return {
    text: t(
      `تحديث عضوية في ${roomName}: ${action}.`,
      `Membership update in ${roomName}: ${action.replaceAll("_", " ")}.`,
    ),
    href:
      action === "remove" || action === "ban"
        ? "/rooms"
        : roomId
          ? `/rooms/${roomId}`
          : "/rooms",
  };
}

export function NotificationsBell({
  initial,
  lang,
}: {
  initial: NotificationsState;
  lang: Locale;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<NotificationsState>(initial);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => words(lang, ar, en);

  const wrapper = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !wrapper.current?.contains(event.target)
      )
        setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        wrapper.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  async function refresh() {
    try {
      const res = await fetch("/api/v1/notifications", { cache: "no-store" });
      setFailed(!res.ok);
      if (res.ok) {
        const json = (await res.json()) as { data: NotificationsState };
        setState(json.data);
      }
    } catch {
      setFailed(true);
    }
  }

  async function markAllRead() {
    if (busy || state.unreadCount === 0) return;
    setBusy(true);
    try {
      await mutate("notifications", "POST", {});
      await refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={wrapper} className="notif-shell">
      <button
        type="button"
        className="quiet notif-btn"
        aria-label={t("الإشعارات", "Notifications")}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void refresh();
        }}
      >
        <Bell size={18} />
        {state.unreadCount > 0 && (
          <span className="notif-badge" dir="ltr">
            {state.unreadCount > 9 ? "9+" : state.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notif-popover panel"
          role="dialog"
          aria-label={t("الإشعارات", "Notifications")}
        >
          <div className="notif-head">
            <strong>{t("الإشعارات", "Notifications")}</strong>
            {state.unreadCount > 0 && (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void markAllRead()}
              >
                <CheckCheck size={14} />
                {t("تحديد الكل كمقروء", "Mark all read")}
              </button>
            )}
          </div>
          {failed && (
            <button className="secondary" onClick={() => void refresh()}>
              {t("تعذر التحديث. أعد المحاولة", "Couldn’t refresh. Retry")}
            </button>
          )}
          {state.items.length === 0 ? (
            <p className="personal-hint">
              {t("لا توجد إشعارات بعد.", "No notifications yet.")}
            </p>
          ) : (
            <ul className="notif-list">
              {state.items.map((item) => {
                const { text, href } = describeNotification(item, lang);
                return (
                  <li
                    key={item.id}
                    className={item.readAt ? "notif-item" : "notif-item unread"}
                  >
                    {href ? (
                      <Link href={href} onClick={() => setOpen(false)}>
                        <span>{text}</span>
                      </Link>
                    ) : (
                      <span>{text}</span>
                    )}
                    <time dateTime={item.createdAt}>
                      {new Date(item.createdAt).toLocaleDateString(lang)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
