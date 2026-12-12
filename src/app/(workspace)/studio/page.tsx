import { PenTool } from "lucide-react";
import { locale, staffWorkspace } from "@/modules/identity/session";
import { loadStudioOverview } from "@/modules/studio/editorial";
import { StudioHome } from "@/modules/studio/studio-home";
import { words } from "@/shared/locale";

export default async function StudioPage() {
  const [{ db, user, roles, authorized }, lang] = await Promise.all([
    staffWorkspace(),
    locale(),
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);

  if (!authorized) {
    return (
      <section className="panel">
        <div className="eyeline">
          <PenTool size={16} />
          {t("استوديو التحرير", "Editorial studio")}
        </div>
        <h1>{t("صلاحية غير متوفرة", "Editorial access required")}</h1>
        <p className="intro">
          {t(
            "هذا القسم مخصّص للمحرّرين والمسؤولين فقط.",
            "This workspace is restricted to accounts with a curator or admin role.",
          )}
        </p>
      </section>
    );
  }

  const [overview, reportsRes] = await Promise.all([
    loadStudioOverview(db),
    db.rpc("list_resource_reports", { p_state: "open" }),
  ]);
  const openReports = Array.isArray(reportsRes.data)
    ? (reportsRes.data as unknown as {
        id: string;
        resourceId: string;
        resourceTitle: string;
        youtubeId: string;
        reporterName: string;
        reason: string;
        state: string;
        createdAt: string;
      }[])
    : [];

  return (
    <>
      <div className="eyeline">
        <PenTool size={16} />
        {t("استوديو التحرير", "Editorial studio")}
      </div>
      <h1>{t("إدارة المناهج والإصدارات", "Curriculum & release studio")}</h1>
      <p className="intro">
        {t(
          "أنشئ مسودات من الإصدار المنشور، وعدّل المحتوى العربي والإنجليزي، وعاين المسار وتحقق منه قبل النشر.",
          "Create drafts from the live release, edit bilingual skills and resources, preview as a learner, validate, and publish.",
        )}
      </p>
      <StudioHome
        overview={overview}
        initialReports={openReports}
        roles={roles}
        lang={lang}
        userId={user.id}
      />
    </>
  );
}
