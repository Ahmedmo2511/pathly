"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  HEARTBEAT_MS,
  parseGuestTimer,
  pauseGuestTimer,
  remainingSeconds,
  resumeGuestTimer,
  startGuestTimer,
  type FocusMode,
  type FocusView,
  type GuestTimer,
} from "./rules";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

export type FocusPreset = "25" | "50" | "60" | "90" | "free";
const PRESET_KEY = "pathly-focus-preset";
const PRESET_EVENT = "pathly-preset-change";
const VALID_PRESETS = new Set<string>(["25", "50", "60", "90", "free"]);

const GUEST_TIMER_KEY = "pathly-guest-timer";
const GUEST_TIMER_EVENT = "pathly-guest-timer-change";

function subscribePreset(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PRESET_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PRESET_EVENT, callback);
  };
}

function readPresetSnapshot(): FocusPreset {
  try {
    const saved = window.localStorage.getItem(PRESET_KEY);
    if (saved && VALID_PRESETS.has(saved)) return saved as FocusPreset;
  } catch {
    /* ignore storage errors */
  }
  return "25";
}

const serverPresetSnapshot = (): FocusPreset => "25";

let cachedGuestRaw: string | null | undefined;
let cachedGuestVal: GuestTimer | null = null;

function subscribeGuestTimer(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(GUEST_TIMER_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(GUEST_TIMER_EVENT, callback);
  };
}

function readGuestTimerSnapshot(): GuestTimer | null {
  try {
    const raw = window.localStorage.getItem(GUEST_TIMER_KEY);
    if (raw !== cachedGuestRaw) {
      cachedGuestRaw = raw;
      cachedGuestVal = parseGuestTimer(raw);
    }
    return cachedGuestVal;
  } catch {
    return null;
  }
}

const serverGuestTimerSnapshot = (): GuestTimer | null => null;

function writeGuestTimer(timer: GuestTimer | null) {
  try {
    if (timer) {
      window.localStorage.setItem(GUEST_TIMER_KEY, JSON.stringify(timer));
    } else {
      window.localStorage.removeItem(GUEST_TIMER_KEY);
    }
    window.dispatchEvent(new Event(GUEST_TIMER_EVENT));
  } catch {
    /* ignore storage errors */
  }
}

export type StartFocusTarget = {
  taskId?: string;
  skillId?: string;
  roomId?: string;
  label?: string;
  mode?: FocusMode;
  targetSeconds?: number;
};

type FocusContextValue = {
  authenticated: boolean;
  session: FocusView | null;
  guestTimer: GuestTimer | null;
  receivedAtMs: number;
  preset: FocusPreset;
  setPreset: (value: FocusPreset) => void;
  busy: boolean;
  message: string;
  start: (target?: StartFocusTarget) => Promise<void>;
  act: (action: "pause" | "resume" | "stop") => Promise<void>;
  syncActive: () => Promise<FocusView | null>;
};

const FocusContext = createContext<FocusContextValue | null>(null);

export function useFocus() {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error("useFocus must be used inside FocusProvider");
  return ctx;
}

