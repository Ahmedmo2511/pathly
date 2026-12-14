"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
} from "lucide-react";
import { authenticate } from "@/modules/identity/actions";
import { type Locale, words } from "@/shared/locale";
export function AuthForm({
  lang,
  expired,
  initialMode = "signin",
  nextPath = "/",
}: {
  lang: Locale;
  expired: boolean;
  initialMode?: "signin" | "signup";
  nextPath?: string;
}) {
  const [mode, modeSet] = useState<"signin" | "signup">(initialMode);
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <section className="auth-content">
      <span className="section-mark">
        <span />
        {t("مساحة التعلّم", "Learning workspace")}
      </span>
      <h1>
        {mode === "signin"
          ? t("أهلاً بعودتك", "Welcome back")
          : t("ابدأ رحلتك", "Create your account")}
      </h1>
      <p className="intro">
        {t(
          "خطّط ليومك وتابع تقدّمك في مسار هندسة البيانات.",
          mode === "signin"
            ? "Ready for another productive day?"
            : "Save your progress and study with friends.",
        )}
      </p>
      <div className="tabs" aria-label={t("نوع الحساب", "Account access")}>
        <button
          aria-pressed={mode === "signin"}
          onClick={() => modeSet("signin")}
        >
          {t("تسجيل الدخول", "Sign in")}
        </button>
        <button
          aria-pressed={mode === "signup"}
          onClick={() => modeSet("signup")}
        >
          {t("إنشاء حساب", "Create account")}
        </button>
      </div>
      {expired && (
        <p role="alert">
          {t(
            "رابط التأكيد غير صالح. تحقّق من أحدث رسالة في بريدك.",
            "This confirmation link is invalid. Check your latest email.",
          )}
        </p>
      )}
      <Credentials key={mode} mode={mode} lang={lang} nextPath={nextPath} />
    </section>
  );
}
function Credentials({
  mode,
  lang,
  nextPath,
}: {
  mode: "signin" | "signup";
  lang: Locale;
  nextPath: string;
}) {
  const [message, action, pending] = useActionState(authenticate, "");
  const [password, change] = useState("");
  const [confirm, repeat] = useState("");
  const [show, setShow] = useState(false);
  const t = (ar: string, en: string) => words(lang, ar, en);
  const signup = mode === "signup",
    Arrow = lang === "ar" ? ArrowLeft : ArrowRight;
  if (
    signup &&
    message ===
      t(
        "افتح رسالة التأكيد في بريدك لإكمال التسجيل.",
        "Check your inbox for the confirmation link.",
      )
  ) {
    return (
      <div role="status" className="panel stack">
        <Mail size={30} />
        <h2>{t("تحقق من بريدك", "Verify your email")}</h2>
        <p>{message}</p>
      </div>
    );
  }
  return (
    <form
      action={action}
      className="fields"
      onSubmit={(e) => {
        if (signup && (password !== confirm || password.length < 8)) {
          e.preventDefault();
          return;
        }
        const field = e.currentTarget.elements.namedItem(
          "timezone",
        ) as HTMLInputElement;
        field.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      }}
    >
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="timezone" defaultValue="UTC" />
      <input type="hidden" name="next" value={nextPath} />
      {signup && (
        <label>
          {t("اسم العرض", "Display name")}
          <input
            name="display_name"
            required
            maxLength={80}
            autoComplete="nickname"
          />
        </label>
      )}
      <label>
        {t("البريد الإلكتروني", "Email address")}
        <span className="input-icon">
          <Mail size={17} />
          <input
            name="email"
            dir="ltr"
            required
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
          />
        </span>
      </label>
      <div className="password-field">
        <label htmlFor="account-password">{t("كلمة المرور", "Password")}</label>
        <span className="input-icon">
          <KeyRound size={17} />
          <input
            id="account-password"
            value={password}
            onChange={(e) => change(e.target.value)}
            name="password"
            dir="ltr"
            required
            type={show ? "text" : "password"}
            minLength={signup ? 8 : 1}
            maxLength={256}
            autoComplete={signup ? "new-password" : "current-password"}
          />
          <button
            className="show-pass"
            type="button"
            onClick={() => setShow(!show)}
            aria-label={
              show
                ? t("إخفاء كلمة المرور", "Hide password")
                : t("إظهار كلمة المرور", "Show password")
            }
          >
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
      </div>
      {signup ? (
        <>
          <div className="strength">
            <span
              style={{
                width:
                  Math.min(
                    100,
                    password.length * 5 +
                      (/[0-9]/.test(password) ? 10 : 0) +
                      (/[^a-zA-Z0-9]/.test(password) ? 15 : 0),
                  ) + "%",
              }}
            />
          </div>
          <small>
            {t(
              "استخدم ثمانية أحرف على الأقل.",
              "Use at least eight characters.",
            )}
          </small>
          <label>
            {t("تأكيد كلمة المرور", "Confirm password")}
            <input
              name="confirm"
              required
              dir="ltr"
              autoComplete="new-password"
              type={show ? "text" : "password"}
              maxLength={256}
              value={confirm}
              onChange={(e) => repeat(e.target.value)}
              aria-invalid={!!confirm && password !== confirm}
            />
          </label>
          {confirm && password !== confirm && (
            <p role="alert" className="notice">
              {t("كلمتا المرور غير متطابقتين", "Passwords must match.")}
            </p>
          )}
          <label className="terms-check">
            <input required type="checkbox" name="terms" />
            {t("أوافق على", "I agree to the")}
            <Link href="/terms" target="_blank" className="form-link">
              {t("شروط الاستخدام", "Terms of use")}
            </Link>
          </label>
        </>
      ) : (
        <Link href="/sign-in?mode=forgot" className="form-link">
          {t("نسيت كلمة المرور؟", "Forgot password?")}
        </Link>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <button className="primary" disabled={pending}>
        {pending
          ? t("جارٍ المتابعة…", "Please wait…")
          : signup
            ? t("إنشاء حساب", "Create account")
            : t("تسجيل الدخول", "Sign in")}
        <Arrow size={18} />
      </button>
    </form>
  );
}
