import Link from "next/link";
import { PenTool } from "lucide-react";
import { locale, staffWorkspace } from "@/modules/identity/session";
import { loadDraftBundle } from "@/modules/studio/editorial";
import { ReleaseEditor } from "@/modules/studio/release-editor";
import { uuid } from "@/shared/api";
import { words } from "@/shared/locale";

export default async function StudioReleasePage({
  params,
}: PageProps<"/studio/releases/[id]">) {
  const [{ id }, { db, roles, authorized }, lang] = await Promise.all([
    params,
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
      </section>
    );
  }

  const bundle = uuid(id) ? await loadDraftBundle(db, id) : null;
  if (!bundle) {
    return (
      <section className="panel">
        <h1>{t("الإصدار غير موجود", "Release not found")}</h1>
        <Link className="secondary" href="/studio">
          {t("العودة إلى الاستوديو", "Back to studio")}
        </Link>
      </section>
    );
  }

  return <ReleaseEditor initialBundle={bundle} roles={roles} lang={lang} />;
}
