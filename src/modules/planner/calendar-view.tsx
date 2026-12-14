"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type Locale, words } from "@/shared/locale";
import { useFocus } from "@/modules/focus/focus-provider";
import { duration } from "@/modules/analytics/duration";
import { useLocalTasks, useLocalDay } from "./local";
import { Planner } from "./planner";
import { addDays, type Task } from "./rules";
export function CalendarView({
  lang,
  today: serverDay,
  selected,
  tasks,
  days,
  useToday,
}: {
  lang: Locale;
  today: string;
  selected: string;
  tasks: Task[];
  days: { local_date: string; focus_seconds: number }[];
  useToday: boolean;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en),
    { authenticated } = useFocus();
  const local = useLocalTasks(!authenticated),
    localDay = useLocalDay(serverDay);
  const rows = authenticated ? tasks : local,
    today = authenticated ? serverDay : localDay;
  const day = useToday ? today : selected;
  const param = useSearchParams().get("view");
  const [view, setView] = useState(param === "1" ? 1 : param === "2" ? 2 : 0);
  const first = day.slice(0, 8) + "01",
    anchor = view ? day : first;
  const start =
    view === 2
      ? day
      : addDays(anchor, -((new Date(anchor).getUTCDay() + 6) % 7));
  const dates = Array.from({ length: [42, 7, 1][view] }, (_, i) =>
    addDays(start, i),
  );
  const format = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { ...options, timeZone: "UTC" }).format(
      new Date(date),
    );
  const jump = (direction: number) =>
    view
      ? addDays(day, direction * (view === 1 ? 7 : 1))
      : addDays(first, direction > 0 ? 32 : -1).slice(0, 8) + "01";
  const url = (d: string) => "/calendar?date=" + d + "&view=" + view;
  const focus = days.find((x) => x.local_date === day)?.focus_seconds ?? 0;
  return (
    <div className="stack">
      <div className="split">
        <h1>{t("التقويم", "Calendar")}</h1>
        <div className="segmented">
          {[t("شهر", "Month"), t("أسبوع", "Week"), t("يوم", "Day")].map(
            (label, i) => (
              <button
                key={label}
                aria-pressed={i === view}
                className={i === view ? "primary" : "quiet"}
                onClick={() => setView(i)}
              >
                {label}
              </button>
            ),
          )}
        </div>
      </div>
      <section className="panel">
        <div className="panel-title">
          <h2>{format(day, { month: "long", year: "numeric" })}</h2>
          <div className="segmented">
            <Link
              className="quiet icon-btn"
              href={url(jump(-1))}
              aria-label={t("السابق", "Previous")}
            >
              <ChevronLeft />
            </Link>
            <Link className="secondary" href={url(today)}>
              {t("اليوم", "Today")}
            </Link>
            <Link
              className="quiet icon-btn"
              href={url(jump(1))}
              aria-label={t("التالي", "Next")}
            >
              <ChevronRight />
            </Link>
          </div>
        </div>
        {view < 2 && (
          <div className="month-grid">
            {dates.slice(0, 7).map((d) => (
              <strong key={d}>{format(d, { weekday: "short" })}</strong>
            ))}
            {dates.map((d) => {
              const count = rows.filter((x) => x.due_date === d).length;
              const seconds =
                days.find((x) => x.local_date === d)?.focus_seconds ?? 0;
              const label =
                format(d, { dateStyle: "full" }) +
                " · " +
                count +
                t(" مهام", " tasks") +
                " · " +
                duration(seconds, lang);
              return (
                <Link
                  key={d}
                  href={url(d)}
                  scroll={false}
                  title={label}
                  aria-label={label}
                  className={
                    d === day
                      ? "picked"
                      : d === today
                        ? "current"
                        : d.slice(0, 7) !== day.slice(0, 7)
                          ? "adjacent"
                          : ""
                  }
                >
                  {Number(d.slice(8))}
                  {!!count && (
                    <span>
                      {count}
                      <em> {t("مهام", count === 1 ? "task" : "tasks")}</em>
                    </span>
                  )}
                  {seconds > 0 && <small>{duration(seconds, lang)}</small>}
                </Link>
              );
            })}
          </div>
        )}
        <p className="calendar-summary">
          {format(day, { dateStyle: "full" })}
          {authenticated &&
            " · " + duration(focus, lang) + t(" تركيز", " focused")}
        </p>
      </section>
      <Planner view="day" tasks={tasks} today={today} date={day} lang={lang} />
    </div>
  );
}
