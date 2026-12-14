"use client";
import { useState } from "react";
import { History } from "lucide-react";
import { words, type Locale } from "@/shared/locale";
import type { HistoryItem } from "./sessions";
import { duration } from "./duration";
export function SessionHistory({
  lang,
  items,
  timezone,
  tasks,
  rooms,
}: {
  lang: Locale;
  items: HistoryItem[];
  timezone: string;
  tasks: Record<string, string>;
  rooms: Record<string, string>;
}) {
  const [query, set] = useState(""),
    [date, choose] = useState("");
  const t = (ar: string, en: string) => words(lang, ar, en);
  const visible = items.filter(
    (x) =>
      (!date || date === x.day) &&
      [tasks[x.task ?? ""], rooms[x.room ?? ""], x.mode, x.state, x.day]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="panel history">
      <div className="panel-title">
        <h2>
          <History size={21} />
          {t("سجل الجلسات", "Session history")}
        </h2>
        <small>{t("آخر ١٠٠ جلسة", "Last 100 sessions")}</small>
      </div>
      <div className="planner-tools">
        <label>
          <input
            type="search"
            aria-label={t("بحث", "Search history")}
            value={query}
            onChange={(e) => set(e.target.value)}
            placeholder={t("المهمة أو الغرفة", "Search task or room")}
          />
        </label>
        <label>
          <input
            type="date"
            aria-label={t("تاريخ الانتهاء", "End date")}
            value={date}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
      </div>
      {visible.length === 0 && (
        <p>
          {items.length
            ? t("لا توجد نتائج", "No matching sessions.")
            : t(
                "ابدأ جلسة لرؤية نشاطك.",
                "Finish a focus session to see it here.",
              )}
        </p>
      )}
      {visible.map((x) => (
        <article key={x.id} className="history-row">
          <div>
            <strong>
              {tasks[x.task ?? ""] || t("جلسة تركيز", "Focus session")}
            </strong>
            <small>{rooms[x.room ?? ""]}</small>
          </div>
          <time dateTime={x.when}>
            {new Intl.DateTimeFormat(lang, {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: timezone,
            }).format(new Date(x.when))}
          </time>
          <div>
            {x.mode === "free"
              ? t("تصاعدي", "Stopwatch")
              : t("تنازلي", "Countdown")}
            <small>
              {x.state === "completed"
                ? t("مكتملة", "Completed")
                : t("انقطعت", "Interrupted")}
            </small>
          </div>
          <strong>
            {x.seconds < 60
              ? x.seconds + t(" ث", "s")
              : duration(x.seconds, lang)}
          </strong>
        </article>
      ))}
    </section>
  );
}
