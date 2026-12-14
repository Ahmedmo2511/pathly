"use client";
import { useState } from "react";
import { type Locale, words } from "@/shared/locale";
import { duration } from "./duration";
export function Bars({
  days,
  lang,
  goal,
}: {
  days: { date: string; focusSeconds: number }[];
  lang: Locale;
  goal: number;
}) {
  const [selected, select] = useState("");
  const max = Math.max(goal, ...days.map((d) => d.focusSeconds), 1);
  const empty = !days.some((day) => day.focusSeconds > 0);
  return (
    <div
      className="bars"
      data-empty={empty}
      role="group"
      aria-label={words(lang, "وقت التركيز اليومي", "Daily focus time")}
    >
      {empty && (
        <p className="empty-chart">
          {words(
            lang,
            "ستظهر جلساتك هنا.",
            "Your first focus session will appear here.",
          )}
        </p>
      )}
      {days.map(({ date, focusSeconds }) => {
        const name = new Intl.DateTimeFormat(lang, {
          weekday: "short",
          timeZone: "UTC",
        }).format(new Date(date));
        const label = date + " · " + duration(focusSeconds, lang);
        return (
          <button
            key={date}
            aria-label={label}
            onFocus={() => select(date)}
            onBlur={() => select("")}
            onPointerEnter={() => select(date)}
            onPointerLeave={() => select("")}
            onClick={() => select(date)}
          >
            {selected === date && (
              <span className="bar-tip">{duration(focusSeconds, lang)}</span>
            )}
            <span className="bar-track">
              <span style={{ height: (100 * focusSeconds) / max + "%" }} />
            </span>
            {name}
          </button>
        );
      })}
    </div>
  );
}
export function Ring({ percent }: { percent: number }) {
  const value = Math.min(100, Math.max(0, Math.floor(percent)));
  return (
    <div className="goal-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="var(--soft)"
          strokeWidth="10"
        />
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="10"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - value}
        />
      </svg>
      {value}%
    </div>
  );
}
