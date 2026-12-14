"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Pause,
  Play,
  Square,
  Timer,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  ChevronDown,
  ListChecks,
  RotateCcw,
} from "lucide-react";
import {
  elapsedSeconds,
  formatClock,
  guestElapsedSeconds,
  FREE_CAP_SECONDS,
} from "./rules";
import { useFocus } from "./focus-provider";
import { type Locale, words } from "@/shared/locale";
import { Modal } from "@/shared/modal";
import { usePreference } from "@/shared/preference";
import { useLocalTasks } from "@/modules/planner/local";
import type { Task } from "@/modules/planner/rules";
import { Ambience, FocusOptions } from "./preferences";

export function FocusTimer({
  lang,
  variant = "mini",
  tasks = [],
}: {
  lang: Locale;
  variant?: "mini" | "hero" | "full";
  tasks?: Task[];
}) {
  const {
    authenticated,
    session,
    guestTimer,
    receivedAtMs,
    preset,
    setPreset,
    busy,
    message,
    start,
    startBreak,
    act,
  } = useFocus();
  const [now, setNow] = useState(() => Date.now()),
    [settings, openSettings] = useState(false),
    [expanded, expand] = useState(false);
  const [selection, select] = useState("");
  const local = useLocalTasks(!authenticated);
  const options = (authenticated ? tasks : local).filter(
    (x) => x.state === "open",
  );
  const chosen = options.find((x) => x.id === selection);
  const [count] = usePreference("cycle", "0"),
    [interval] = usePreference("interval", "4");
  const [scene] = usePreference("scene", "lake"),
    [short] = usePreference("short", "5"),
    [long] = usePreference("long", "15");
  const [rest, changeRest] = useState<"" | "short" | "long">("");
  const t = (ar: string, en: string) => words(lang, ar, en),
    active = session ?? guestTimer,
    running = active?.state === "active";
  const full = variant === "full",
    mini = variant === "mini";
  const breakTime = rest === "short" ? +short : +long;
  const target = active
    ? active.targetSeconds
    : rest
      ? breakTime * 60
      : preset === "free"
        ? null
        : +preset * 60;
  const elapsed = session
    ? elapsedSeconds(session, receivedAtMs, now)
    : guestTimer
      ? guestElapsedSeconds(guestTimer, now)
      : 0;
  const clock = formatClock(target === null ? elapsed : target - elapsed);
  const title =
    session?.taskTitle ??
    session?.skillTitle ??
    session?.roomName ??
    guestTimer?.label;
  const isBreak = active ? guestTimer?.isBreak : rest;
  const mode = isBreak
    ? t("استراحة", "Break")
    : target === null
      ? t("مؤقّت تصاعدي", "Stopwatch")
      : t("جلسة تركيز", "Focus session");
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (!expanded) return;
    const exit = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !settings) expand(false);
    };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [expanded, settings]);
  function toggle() {
    if (busy) return;
    if (active) return void act(running ? "pause" : "resume");
    if (rest) {
      startBreak(breakTime);
      changeRest("");
      return;
    }
    void start(
      chosen
        ? {
            ...(authenticated
              ? {
                  taskId: chosen.id,
                  ...(chosen.skill_id ? { skillId: chosen.skill_id } : {}),
                }
              : {}),
            label: chosen.title,
          }
        : undefined,
    );
  }
  const label = active
    ? running
      ? t("إيقاف مؤقت", "Pause")
      : t("متابعة", "Resume")
    : isBreak
      ? t("ابدأ الاستراحة", "Start break")
      : t("ابدأ التركيز", "Start focus");
  const note =
    guestTimer && !guestTimer.isBreak
      ? authenticated
        ? t(
            "مؤقّت محلي، لا يُحتسب في الإحصائيات",
            "Finishing local timer (not saved to stats)",
          )
        : t("مؤقّت محلي", "Local timer — sign up to save stats")
      : session
        ? t("يُحتسب الوقت أثناء الاتصال", "Counts while open & connected")
        : null;
  const display = (
    <span
      role={active ? "timer" : undefined}
      className={clock.length > 5 ? "clock-face long" : "clock-face"}
      dir="ltr"
    >
      {clock}
    </span>
  );
  const controls = (
    <div className="clock-buttons">
      <button
        type="button"
        className="primary"
        disabled={busy}
        aria-label={
          !authenticated &&
          !active &&
          !rest &&
          variant === "hero" &&
          preset === "25"
            ? t("ابدأ بومودورو", "Start a Pomodoro")
            : label
        }
        onClick={toggle}
      >
        {running ? (
          <Pause size={17} fill="currentColor" />
        ) : (
          <Play size={17} fill="currentColor" />
        )}
        {label}
      </button>
      {active ? (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          aria-label={t("إنهاء", "Stop")}
          title={t("إنهاء", "Stop")}
          onClick={() => void act("stop")}
        >
          <Square size={16} fill="currentColor" />
        </button>
      ) : (
        <>
          <button
            type="button"
            className="secondary"
            aria-label={t("إعدادات المؤقّت", "Timer settings")}
            title={t("إعدادات المؤقّت", "Timer settings")}
            onClick={() => openSettings(true)}
          >
            <SlidersHorizontal size={19} />
          </button>
          {(preset !== "25" || rest) && (
            <button
              className="secondary"
              aria-label={t("إعادة ضبط", "Reset")}
              onClick={() => {
                setPreset("25");
                changeRest("");
              }}
            >
              <RotateCcw size={17} />
            </button>
          )}
        </>
      )}
    </div>
  );
  const status = message && (
    <p className="focus-status" role="status">
      {message}
    </p>
  );
  if (mini)
    return (
      <>
        {active && (
          <div className="mini-clock">
            <Link href="/focus">
              <Timer size={18} />
              {display}
            </Link>
            {controls}
            {note && <small>{note}</small>}
          </div>
        )}
        {status}
      </>
    );
  const task = active ? (
    title && <bdi className="selected-task">{title}</bdi>
  ) : options.length ? (
    <label className="task-picker">
      <ListChecks size={18} />
      <select
        aria-label={t("مهمة التركيز", "Focus task")}
        value={chosen?.id ?? ""}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">{t("اختر مهمة", "Choose a task")}</option>
        {options.map((task) => (
          <option value={task.id} key={task.id}>
            {task.title}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  ) : null;
  return (
    <>
      <section
        className={
          (full ? "focus-stage" : "focus-hero") + (expanded ? " expanded" : "")
        }
        data-scene={scene}
        aria-label={mode}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === " " && e.target === e.currentTarget) {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <div className="landscape" aria-hidden="true" />
        {full ? (
          <button
            type="button"
            className="expand"
            aria-label={t("تبديل وضع التركيز", "Toggle focus mode")}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        ) : (
          <Link
            href="/focus"
            className="expand"
            aria-label={t("فتح المؤقّت", "Open timer")}
          >
            <Maximize2 size={18} />
          </Link>
        )}
        {full && !active && (
          <div className="mode-tabs">
            {[
              t("بومودورو", "Pomodoro"),
              t("استراحة قصيرة", "Short break"),
              t("استراحة طويلة", "Long break"),
              t("تصاعدي", "Stopwatch"),
            ].map((name, i) => (
              <button
                key={name}
                aria-pressed={
                  i ===
                  (rest === "short"
                    ? 1
                    : rest === "long"
                      ? 2
                      : preset === "free"
                        ? 3
                        : 0)
                }
                onClick={() => {
                  changeRest(i === 1 ? "short" : i === 2 ? "long" : "");
                  if (i === 3) setPreset("free");
                  if (!i && preset === "free") setPreset("25");
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <div className="dial">
          {full && (
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle
                cx="50"
                cy="50"
                r="48"
                fill="none"
                stroke="var(--line-strong)"
                strokeWidth="1.8"
              />
              <circle
                cx="50"
                cy="50"
                r="48"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={
                  target
                    ? (elapsed / target) * 100
                    : 100 - (elapsed / FREE_CAP_SECONDS) * 100
                }
              />
            </svg>
          )}
          <div className="clock-label">
            <Timer size={18} />
            {mode}
          </div>
          {display}
          {full && !isBreak && target !== null && (
            <small className="cycle-label">
              {t("جلسة", "Session")} {(+count % +interval) + 1} / {interval}
            </small>
          )}
          {!isBreak && task}
        </div>
        {controls}
        {note && <small className="timer-caption">{note}</small>}
        {full && <Ambience lang={lang} />}
        <span aria-live="polite" className="sr-only">
          {active
            ? running
              ? t("قيد التشغيل", "Timer running")
              : t("متوقف مؤقتاً", "Timer paused")
            : ""}
        </span>
      </section>
      {status}
      {settings && (
        <Modal
          title={t("إعدادات المؤقّت", "Timer settings")}
          close={() => openSettings(false)}
          closeLabel={t("إغلاق", "Close")}
        >
          <FocusOptions lang={lang} />
          <button
            className="primary done-btn"
            onClick={() => openSettings(false)}
          >
            {t("تم", "Done")}
          </button>
        </Modal>
      )}
    </>
  );
}
