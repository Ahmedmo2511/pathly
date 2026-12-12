"use client";

import { useEffect, useState } from "react";
import { Pause, Play, Square, Timer } from "lucide-react";
import {
  elapsedSeconds,
  formatClock,
  guestElapsedSeconds,
  guestRemainingSeconds,
  PRESETS,
  remainingSeconds,
} from "./rules";
import { type FocusPreset, useFocus } from "./focus-provider";
import { type Locale, words } from "@/shared/locale";

export function FocusTimer({ lang }: { lang: Locale }) {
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
    act,
  } = useFocus();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const t = (ar: string, en: string) => words(lang, ar, en);

  const activeState = session?.state ?? guestTimer?.state ?? null;
  const isRunning = activeState === "active";

  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  const effectiveNow = Math.max(nowMs, receivedAtMs);

  let clockText: string | null = null;
  let contextLabel: string | null = null;
  if (session) {
    clockText =
      session.mode === "countdown"
        ? formatClock(remainingSeconds(session, receivedAtMs, effectiveNow))
        : formatClock(elapsedSeconds(session, receivedAtMs, effectiveNow));
    contextLabel =
      session.taskTitle ?? session.skillTitle ?? session.roomName ?? null;
  } else if (guestTimer) {
    clockText =
      guestTimer.mode === "countdown"
        ? formatClock(guestRemainingSeconds(guestTimer, nowMs))
        : formatClock(guestElapsedSeconds(guestTimer, nowMs));
    contextLabel = guestTimer.label;
  }

  return (
    <div className="focus-bar">
      {!clockText ? (
        <div className="focus-idle">
          <select
            aria-label={t("مدة الجلسة", "Session length")}
            value={preset}
            disabled={busy}
            onChange={(e) => setPreset(e.target.value as FocusPreset)}
          >
            {PRESETS.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {minutes} {t("دقيقة", "min")}
              </option>
            ))}
            <option value="free">{t("تركيز حر", "Free focus")}</option>
          </select>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void start()}
          >
            <Timer size={16} />
            {t("ابدأ التركيز", "Start focus")}
          </button>
        </div>
      ) : (
        <div className="focus-live">
          <span className="timer-clock" role="timer" dir="ltr">
            {clockText}
          </span>
          {contextLabel && (
            <span className="timer-context" title={contextLabel}>
              <bdi>{contextLabel}</bdi>
            </span>
          )}
          <div className="focus-actions">
            {isRunning ? (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void act("pause")}
                aria-label={t("إيقاف مؤقت", "Pause")}
                title={t("إيقاف مؤقت", "Pause")}
              >
                <Pause size={16} />
                <span>{t("إيقاف مؤقت", "Pause")}</span>
              </button>
            ) : (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void act("resume")}
                aria-label={t("متابعة", "Resume")}
                title={t("متابعة", "Resume")}
              >
                <Play size={16} />
                <span>{t("متابعة", "Resume")}</span>
              </button>
            )}
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void act("stop")}
              aria-label={t("إنهاء", "Stop")}
              title={t("إنهاء", "Stop")}
            >
              <Square size={16} />
              <span>{t("إنهاء", "Stop")}</span>
            </button>
          </div>
          <span className="timer-note">
            {session
              ? t(
                  "يُحتسب الوقت ما دامت الصفحة مفتوحة ومتصلة",
                  "Counts while open & connected",
                )
              : authenticated
                ? t(
                    "إكمال المؤقّت المحلي (لا يُحتسب في الإحصائيات)",
                    "Finishing local timer (not saved to stats)",
                  )
                : t(
                    "مؤقّت محلي — أنشئ حساباً لحفظ إحصائياتك",
                    "Local timer — sign up to save stats",
                  )}
          </span>
        </div>
      )}
      {message && (
        <span className="focus-status" role="status" aria-live="polite">
          {message}
        </span>
      )}
    </div>
  );
}
