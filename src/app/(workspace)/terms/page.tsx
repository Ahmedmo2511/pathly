import Link from "next/link";
import { ScrollText } from "lucide-react";
import { locale } from "@/modules/identity/session";
import { words } from "@/shared/locale";

export default async function TermsPage() {
  const lang = await locale();
  const t = (ar: string, en: string) => words(lang, ar, en);

  return (
    <article className="panel legal-page">
      <div className="eyeline">
        <ScrollText size={16} />
        {t("الشروط وإرشادات المجتمع", "Terms & community standards")}
      </div>
      <h1>{t("شروط الاستخدام", "Terms of use")}</h1>
      <p className="intro">
        {t(
          "صُممت Focuzzz لمساعدة المتعلمين على التخطيط والاستمرارية في بيئة محترمة وواضحة.",
          "Focuzzz is designed to help learners plan, focus, and build steady habits in a respectful, transparent environment.",
        )}
      </p>

      <section>
        <h2>
          {t("1. التقدّم الذاتي ليس شهادة معتمدة", "1. Self-reported progress")}
        </h2>
        <p>
          {t(
            "يمثّل إكمال المهارات وساعات التركيز المسجّلة جهداً ذاتياً للتنظيم والمتابعة، ولا يُعدّ شهادة إتقان رسمية. احتفل بالاستمرارية وتذكّر أخذ فترات راحة.",
            "Completed skills and credited focus minutes represent self-reported effort for personal tracking and accountability, not verified certification. Prioritize sustainable study and rest.",
          )}
        </p>
      </section>

      <section>
        <h2>
          {t(
            "2. قواعد غرف الدراسة والإبلاغ عن الإساءة",
            "2. Study rooms & abuse reporting",
          )}
        </h2>
        <p>
          {t(
            "الانضمام للغرف بموافقة الإدارة أو بدعوة (بحد أقصى 50 عضواً). يجب الالتزام بقواعد الغرفة، ويملك المشرفون صلاحية حذف الرسائل أو كتم أو إزالة أو حظر الأعضاء المخالفين. يمكنك الإبلاغ عن أي رسالة مسيئة داخل الغرفة أو الإبلاغ عن أي رابط فيديو معطّل مباشرة من صفحة الدرس.",
            "Study rooms accept approved requests and direct invitations (up to 50 members). Members must follow room rules; moderators may remove messages, mute, remove, or ban accounts. Use the in-room Report control for abusive messages or the Report issue button on any lesson for broken videos.",
          )}
        </p>
      </section>

      <section>
        <h2>
          {t("3. الخصوصية وحقوق الحساب", "3. Privacy & account controls")}
        </h2>
        <p>
          {t(
            "لا يُسمح بمحاولة التلاعب بالمؤقّت أو الوصول لبيانات مستخدمين آخرين أو التحايل على الدعوات. راجع سياسة الخصوصية لمزيد من التفاصيل.",
            "Attempting to manipulate session timers, access other users' private data, or brute-force invites is prohibited. See the Privacy notice for full data handling details.",
          )}
        </p>
        <p>
          <Link className="secondary" href="/privacy">
            {t("قراءة سياسة الخصوصية", "Read Privacy notice")}
          </Link>
        </p>
      </section>
    </article>
  );
}
