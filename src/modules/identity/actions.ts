"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { client } from "@/infrastructure/supabase/server";
import { config } from "@/infrastructure/supabase/config";
import { locale, identity } from "./session";
import { safeNextPath } from "./rules";
import { localeCookie, type Locale, words } from "@/shared/locale";

export async function rememberLanguage(value: Locale) {
  if (value !== "en" && value !== "ar") return;
  (await cookies()).set(localeCookie, value, {
    sameSite: "lax",
    path: "/",
    maxAge: 31536000,
    httpOnly: true,
  });
  const session = await identity();
  if (session) {
    await session.db.rpc("update_my_profile", { p_locale: value });
  }
  revalidatePath("/", "layout");
}

export async function authenticate(
  _previous: string,
  form: FormData,
): Promise<string> {
  const lang = await locale();
  const t = (ar: string, en: string) => words(lang, ar, en);
  if (!config())
    return t(
      "لم يتم إعداد الاتصال بقاعدة البيانات بعد.",
      "The Supabase connection still needs to be configured.",
    );
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const name = String(form.get("display_name") ?? "").trim();
  const signingUp = form.get("mode") === "signup";
  if (
    !email ||
    !password ||
    (signingUp && (!name || name.length > 80 || password.length < 8))
  ) {
    return t(
      "راجع بيانات الحساب ثم حاول مجدداً.",
      "Check your account details and try again.",
    );
  }
  const db = await client();
  const result = signingUp
    ? await db.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: name,
            locale: lang,
            timezone: String(form.get("timezone") ?? "UTC"),
          },
        },
      })
    : await db.auth.signInWithPassword({ email, password });
  if (result.error) {
    if (result.error.status === 429)
      return t(
        "تم إجراء محاولات كثيرة. حاول بعد قليل.",
        "Too many attempts. Try again shortly.",
      );
    return signingUp
      ? t(
          "تعذّر إنشاء الحساب. راجع البريد وكلمة المرور.",
          "Could not create this account. Check your email and password.",
        )
      : t(
          "تعذّر تسجيل الدخول. تحقّق من بياناتك وتأكيد بريدك.",
          "Check your email, password, and email confirmation.",
        );
  }
  if (!result.data.session)
    return t(
      "افتح رسالة التأكيد في بريدك لإكمال التسجيل.",
      "Check your inbox for the confirmation link.",
    );
  const { data } = await db
    .from("profiles")
    .select("locale")
    .eq("id", result.data.session.user.id)
    .single();
  await rememberLanguage(data?.locale === "ar" ? "ar" : "en");
  redirect(safeNextPath(form.get("next")));
}

export async function signOut() {
  const session = await identity();
  if (session) {
    const { error } = await session.db.auth.signOut({ scope: "local" });
    if (error) throw error;
  }
  redirect("/sign-in");
}
