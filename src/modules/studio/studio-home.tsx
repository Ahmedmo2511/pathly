"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilePlus2, Flag, History, PenTool } from "lucide-react";
import type { StaffRole } from "@/modules/identity/session";
import type {
  StudioAuditEntry,
  StudioTrackOverview,
} from "./editorial";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

export type StudioResourceReport = {
  id: string;
  resourceId: string;
  resourceTitle: string;
  youtubeId: string;
  reporterName: string;
  reason: string;
  state: string;
  createdAt: string;
};

export function StudioHome({
  overview,
  initialReports = [],
  roles,
  lang,
  userId,
}: {
  overview: { tracks: StudioTrackOverview[]; audit: StudioAuditEntry[] };
  initialReports?: StudioResourceReport[];
  roles: StaffRole[];
  lang: Locale;
  userId: string;
}) {
  const router = useRouter();
  const [busyTrack, setBusyTrack] = useState<string | null>(null);
  const [reports, setReports] = useState<StudioResourceReport[]>(initialReports);
  const [reportBusy, setReportBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const t = (ar: string, en: string) => words(lang, ar, en);

  async function resolveReport(reportId: string, state: "resolved" | "dismissed") {
    setReportBusy(reportId);
    try {
      await mutate("studio/reports", "POST", { reportId, state });
      setReports((prev) => prev.filter((r) => r.id !== reportId));
    } finally {
      setReportBusy(null);
    }
  }

  async function createDraft(trackId: string) {
    setBusyTrack(trackId);
    setError("");
    try {
      const release = (await mutate(
        `studio/tracks/${trackId}/drafts`,
        "POST",
        {},
      )) as { id: string };
      router.push(`/studio/releases/${release.id}`);
    } catch {
      setError(
        t("تعذّر إنشاء مسودة جديدة.", "Could not create a new draft release."),
      );
      setBusyTrack(null);
    }
  }

  function actorLabel(actorId: string | null) {
    if (!actorId) return t("بذر/نظام", "System / seed");
    if (actorId === userId) return t("أنت", "You");
    return `Staff (${actorId.slice(0, 8)})`;
  }

  return (
    <div className="studio-stack">
      <div className="task-meta">
        <span className="badge">
          {t("الأدوار:", "Roles:")} {roles.join(", ")}
        </span>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {overview.tracks.map((track) => {
        const current = track.releases.find(
          (r) => r.id === track.current_release_id,
        );
        return (
          <section key={track.id} className="panel studio-track">
            <div className="panel-title">
              <div>
                <h2 dir="auto">
                  {lang === "en"
                    ? track.title_en || track.title
                    : track.title || track.title_en}
                </h2>
                <p className="intro" dir="auto">
                  {lang === "en"
                    ? track.description_en || track.description
                    : track.description || track.description_en}
                </p>
              </div>
              <button
                type="button"
                className="primary"
                disabled={busyTrack === track.id}
                onClick={() => void createDraft(track.id)}
              >
                <FilePlus2 size={17} />
                {current
                  ? t(
                      `إنشاء مسودة من الإصدار v${current.version}`,
                      `Create draft from v${current.version}`,
                    )
                  : t("إنشاء مسودة أولى", "Create initial draft")}
              </button>
            </div>

            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>{t("الإصدار", "Version")}</th>
                    <th>{t("الحالة", "State")}</th>
                    <th>{t("المراجعة", "Revision")}</th>
                    <th>{t("تاريخ النشر", "Published")}</th>
                    <th>{t("المسؤول", "Responsible account")}</th>
                    <th>{t("الملخص", "Summary")}</th>
                    <th>{t("الإجراء", "Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {track.releases.map((rel) => (
                    <tr key={rel.id}>
                      <td dir="ltr">
                        v{rel.version}
                        {rel.id === track.current_release_id && (
                          <span className="badge priority-2">
                            {t("المنشور حالياً", "Live")}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="badge">{rel.state}</span>
                      </td>
                      <td dir="ltr">r{rel.revision}</td>
                      <td dir="ltr">
                        {rel.published_at
                          ? rel.published_at.slice(0, 16).replace("T", " ")
                          : "—"}
                      </td>
                      <td>
                        {rel.state === "published"
                          ? actorLabel(rel.published_by)
                          : actorLabel(rel.submitted_by ?? rel.created_by)}
                      </td>
                      <td dir="auto">
                        {(lang === "en" ? rel.summary_en : rel.summary_ar) ||
                          "—"}
                      </td>
                      <td>
                        <Link
                          className="secondary"
                          href={`/studio/releases/${rel.id}`}
                        >
                          <PenTool size={15} />
                          {rel.state === "published"
                            ? t("عرض", "Inspect")
                            : t("فتح المحرّر", "Open editor")}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <section className="panel">
        <div className="panel-title">
          <h2>
            <Flag size={20} />
            {t("بلاغات الفيديوهات والروابط", "Reported video issues")}
          </h2>
          <span className="count">{reports.length}</span>
        </div>
        {reports.length === 0 ? (
          <p className="empty">
            {t("لا توجد بلاغات مفتوحة حالياً.", "No open resource reports.")}
          </p>
        ) : (
          <div className="banned-list">
            {reports.map((rep) => (
              <div key={rep.id} className="banned-row">
                <div>
                  <strong dir="auto">{rep.resourceTitle}</strong>{" "}
                  <code dir="ltr">{rep.youtubeId}</code>
                  <p className="personal-hint" dir="auto">
                    {rep.reason} — {rep.reporterName}
                  </p>
                </div>
                <div className="detail-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={reportBusy === rep.id}
                    onClick={() => void resolveReport(rep.id, "resolved")}
                  >
                    {t("تم الحل", "Resolve")}
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    disabled={reportBusy === rep.id}
                    onClick={() => void resolveReport(rep.id, "dismissed")}
                  >
                    {t("تجاهل", "Dismiss")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">
          <h2>
            <History size={20} />
            {t("سجل التحرير الأخير", "Recent editorial audit")}
          </h2>
        </div>
        {overview.audit.length === 0 ? (
          <p className="empty">
            {t("لا توجد أحداث تحرير مسجّلة بعد.", "No editorial events yet.")}
          </p>
        ) : (
          <ul className="audit-list">
            {overview.audit.map((item) => (
              <li key={item.id}>
                <span className="badge" dir="ltr">
                  {item.action}
                </span>
                <span>{actorLabel(item.actor_id)}</span>
                <small dir="ltr">
                  {item.created_at.slice(0, 16).replace("T", " ")}
                </small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