export function FocusProvider({
  authenticated,
  initial,
  lang,
  children,
}: {
  authenticated: boolean;
  initial: FocusView | null;
  lang: Locale;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [session, setSession] = useState<FocusView | null>(initial);
  const [receivedAtMs, setReceivedAtMs] = useState<number>(() => Date.now());
  const preset = useSyncExternalStore(
    subscribePreset,
    readPresetSnapshot,
    serverPresetSnapshot,
  );
  const storedGuestTimer = useSyncExternalStore(
    subscribeGuestTimer,
    readGuestTimerSnapshot,
    serverGuestTimerSnapshot,
  );
  const guestTimer = !session ? storedGuestTimer : null;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const sessionRef = useRef(session);
  const guestRef = useRef(guestTimer);

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    sessionRef.current = session;
    guestRef.current = guestTimer;
  }, [session, guestTimer]);

  const t = useCallback((ar: string, en: string) => words(lang, ar, en), [lang]);

  const setPreset = useCallback((value: FocusPreset) => {
    try {
      window.localStorage.setItem(PRESET_KEY, value);
      window.dispatchEvent(new Event(PRESET_EVENT));
    } catch {
      /* ignore */
    }
  }, []);

  const applyView = useCallback(
    (next: FocusView | null, silent = false) => {
      if (!next) {
        if (sessionRef.current && !silent) {
          setMessage(
            t(
              "انتهت جلسة التركيز وتم تحديث وقتك.",
              "Focus session ended and your time was updated.",
            ),
          );
          router.refresh();
        }
        setSession(null);
        setReceivedAtMs(Date.now());
        return;
      }

      if (next.state === "completed" || next.state === "interrupted") {
        setSession(null);
        setReceivedAtMs(Date.now());
        if (!silent) {
          setMessage(
            next.state === "completed"
              ? t(
                  "انتهت جلسة التركيز وحُفظ وقتك.",
                  "Focus session completed and time saved.",
                )
              : t(
                  "انقطعت الجلسة؛ حُفظ الوقت حتى آخر نبضة.",
                  "Session interrupted; credited through last heartbeat.",
                ),
          );
        }
        router.refresh();
        return;
      }

      setSession(next);
      setReceivedAtMs(Date.now());
    },
    [router, t],
  );

  const syncActive = useCallback(async (): Promise<FocusView | null> => {
    if (!authenticated) return null;
    try {
      const response = await fetch("/api/v1/sessions/active", {
        cache: "no-store",
      });
      if (!response.ok) return null;
      const json = (await response.json()) as { data: FocusView | null };
      applyView(json.data);
      return json.data;
    } catch {
      return null;
    }
  }, [authenticated, applyView]);

  useEffect(() => {
    if (!authenticated) return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && sessionRef.current) {
        void syncActive();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [authenticated, syncActive]);

  useEffect(() => {
    if (!authenticated || !session || session.state !== "active") return;

    const sendHeartbeat = async () => {
      try {
        const view = (await mutate(
          "sessions/" + session.id + "/heartbeat",
          "POST",
          {},
        )) as FocusView;
        applyView(view);
      } catch {
        /* next tick or visibility change will reconcile */
      }
    };

    const intervalId = window.setInterval(() => {
      void sendHeartbeat();
    }, HEARTBEAT_MS);

    let targetTimer: number | undefined;
    if (session.targetSeconds !== null) {
      const remMs =
        remainingSeconds(session, receivedAtMs, Date.now()) * 1000 + 250;
      targetTimer = window.setTimeout(() => {
        void sendHeartbeat();
      }, Math.max(250, remMs));
    }

    return () => {
      window.clearInterval(intervalId);
      if (targetTimer !== undefined) window.clearTimeout(targetTimer);
    };
  }, [authenticated, session, receivedAtMs, applyView]);

  useEffect(() => {
    if (!guestTimer || guestTimer.state !== "active" || guestTimer.deadlineMs === null) {
      return;
    }
    const remainingMs = Math.max(0, guestTimer.deadlineMs - Date.now());
    const id = window.setTimeout(() => {
      writeGuestTimer(null);
      setMessage(
        t(
          "انتهت جلسة البومودورو.",
          "Pomodoro finished. Create an account anytime to save your study stats.",
        ),
      );
    }, remainingMs);
    return () => window.clearTimeout(id);
  }, [guestTimer, t]);

  const start = useCallback(
    async (target?: StartFocusTarget) => {
      if (busy) return;
      if (guestRef.current) {
        setMessage(
          t(
            "لديك جلسة تركيز مفتوحة بالفعل.",
            "You already have an active focus session.",
          ),
        );
        return;
      }

      const mode: FocusMode =
        target?.mode ?? (preset === "free" ? "free" : "countdown");
      const targetSeconds =
        mode === "countdown"
          ? (target?.targetSeconds ??
            (preset === "free" ? 1500 : Number(preset) * 60))
          : null;

      if (!authenticated) {
        setMessage("");
        const nextGuest = startGuestTimer(
          mode,
          targetSeconds,
          target?.label ?? null,
          Date.now(),
        );
        writeGuestTimer(nextGuest);
        return;
      }

      setBusy(true);
      setMessage("");
      const key = crypto.randomUUID();
      const payload =
        mode === "free"
          ? {
              mode: "free",
              ...(target?.taskId ? { taskId: target.taskId } : {}),
              ...(target?.skillId ? { skillId: target.skillId } : {}),
              ...(target?.roomId ? { roomId: target.roomId } : {}),
            }
          : {
              mode: "countdown",
              targetSeconds,
              ...(target?.taskId ? { taskId: target.taskId } : {}),
              ...(target?.skillId ? { skillId: target.skillId } : {}),
              ...(target?.roomId ? { roomId: target.roomId } : {}),
            };
      try {
        const view = (await mutate("sessions", "POST", payload, key)) as FocusView;
        applyView(view, true);
      } catch (err) {
        if (err instanceof Error && err.message === "409") {
          await syncActive();
          setMessage(
            t(
              "لديك جلسة تركيز مفتوحة بالفعل.",
              "You already have an active focus session.",
            ),
          );
        } else {
          setMessage(
            t("تعذّر بدء جلسة التركيز.", "Could not start focus session."),
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [authenticated, busy, preset, applyView, syncActive, t],
  );

  const act = useCallback(
    async (action: "pause" | "resume" | "stop") => {
      const currentGuest = guestRef.current;
      if (!sessionRef.current && currentGuest) {
        setMessage("");
        const now = Date.now();
        if (action === "pause") {
          writeGuestTimer(pauseGuestTimer(currentGuest, now));
        } else if (action === "resume") {
          const resumed = resumeGuestTimer(currentGuest, now);
          if (resumed) {
            writeGuestTimer(resumed);
          } else {
            writeGuestTimer(null);
            setMessage(
              t("انتهت جلسة البومودورو.", "Pomodoro finished."),
            );
          }
        } else {
          writeGuestTimer(null);
          setMessage(
            t(
              "تم إنهاء المؤقّت المحلي.",
              "Local timer ended.",
            ),
          );
        }
        return;
      }

      const current = sessionRef.current;
      if (!current || busy) return;
      setBusy(true);
      setMessage("");
      try {
        const view = (await mutate(
          "sessions/" + current.id + "/actions",
          "POST",
          { action, expectedRevision: current.revision },
        )) as FocusView;
        applyView(view);
      } catch (err) {
        if (err instanceof Error && err.message === "409") {
          await syncActive();
          setMessage(
            t(
              "تحدّثت الجلسة. راجع الحالة الحالية.",
              "Session updated. Showing latest state.",
            ),
          );
          router.refresh();
        } else {
          setMessage(
            t("تعذّر تحديث جلسة التركيز.", "Could not update focus session."),
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, applyView, syncActive, router, t],
  );

  return (
    <FocusContext.Provider
      value={{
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
        syncActive,
      }}
    >
      {children}
    </FocusContext.Provider>
  );
}
