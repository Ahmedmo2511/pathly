import Link from "next/link";
import { Shield } from "lucide-react";
import { locale } from "@/modules/identity/session";
import { words } from "@/shared/locale";

export default async function PrivacyPage() {
  const lang = await locale();
  const t = (ar: string, en: string) => words(lang, ar, en);

  return (
    <article className="panel legal-page">
      <div className="eyeline">
        <Shield size={16} />
        {t("الخصوصية وحماية البيانات", "Privacy & data protection")}
      </div>
      <h1>{t("سياسة الخصوصية", "Privacy notice")}</h1>
      <p className="intro">
        {t(
          "توضح هذه الصفحة ما تجمعه منصة Focuzzz، وكيف تعمل إعدادات المشاركة الاختيارية، وتضمينات YouTube، وحقوقك في التصدير والحذف.",
          "This notice explains what Focuzzz stores, how opt-in sharing and YouTube embeds behave, proposed retention windows, and your export and erasure controls.",
        )}
      </p>

      <section>
        <h2>{t("1. ما يبقى خاصاً بك افتراضياً", "1. Private by default")}</h2>
        <p>
          {t(
            "مهامك اليومية، ملاحظاتك الشخصية، خرائطك المخصّصة، ومصادرك المضافة تبقى خاصة بحسابك فقط ولا تُكشف أبداً لأعضاء غرف الدراسة أو رفقاء الدراسة.",
            "Your daily tasks, personal notes, custom forked roadmaps, and private video links remain strictly private to your account and are never shared with study rooms or study buddies.",
          )}
        </p>
        <p>
          {t(
            "تُحفظ مهام الزائر ومؤقّته في هذا المتصفح ولا تُنقل إلى حسابك عند تسجيل الدخول. قد يراها أي شخص يستخدم ملف المتصفح نفسه. يمكنك إزالتها بمسح بيانات الموقع.",
            "Guest tasks and timers stay in this browser. Signing in does not transfer them to your account. Anyone using the same browser profile may see them. Clear site data to remove them.",
          )}
        </p>
      </section>

      <section>
        <h2>
          {t("2. غرف الدراسة ورفقاء الدراسة", "2. Study rooms & buddies")}
        </h2>
        <p>
          {t(
            "يظهر اسم الغرفة وعدد أعضائها للمسجّلين. يرى مشرفو الغرفة اسمك عند طلب الانضمام. داخل الغرفة، يظهر فقط اسم العرض وصورتك (إن رفعتها) وحالة التركيز والوقت المحتسب داخل الغرفة. يمكنك إخفاء نفسك من لوحة الصدارة في أي وقت. بالنسبة لرفقاء الدراسة، تكون مشاركة المهارات والوقت مغلقة افتراضياً ولا تُفعّل إلا بموافقتك الصريحة.",
            "Signed-in learners can see room names and counts. Room moderators see the display names of applicants. Inside the room, only your display name, optional avatar, live studying status, and room-credited time are shown. You can hide your rank at any time. Study buddy sharing starts OFF by default and requires explicit per-buddy opt-in.",
          )}
        </p>
      </section>

      <section>
        <h2>
          {t("3. فيديوهات YouTube المضمّنة", "3. Third-party YouTube embeds")}
        </h2>
        <p>
          {t(
            "لا تستضيف Focuzzz الفيديوهات ولا تعيد تنزيلها. يتم تحميل مشغّل YouTube الرسمي فقط عند النقر على تشغيل الفيديو، ويخضع عندها لسياسات خصوصية YouTube / Google.",
            "Focuzzz does not host or download videos. The official YouTube IFrame Player loads only when you click to play a lesson, at which point YouTube / Google third-party embed policies apply.",
          )}
        </p>
      </section>

      <section>
        <h2>
          {t(
            "4. الاحتفاظ بالبيانات والتصدير والحذف",
            "4. Retention, export & deletion",
          )}
        </h2>
        <p>
          {t(
            "سياسة الاحتفاظ المقترحة: رسائل الدردشة 180 يوماً، سجلات التشغيل 30 يوماً، وسجل التركيز طوال فترة نشاط الحساب. يمكنك في أي وقت تنزيل نسخة JSON من بياناتك أو حذف حسابك نهائياً من صفحة إعدادات الحساب.",
            "Proposed retention windows: room chat 180 days, operational logs 30 days, and raw focus ledger while your account remains active. You can export your personal data (JSON) or permanently erase your account at any time from Profile settings.",
          )}
        </p>
        <p>
          <Link className="secondary" href="/settings">
            {t(
              "الانتقال إلى إعدادات الحساب والتصدير والحذف",
              "Go to Profile settings (export & delete)",
            )}
          </Link>
        </p>
      </section>
    </article>
  );
}
