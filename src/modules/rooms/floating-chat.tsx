"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { MessageCircle, X } from "lucide-react";
import { usePreference } from "@/shared/preference";
import { type Locale, words } from "@/shared/locale";
import type { RoomMessage } from "./server";

function marker(m: RoomMessage) {
  return m.createdAt + "|" + m.id;
}
export function FloatingChat({
  user,
  room,
  messages,
  lang,
  children,
}: {
  user: string;
  room: string;
  messages: RoomMessage[];
  lang: Locale;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const latest = messages.length ? marker(messages[messages.length - 1]) : "";
  const [initial] = useState(latest || "0");
  const [read, save] = usePreference("chat-" + user + "-" + room, "");
  const panel = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const t = (ar: string, en: string) => words(lang, ar, en);
  const unread = messages.filter(
    (m) => m.senderId && m.senderId !== user && marker(m) > (read || initial),
  ).length;
  useEffect(() => {
    function mark() {
      if (document.hidden) return;
      const next = open ? latest || "0" : initial;
      if (next && (!read || (open && next > read))) save(next);
    }
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [open, initial, latest, read, save]);
  useEffect(() => {
    if (!open) return;
    const feed = panel.current?.querySelector(".room-chat-feed");
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, [open, latest]);
  useEffect(() => {
    if (open)
      panel.current
        ?.querySelector<HTMLInputElement>(".room-chat-composer input")
        ?.focus({ preventScroll: true });
  }, [open]);
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  const label = t("دردشة الغرفة", "Room chat");
  return (
    <div
      className="room-messenger"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) close();
      }}
    >
      {open && (
        <div
          className="panel room-chat-panel"
          role="dialog"
          aria-label={label}
          ref={panel}
        >
          <div className="panel-title">
            <h2>
              <MessageCircle size={19} />
              {label}
            </h2>
            <button
              className="quiet icon-btn"
              onClick={close}
              aria-label={t("إغلاق الدردشة", "Close chat")}
            >
              <X size={19} />
            </button>
          </div>
          {children}
        </div>
      )}
      <button
        className="chat-launch"
        ref={button}
        aria-expanded={open}
        aria-label={
          label +
          (unread && !open
            ? " · " + unread + " " + t("غير مقروءة", "unread")
            : "")
        }
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? <X size={24} /> : <MessageCircle size={26} />}
        {!open && unread > 0 && (
          <span role="status">{unread > 99 ? "99+" : unread}</span>
        )}
      </button>
    </div>
  );
}
