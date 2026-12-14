"use client";
import Link from "next/link";
import { useActionState } from "react";
import { words, type Locale } from "@/shared/locale";
import { requestReset, resetPassword } from "./recovery-actions";
export function Recovery({ lang, code }: { lang: Locale; code?: string }) {
  const reset = code !== undefined;
  const [status, action, pending] = useActionState(
    reset ? resetPassword : requestReset,
    "",
  );
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <section className="auth-content stack">
      <h1>
        {reset
          ? t("كلمة مرور جديدة", "Set a new password")
          : t("استعادة كلمة المرور", "Forgot password?")}
      </h1>
      {status === "sent" ? (
        <p role="status">
          {t(
            "إن وُجد حساب، افتح رابط الاستعادة من نفس المتصفح.",
            "If an account exists, open the recovery link in this browser.",
          )}
        </p>
      ) : (
        <form action={action} className="fields">
          {reset ? (
            <>
              <input type="hidden" name="code" value={code} />
              <label>
                {t("كلمة مرور جديدة", "New password")}
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={256}
                  required
                />
              </label>
              <label>
                {t("تأكيد كلمة المرور", "Confirm password")}
                <input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
            </>
          ) : (
            <label>
              {t("البريد الإلكتروني", "Email address")}
              <input name="email" type="email" autoComplete="email" required />
            </label>
          )}
          {status && (
            <p role="alert" className="notice">
              {status === "invalid"
                ? t(
                    "تحقق من تطابق الكلمتين",
                    "Enter matching passwords of at least eight characters.",
                  )
                : t(
                    "تعذر إكمال الطلب. حاول مجدداً.",
                    "Couldn’t complete your request. Try again or request a fresh link.",
                  )}
            </p>
          )}
          <button className="primary" disabled={pending}>
            {pending
              ? t("انتظر…", "Please wait…")
              : reset
                ? t("حفظ", "Save password")
                : t("إرسال الرابط", "Send reset link")}
          </button>
        </form>
      )}
      <Link
        href={reset ? "/sign-in?mode=forgot" : "/sign-in"}
        className="card-link"
      >
        {reset
          ? t("رابط جديد", "Request a new link")
          : t("العودة لتسجيل الدخول", "Back to sign in")}
      </Link>
    </section>
  );
}
