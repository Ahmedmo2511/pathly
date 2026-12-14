"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Users, Compass, UserPlus, Check, X } from "lucide-react";
import { type Locale, words } from "@/shared/locale";
import { applyToRoom, directory } from "./request-actions";
import { formatInitials } from "./rules";

type Entry = {
  id: string;
  name: string;
  members: number;
  capacity: number;
  state: "member" | "pending" | "approved" | "declined" | "available";
  rules?: string;
  version?: number;
};
export function Directory({
  lang,
  room,
  joined = [],
}: {
  lang: Locale;
  room?: string;
  joined?: string[];
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  const [rows, setRows] = useState<Entry[] | null>(null),
    [busy, setBusy] = useState(false),
    [failed, fail] = useState(false),
    [error, setError] = useState(""),
    [query, search] = useState("");
  const [refresh, reload] = useState(0);
  const pending = rows?.some((x) => x.state === "pending") ?? false;
  useEffect(() => {
    let alive = true;
    const active = { current: false };
    async function load() {
      if (document.hidden || active.current) return;
      active.current = true;
      try {
        const data = await directory(room);
        if (alive) {
          fail(!Array.isArray(data));
          if (Array.isArray(data)) setRows(data as unknown as Entry[]);
          else setRows(null);
        }
      } catch {
        if (alive) fail(true);
      } finally {
        active.current = false;
      }
    }
    void load();
    const timer = setInterval(load, room || pending ? 6000 : 30000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [room, refresh, pending]);
  async function act(row: Entry, action: string) {
    setBusy(true);
    setError("");
    try {
      const result = await applyToRoom(
        room ?? row.id,
        action,
        room ? row.id : undefined,
        row.version,
      );
      if (result !== "ok")
        setError(
          result === "full"
            ? t("الغرفة مكتملة.", "The room is full.")
            : result === "wait"
              ? t(
                  "يمكنك إعادة الطلب بعد ساعة من الرفض.",
                  "Try again one hour after the decline.",
                )
              : t(
                  "تغيّرت حالة الطلب. راجع القائمة وحاول مجددًا.",
                  "The request changed. Check the list and try again.",
                ),
        );
      const data = await directory(room);
      if (Array.isArray(data)) {
        setRows(data as unknown as Entry[]);
        fail(false);
      } else fail(true);
    } catch {
      setError(
        t("تعذّر حفظ الطلب. حاول مجددًا.", "Could not save. Please retry."),
      );
    } finally {
      setBusy(false);
    }
  }
  const visible = (rows ?? []).filter(
    (r) =>
      !joined.includes(r.id) &&
      r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (room && !visible.length && !error && !failed) return null;
  return (
    <section className={room ? "panel stack requests" : "stack requests"}>
      <div className="panel-title">
        <h2>
          {room ? <UserPlus size={20} /> : <Compass size={20} />}
          {room
            ? t("طلبات الانضمام", "Join requests")
            : t("اكتشف الغرف", "Discover rooms")}{" "}
          {rows && <span className="count">{visible.length}</span>}
        </h2>
        {!room && (
          <input
            className="field"
            type="search"
            aria-label={t("ابحث عن غرفة", "Find a room")}
            placeholder={t("ابحث باسم الغرفة", "Search by room name")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {failed ? (
        <p role="status">
          {t("تعذّر تحميل الطلبات.", "Requests unavailable.")}{" "}
          <button className="quiet" onClick={() => reload((x) => x + 1)}>
            {t("إعادة المحاولة", "Retry")}
          </button>
        </p>
      ) : !rows ? (
        <p role="status">{t("جارٍ التحميل…", "Loading…")}</p>
      ) : !visible.length && !room ? (
        <p className="panel empty">
          {query
            ? t("لا توجد نتائج.", "No matches.")
            : t(
                "لا توجد غرف أخرى متاحة حاليًا.",
                "No other rooms available yet.",
              )}
        </p>
      ) : null}
      <div className={room ? "stack" : "rooms-grid"}>
        {visible.map((r) =>
          room ? (
            <div key={r.id} className="request-line">
              <bdi>{r.name}</bdi>
              <button
                className="primary"
                disabled={busy}
                onClick={() => act(r, "accept")}
              >
                <Check size={16} />
                {t("قبول", "Approve")}
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => act(r, "decline")}
              >
                <X size={16} />
                {t("رفض", "Decline")}
              </button>
            </div>
          ) : (
            <article key={r.id} className="panel discover-card">
              <div className="request-line">
                <span className="room-monogram">{formatInitials(r.name)}</span>
                <h3 dir="auto">{r.name}</h3>
              </div>
              <small>
                <Users size={16} /> {r.members} / {r.capacity}{" "}
                {t("عضو", "members")}
              </small>
              {r.state === "member" ? (
                <Link className="primary" href={"/rooms/" + r.id}>
                  {t("دخول الغرفة", "Enter room")}
                </Link>
              ) : r.state === "pending" ? (
                <div className="request-line">
                  <strong>{t("بانتظار الموافقة", "Request pending")}</strong>
                  <button
                    disabled={busy}
                    className="quiet"
                    onClick={() => act(r, "cancel")}
                  >
                    {t("إلغاء الطلب", "Cancel request")}
                  </button>
                </div>
              ) : r.state === "approved" ? (
                <>
                  <strong>
                    {t(
                      "تم قبول طلبك. راجع القواعد.",
                      "Approved. Review the rules.",
                    )}
                  </strong>
                  <p dir="auto">{r.rules}</p>
                  <button
                    disabled={busy || r.members >= r.capacity}
                    className="primary"
                    onClick={() => act(r, "finish")}
                  >
                    {t("أوافق وأنضم", "Accept rules and join")}
                  </button>
                  <button
                    disabled={busy}
                    className="quiet"
                    onClick={() => act(r, "cancel")}
                  >
                    {t("إلغاء الطلب", "Cancel request")}
                  </button>
                </>
              ) : (
                <>
                  {r.state === "declined" && (
                    <small>
                      {t(
                        "تم رفض طلبك. يمكنك المحاولة بعد ساعة.",
                        "Declined. You can retry after one hour.",
                      )}
                    </small>
                  )}
                  <button
                    className="secondary"
                    disabled={busy || r.members >= r.capacity}
                    onClick={() => act(r, "request")}
                  >
                    <UserPlus size={17} />
                    {r.members >= r.capacity
                      ? t("الغرفة مكتملة", "Room full")
                      : t("طلب الانضمام", "Request to join")}
                  </button>
                </>
              )}
            </article>
          ),
        )}
      </div>
    </section>
  );
}
