"use client";
import { useState } from "react";
import { CalendarRange, Target } from "lucide-react";
import { type Locale, words } from "@/shared/locale";
import { duration } from "./duration";
import { Ring } from "./visuals";
import { usePreference } from "@/shared/preference";
import { addDays } from "@/modules/planner/rules";

type Summary = {
  days: { date: string; focusSeconds: number }[];
  totalSeconds: number;
  from: string;
  to: string;
};
export function RangeSummary({
  today,
  lang,
  weekSeconds,
  userId,
}: {
  today: string;
  lang: Locale;
  weekSeconds: number;
  userId: string;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  const [from, setFrom] = useState(today.slice(0, 8) + "01"),
    [to, setTo] = useState(today);
  const [period, update] = useState<Summary | null>(null),
    [busy, pending] = useState(false),
    [error, fail] = useState(false);
  const [goal, save] = usePreference("week-" + userId, "");
  async function load() {
    pending(true);
    fail(false);
    update(null);
    try {
      const response = await fetch(
        "/api/v1/analytics?" + new URLSearchParams({ from, to }),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error("Unavailable");
      update((await response.json()).data);
    } catch {
      fail(true);
    } finally {
      pending(false);
    }
  }
  const best = period?.days.reduce(
    (a, b) => (a.focusSeconds >= b.focusSeconds ? a : b),
    { date: "", focusSeconds: 0 },
  );
  return (
    <div className="analytics-two-col">
      <section className="panel stack">
        <h2>
          <CalendarRange size={19} />
          {t("فترة مخصصة", "Custom range")}
        </h2>
        <form
          className="studio-fields"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <div className="detail-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setFrom(today.slice(0, 8) + "01");
                setTo(today);
              }}
            >
              {t("هذا الشهر", "This month")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setFrom(today.slice(0, 4) + "-01-01");
                setTo(today);
              }}
            >
              {t("هذا العام", "This year")}
            </button>
          </div>
          <div className="personal-inline-grid">
            <label>
              {t("من", "From")}
              <input
                type="date"
                max={today}
                required
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              {t("إلى", "To")}
              <input
                type="date"
                min={from}
                max={
                  from && from.length === 10 && addDays(from, 365) < today
                    ? addDays(from, 365)
                    : today
                }
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>
          <button className="primary" disabled={busy}>
            {t("عرض التحليل", "Show summary")}
          </button>
        </form>
        {error && (
          <p role="alert" className="notice">
            {t(
              "تعذر التحميل. حاول مجدداً.",
              "Couldn’t load this range. Try again.",
            )}
          </p>
        )}
        {period && (
          <div role="status">
            <small>
              {period.from} – {period.to}
            </small>
            <h3>{duration(period.totalSeconds, lang)}</h3>
            {best && best.focusSeconds > 0 ? (
              <p>
                {t("أفضل يوم", "Best day")} · {best.date} ·{" "}
                {duration(best.focusSeconds, lang)}
              </p>
            ) : (
              <p>
                {t(
                  "لا يوجد وقت تركيز في هذه الفترة.",
                  "No focus time in this range.",
                )}
              </p>
            )}
          </div>
        )}
      </section>
      <section className="panel stack">
        <h2>
          <Target size={19} />
          {t("هدف ٧ أيام", "Seven-day goal")}
        </h2>
        <div className="split">
          <div>
            <strong>
              {duration(weekSeconds, lang)}
              {goal && " / " + duration(Number(goal) * 3600, lang)}
            </strong>
            <p className="personal-hint">
              {t(
                "آخر ٧ أيام. محفوظ في هذا المتصفح فقط.",
                "Last 7 days. Goal saved in this browser.",
              )}
            </p>
          </div>
          {Number(goal) > 0 && (
            <Ring percent={(100 * weekSeconds) / (Number(goal) * 3600)} />
          )}
        </div>
        <form
          className="studio-fields"
          onSubmit={(e) => {
            e.preventDefault();
            save(String(new FormData(e.currentTarget).get("hours")));
          }}
        >
          <label>
            {t("ساعات التركيز", "Focus hours")}
            <input
              type="number"
              name="hours"
              min={0.5}
              max={168}
              step={0.5}
              key={goal}
              defaultValue={goal}
              required
            />
          </label>
          <button className="secondary">
            {t("حفظ الهدف", "Set seven-day goal")}
          </button>
        </form>
      </section>
    </div>
  );
}
