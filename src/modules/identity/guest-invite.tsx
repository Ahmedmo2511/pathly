"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { type Locale, words } from "@/shared/locale";

const DISMISS_KEY = "pathly-guest-invite-dismissed";
const DISMISS_EVENT = "pathly-guest-invite-change";

function subscribeDismissed(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(DISMISS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(DISMISS_EVENT, callback);
  };
}

function readDismissedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

const serverDismissedSnapshot = (): boolean => false;

export function GuestInvite({ lang }: { lang: Locale }) {
  const dismissed = useSyncExternalStore(
    subscribeDismissed,
    readDismissedSnapshot,
    serverDismissedSnapshot,
  );
  if (dismissed) return null;

  const t = (ar: string, en: string) => words(lang, ar, en);

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
      window.dispatchEvent(new Event(DISMISS_EVENT));
    } catch {
      /* ignore */
    }
  }

  return (
    <aside className="guest-invite" aria-label={t("حفظ التقدّم", "Save your progress")}>
      <div className="guest-invite-head">
        <p>
          {t(
            "يمكنك الدراسة دون حساب. أنشئ حساباً لحفظ تقدّمك ومتابعة إحصائياتك الدراسية.",
            "You can study without an account. Sign up to save your progress and see your study stats.",
          )}
        </p>
        <button
          type="button"
          className="quiet icon-btn"
          aria-label={t("إغلاق الدعوة", "Dismiss")}
          title={t("إغلاق", "Dismiss")}
          onClick={dismiss}
        >
          <X size={16} />
        </button>
      </div>
      <div className="guest-invite-links">
        <Link className="secondary" href="/sign-in?mode=signup">
          {t("إنشاء حساب", "Create account")}
        </Link>
        <Link className="text-link" href="/sign-in">
          {t("تسجيل الدخول", "Sign in")}
        </Link>
      </div>
    </aside>
  );
}
