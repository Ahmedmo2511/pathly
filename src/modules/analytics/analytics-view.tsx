"use client";

import { Bars } from "./visuals";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  Flame,
  List,
  Grid3X3,
  Route,
  Target,
  Timer,
} from "lucide-react";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import { formatFocusMinutes } from "@/modules/rooms/rules";
import type { PersonalAnalytics } from "./server";

const GOAL_PRESETS_MIN = [15, 25, 45, 60, 90, 120] as const;

export function AnalyticsView({
  analytics,
  lang,
}: {
  analytics: PersonalAnalytics;
  lang: Locale;
}) {
  const router = useRouter();
  const t = (ar: string, en: string) => words(lang, ar, en);

  const [range, setRange] = useState<"day" | "week" | "month">("week");
  const [heatmapMode, setHeatmapMode] = useState<"grid" | "list">("grid");
  const [goalMinutes, setGoalMinutes] = useState<number>(
    Math.round(analytics.dailyGoalSeconds / 60),
  );
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalStatus, setGoalStatus] = useState<string>("");
  const [goalErr, setGoalErr] = useState<string>("");

  const activePeriod =
    range === "day"
      ? analytics.day
      : range === "week"
        ? analytics.week
        : analytics.month;

  const maxDaySeconds = Math.max(
    analytics.dailyGoalSeconds,
    ...activePeriod.days.map((d) => d.focusSeconds),
  );

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    const clamped = Math.round(goalMinutes);
    if (!Number.isInteger(clamped) || clamped < 5 || clamped > 480) {
      setGoalErr(
        t(
          "يجب أن يكون الهدف اليومي بين 5 و 480 دقيقة.",
          "Daily goal must be between 5 and 480 minutes.",
        ),
      );
      return;
    }
    setGoalBusy(true);
    setGoalStatus("");
    setGoalErr("");
    try {
      await mutate("me/goal", "PATCH", {
        dailyGoalSeconds: clamped * 60,
      });
      setGoalStatus(
        t(
          "تم تحديث هدفك اليومي بدءاً من اليوم (مع الحفاظ على دقة السلسلة السابقة).",
          "Daily goal updated from today forward (prior streak history preserved).",
        ),
      );
      router.refresh();
    } catch (err) {
      setGoalErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر حفظ الهدف.", "Could not save daily goal."),
      );
    } finally {
      setGoalBusy(false);
    }
  }

  const deltaMins = Math.round(activePeriod.deltaSeconds / 60);
  const deltaText =
    deltaMins === 0
      ? t("مطابق للفترة السابقة", "Same as previous period")
      : deltaMins > 0
        ? t(
            `+${deltaMins} د مقارنةً بالفترة السابقة`,
            `+${deltaMins}m vs previous period`,
          )
        : t(
            `${deltaMins} د مقارنةً بالفترة السابقة`,
            `${deltaMins}m vs previous period`,
          );

  return (
    <div className="analytics-shell">
      <div className="eyeline">
        <BarChart3 size={16} />
        {t("المنطقة الزمنية:", "Time zone:")}{" "}
        <span dir="ltr">{analytics.timezone}</span>
      </div>
      <h1>{t("التحليلات والأهداف", "Analytics & goals")}</h1>
      <p className="intro">
        {t(
          "متابعة دقيقة لسجل جلسات التركيز، السلسلة اليومية، إنجاز خطة اليوم وتقدّم المهارات.",
          "See when you focus, how often you meet your goals, and which skills you’ve completed.",
        )}
      </p>

      {/* KPI cards */}
      <div className="kpi-grid">
        <article className="panel kpi-card">
          <div className="kpi-label">
            <Timer size={16} />
            <span>{t("تركيز اليوم", "Today's focus")}</span>
          </div>
          <strong className="kpi-value" dir="ltr">
            {formatFocusMinutes(analytics.todaySeconds, lang)}
          </strong>
          <span className="personal-hint">
            {t("الهدف اليومي:", "Daily goal:")}{" "}
            <span dir="ltr">{Math.round(analytics.dailyGoalSeconds / 60)}</span>{" "}
            {t("دقيقة", "min")}
          </span>
        </article>

        <article className="panel kpi-card">
          <div className="kpi-label">
            <Flame size={16} />
            <span>{t("السلسلة الحالية", "Current streak")}</span>
          </div>
          <strong className="kpi-value" dir="ltr">
            {analytics.streak}{" "}
            {t("أيام", analytics.streak === 1 ? "day" : "days")}
          </strong>
          <span className="personal-hint">
            {t(
              "عدم إكمال هدف اليوم لا يكسر السلسلة قبل منتصف الليل.",
              "You have until midnight to reach today’s goal.",
            )}
          </span>
        </article>

        <article className="panel kpi-card">
          <div className="kpi-label">
            <CheckCircle2 size={16} />
            <span>{t("إنجاز خطة اليوم", "Daily plan completion")}</span>
          </div>
          <strong className="kpi-value" dir="ltr">
            {analytics.todayPlan.percent === null
              ? t("لا توجد خطة", "No plan")
              : `${analytics.todayPlan.percent}%`}
          </strong>
          <span className="personal-hint">
            {analytics.todayPlan.scheduled > 0
              ? t(
                  `${analytics.todayPlan.completed} من ${analytics.todayPlan.scheduled} مهام اليوم · ${analytics.completedTasksLast30} مكتملة آخر 30 يوماً`,
                  `${analytics.todayPlan.completed} of ${analytics.todayPlan.scheduled} scheduled today · ${analytics.completedTasksLast30} completed in 30 days`,
                )
              : t(
                  `أضف مهاماً لليوم لقياس نسبة الإنجاز · ${analytics.completedTasksLast30} مكتملة آخر 30 يوماً`,
                  `Add a task to start tracking progress · ${analytics.completedTasksLast30} completed in 30 days`,
                )}
          </span>
        </article>

        <article className="panel kpi-card">
          <div className="kpi-label">
            <Route size={16} />
            <span>{t("تقدّم المسارات الرسمية", "Official track progress")}</span>
          </div>
          {analytics.tracks.length > 0 ? (
            <>
              <strong className="kpi-value" dir="ltr">
                {analytics.tracks[0].percent}%
              </strong>
              <span className="personal-hint">
                {lang === "ar"
                  ? analytics.tracks[0].titleAr
                  : analytics.tracks[0].titleEn}{" "}
                ({analytics.tracks[0].requiredCompleted}/
                {analytics.tracks[0].requiredTotal})
              </span>
            </>
          ) : (
            <strong className="kpi-value">0%</strong>
          )}
        </article>
      </div>

      {/* Period comparison & bar chart */}
      <section className="panel">
        <div className="panel-title">
          <div>
            <h2>{t("مقارنة الفترات", "Focus breakdown")}</h2>
            <p className="personal-hint">
              <span dir="ltr">
                {activePeriod.from} → {activePeriod.to}
              </span>{" "}
              ·{" "}
              <strong dir="ltr">
                {formatFocusMinutes(activePeriod.seconds, lang)}
              </strong>{" "}
              · <span>{deltaText}</span>
            </p>
          </div>
          <div
            className="segmented"
            role="tablist"
            aria-label={t("النطاق الزمني", "Time range")}
          >
            {(["day", "week", "month"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={range === r}
                className={range === r ? "primary" : "quiet"}
                onClick={() => setRange(r)}
              >
                {r === "day"
                  ? t("اليوم", "Day")
                  : r === "week"
                    ? t("7 أيام", "7 days")
                    : t("30 يوماً", "30 days")}
              </button>
            ))}
          </div>
        </div>

        {range === "week" ? (
          <Bars
            days={activePeriod.days}
            goal={analytics.dailyGoalSeconds}
            lang={lang}
          />
        ) : (
          <ul className="week-days analytics-bars">
            {activePeriod.days.map((d) => {
              const mins = Math.floor(d.focusSeconds / 60);
              const pct = Math.min(
                100,
                Math.round((d.focusSeconds / maxDaySeconds) * 100),
              );
              return (
                <li key={d.date}>
                  <span className="week-date" dir="ltr">
                    {d.date.slice(5)}
                  </span>
                  <span className="week-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className="week-min" dir="ltr">
                    {mins} {t("د", "m")}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="analytics-two-col">
        {/* Accessible 91-day Heatmap with list fallback */}
        <section className="panel">
          <div className="panel-title">
            <h2>
              {t(
                "خريطة النشاط (آخر 91 يوماً)",
                "Activity heatmap (last 91 days)",
              )}
            </h2>
            <div className="segmented">
              <button
                type="button"
                className={heatmapMode === "grid" ? "primary" : "quiet"}
                onClick={() => setHeatmapMode("grid")}
              >
                <Grid3X3 size={14} />
                {t("شبكة", "Grid")}
              </button>
              <button
                type="button"
                className={heatmapMode === "list" ? "primary" : "quiet"}
                onClick={() => setHeatmapMode("list")}
              >
                <List size={14} />
                {t("قائمة رقمية", "Numeric list")}
              </button>
            </div>
          </div>

          {heatmapMode === "grid" ? (
            <>
              <div
                className="heatmap-grid"
                role="list"
                aria-label={t(
                  "خريطة نشاط آخر 91 يوماً",
                  "91-day activity heatmap",
                )}
              >
                {analytics.heatmap.map((cell) => {
                  const mins = Math.floor(cell.focusSeconds / 60);
                  const label = `${cell.date}: ${mins} ${t("دقيقة", "min")} (${t("الهدف", "goal")} ${Math.round(cell.goalSeconds / 60)} ${t("د", "m")})`;
                  return (
                    <span
                      key={cell.date}
                      role="listitem"
                      className={`heatmap-cell level-${cell.level}`}
                      title={label}
                      aria-label={label}
                    />
                  );
                })}
              </div>
              <div className="heatmap-legend">
                <span>{t("أقل", "Less")}</span>
                {[0, 1, 2, 3, 4].map((lv) => (
                  <span
                    key={lv}
                    className={`heatmap-cell level-${lv}`}
                    aria-hidden="true"
                  />
                ))}
                <span>{t("أكثر", "More")}</span>
              </div>
            </>
          ) : (
            <ul className="heatmap-list">
              {[...analytics.heatmap]
                .reverse()
                .filter((c) => c.focusSeconds > 0)
                .map((c) => (
                  <li key={c.date} className="banned-row">
                    <span dir="ltr">{c.date}</span>
                    <span className="badge" dir="ltr">
                      {formatFocusMinutes(c.focusSeconds, lang)} /{" "}
                      {Math.round(c.goalSeconds / 60)} {t("د", "m")}
                    </span>
                  </li>
                ))}
              {analytics.heatmap.every((c) => c.focusSeconds === 0) && (
                <li className="empty">
                  {t(
                    "لا توجد جلسات مسجلة في آخر 91 يوماً.",
                    "No focus sessions logged in the last 91 days.",
                  )}
                </li>
              )}
            </ul>
          )}
        </section>

        {/* Configurable Daily Goal + Tracks */}
        <div className="home-side">
          <form
            id="goal"
            className="panel studio-fields"
            onSubmit={handleSaveGoal}
          >
            <h2>
              <Target size={18} />
              {t("الهدف اليومي للسلسلة", "Daily streak goal")}
            </h2>
            <p className="personal-hint">
              {t(
                "تعديل الهدف يُطبَّق من اليوم فصاعداً للحفاظ على دقة السلسلة التاريخية.",
                "Changes start today. Your previous goals stay in your history.",
              )}
            </p>
            <div className="goal-presets">
              {GOAL_PRESETS_MIN.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={goalMinutes === m ? "primary" : "secondary"}
                  onClick={() => setGoalMinutes(m)}
                >
                  {m} {t("د", "m")}
                </button>
              ))}
            </div>
            <label>
              <span>
                {t("دقائق يومياً (5 - 480)", "Minutes per day (5–480)")}
              </span>
              <input
                type="number"
                min={5}
                max={480}
                value={goalMinutes}
                onChange={(e) => setGoalMinutes(Number(e.target.value))}
                dir="ltr"
                required
              />
            </label>
            <button type="submit" className="primary" disabled={goalBusy}>
              {t("حفظ الهدف اليومي", "Save daily goal")}
            </button>
            {goalStatus && <p role="status">{goalStatus}</p>}
            {goalErr && <p role="alert">{goalErr}</p>}
          </form>

          <section className="panel">
            <div className="panel-title">
              <h2>{t("تقدّم المسارات", "Track mastery")}</h2>
              <Link className="quiet" href="/roadmap">
                {t("افتح المسار", "Open roadmap")}
              </Link>
            </div>
            {analytics.tracks.map((tr) => (
              <div key={tr.trackId} className="track-progress-row">
                <div className="track-progress-head">
                  <strong dir="auto">
                    {lang === "ar" ? tr.titleAr : tr.titleEn}
                  </strong>
                  <span dir="ltr">
                    {tr.requiredCompleted} / {tr.requiredTotal} ({tr.percent}%)
                  </span>
                </div>
                <div className="week-bar" aria-hidden="true">
                  <span style={{ width: `${tr.percent}%` }} />
                </div>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
