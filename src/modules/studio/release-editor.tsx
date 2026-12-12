"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Eye,
  LayoutGrid,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import type { StaffRole } from "@/modules/identity/session";
import type { Roadmap } from "@/modules/learning/catalog";
import { RoadmapView } from "@/modules/learning/roadmap-view";
import {
  autoLayoutNodes,
  hasCycle,
  parseYouTubeUrl,
} from "@/modules/learning/rules";
import type {
  DraftBundle,
  DraftModule,
  DraftNode,
  DraftResource,
  ValidationResult,
} from "./editorial";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

export function ReleaseEditor({
  initialBundle,
  roles,
  lang,
}: {
  initialBundle: DraftBundle;
  roles: StaffRole[];
  lang: Locale;
}) {
  const [bundle, setBundle] = useState<DraftBundle>(initialBundle);
  const [summaryEn, setSummaryEn] = useState(initialBundle.release.summary_en);
  const [summaryAr, setSummaryAr] = useState(initialBundle.release.summary_ar);
  const [modules, setModules] = useState<DraftModule[]>(initialBundle.modules);
  const [nodes, setNodes] = useState<DraftNode[]>(initialBundle.nodes);
  const [edges, setEdges] = useState(initialBundle.edges);
  const [selectedSlug, setSelectedSlug] = useState(
    initialBundle.nodes[0]?.slug ?? "",
  );
  const [validation, setValidation] = useState<ValidationResult>(
    initialBundle.validation,
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"edit" | "preview-en" | "preview-ar">("edit");
  const [previewMap, setPreviewMap] = useState<Roadmap | null>(null);

  const t = (ar: string, en: string) => words(lang, ar, en);
  const readOnly = bundle.release.state === "published";
  const isAdmin = roles.includes("admin");

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function hydrate(next: DraftBundle) {
    setBundle(next);
    setSummaryEn(next.release.summary_en);
    setSummaryAr(next.release.summary_ar);
    setModules(next.modules);
    setNodes(next.nodes);
    setEdges(next.edges);
    setValidation(next.validation);
    if (
      !next.nodes.some((n) => n.slug === selectedSlug) &&
      next.nodes[0]?.slug
    ) {
      setSelectedSlug(next.nodes[0].slug);
    }
    setDirty(false);
    setConflict(false);
  }

  const selectedNode =
    nodes.find((n) => n.slug === selectedSlug) ?? nodes[0] ?? null;

  const cycleDetected = useMemo(
    () =>
      hasCycle(
        nodes.map((n) => n.slug),
        edges.map((e) => ({ source_id: e.source_slug, target_id: e.target_slug })),
      ),
    [nodes, edges],
  );

  async function saveDraft(): Promise<DraftBundle | null> {
    if (readOnly) return bundle;
    setBusy(true);
    setError("");
    setStatus("");
    setConflict(false);

    for (const node of nodes) {
      for (const r of node.resources) {
        if (!parseYouTubeUrl(r.source_url || r.youtube_id)) {
          setBusy(false);
          setSelectedSlug(node.slug);
          setError(
            t(
              `رابط YouTube غير صالح في المهارة "${node.slug}".`,
              `Invalid YouTube URL or ID on skill "${node.slug}".`,
            ),
          );
          return null;
        }
      }
    }

    try {
      const updated = (await mutate(
        `studio/releases/${bundle.release.id}`,
        "PATCH",
        {
          expectedRevision: bundle.release.revision,
          summary_en: summaryEn,
          summary_ar: summaryAr,
          modules,
          nodes,
          edges,
        },
      )) as DraftBundle;
      hydrate(updated);
      setStatus(t("تم حفظ المسودة.", "Draft saved."));
      return updated;
    } catch (err) {
      if (err instanceof Error && err.message === "409") {
        setConflict(true);
        setError(
          t(
            "تعدّلت المسودة من جلسة أخرى. أعد تحميل أحدث نسخة قبل الحفظ.",
            "This draft changed in another session. Reload the latest draft before saving.",
          ),
        );
      } else {
        setError(t("تعذّر حفظ المسودة.", "Could not save draft."));
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function reloadLatest() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/studio/releases/${bundle.release.id}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const { data } = (await res.json()) as { data: DraftBundle };
      hydrate(data);
      setStatus(t("تم تحميل أحدث نسخة من المسودة.", "Reloaded latest draft."));
    } catch {
      setError(t("تعذّر إعادة التحميل.", "Could not reload draft."));
    } finally {
      setBusy(false);
    }
  }

  async function runValidation() {
    const active = dirty ? await saveDraft() : bundle;
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      const result = (await mutate(
        `studio/releases/${active.release.id}/validate`,
        "POST",
        {},
      )) as ValidationResult;
      setValidation(result);
      setStatus(
        result.valid
          ? t("اجتازت المسودة جميع الفحوصات.", "Validation passed.")
          : t(
              `تم العثور على ${result.errors.length} ملاحظة.`,
              `Found ${result.errors.length} validation issue(s).`,
            ),
      );
    } catch {
      setError(t("تعذّر تشغيل التحقّق.", "Could not run validation."));
    } finally {
      setBusy(false);
    }
  }

  async function submitReview() {
    const active = dirty ? await saveDraft() : bundle;
    if (!active) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const next = (await mutate(
        `studio/releases/${active.release.id}/submit`,
        "POST",
        { expectedRevision: active.release.revision },
      )) as DraftBundle;
      hydrate(next);
      setStatus(
        t("تم إرسال المسودة للمراجعة.", "Draft submitted for review."),
      );
    } catch (err) {
      if (err instanceof Error && err.message === "409") {
        setConflict(true);
        setError(
          t(
            "تعارض في رقم المراجعة. أعد تحميل المسودة.",
            "Revision conflict. Reload latest draft.",
          ),
        );
      } else {
        await runValidation();
        setError(
          t(
            "تعذّر الإرسال للمراجعة. راجع أخطاء التحقّق أولاً.",
            "Cannot submit yet. Fix validation issues first.",
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function publishRelease() {
    const active = dirty ? await saveDraft() : bundle;
    if (!active) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const next = (await mutate(
        `studio/releases/${active.release.id}/publish`,
        "POST",
        { expectedRevision: active.release.revision },
      )) as DraftBundle;
      hydrate(next);
      setStatus(
        t("تم نشر الإصدار بنجاح.", "Release published to learners."),
      );
    } catch (err) {
      if (err instanceof Error && err.message === "409") {
        setConflict(true);
        setError(
          t(
            "تغيّر الإصدار أثناء النشر. أعد التحميل.",
            "Release changed concurrently. Reload latest draft.",
          ),
        );
      } else if (err instanceof Error && err.message === "403") {
        setError(
          t(
            "النشر يتطلب صلاحية مسؤول (admin).",
            "Admin role required to publish.",
          ),
        );
      } else {
        await runValidation();
        setError(
          t(
            "تعذّر النشر. تأكّد من اجتياز التحقّق.",
            "Publish blocked. Fix validation errors first.",
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(previewLang: Locale) {
    const active = dirty ? await saveDraft() : bundle;
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        `/api/v1/studio/releases/${active.release.id}/preview?lang=${previewLang}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error(String(res.status));
      const { data } = (await res.json()) as { data: Roadmap };
      setPreviewMap(data);
      setTab(previewLang === "ar" ? "preview-ar" : "preview-en");
    } catch {
      setError(t("تعذّر تحميل المعاينة.", "Could not load preview."));
    } finally {
      setBusy(false);
    }
  }

  function updateNode(slug: string, patch: Partial<DraftNode>) {
    setNodes((prev) =>
      prev.map((n) => (n.slug === slug ? { ...n, ...patch } : n)),
    );
    setDirty(true);
  }

  function addModule() {
    const idx = modules.length + 1;
    const slug = `module-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    setModules((prev) => [
      ...prev,
      {
        id: slug,
        slug,
        title_en: `New Module ${idx}`,
        title_ar: `وحدة جديدة ${idx}`,
        summary_en: "",
        summary_ar: "",
        sort_order: idx,
      },
    ]);
    setDirty(true);
  }

  function addSkill() {
    const idx = nodes.length + 1;
    const slug = `skill-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const defaultModuleSlug = modules[0]?.slug ?? "";
    const created: DraftNode = {
      id: slug,
      skill_id: slug,
      slug,
      module_slug: defaultModuleSlug,
      required: true,
      pos_x: (idx - 1) * 240,
      pos_y: 100,
      sort_order: idx,
      title_en: `New Skill ${idx}`,
      title_ar: `مهارة جديدة ${idx}`,
      description_en: "",
      description_ar: "",
      outcome_en: "",
      outcome_ar: "",
      exercise_en: "",
      exercise_ar: "",
      answer_check_en: "",
      answer_check_ar: "",
      is_capstone: false,
      dataset_downloadable: false,
      resources: [],
    };
    setNodes((prev) => [...prev, created]);
    setSelectedSlug(slug);
    setDirty(true);
  }

  function moveSkill(idx: number, delta: -1 | 1) {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= nodes.length) return;
    const copy = [...nodes];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    setNodes(copy.map((n, i) => ({ ...n, sort_order: i + 1 })));
    setDirty(true);
  }

  function removeSkill(slug: string) {
    const remaining = nodes
      .filter((n) => n.slug !== slug)
      .map((n, i) => ({ ...n, sort_order: i + 1 }));
    setNodes(remaining);
    setEdges((prev) =>
      prev.filter((e) => e.source_slug !== slug && e.target_slug !== slug),
    );
    if (selectedSlug === slug) {
      setSelectedSlug(remaining[0]?.slug ?? "");
    }
    setDirty(true);
  }

  function togglePrereq(sourceSlug: string, targetSlug: string) {
    const exists = edges.some(
      (e) => e.source_slug === sourceSlug && e.target_slug === targetSlug,
    );
    if (exists) {
      setEdges((prev) =>
        prev.filter(
          (e) => !(e.source_slug === sourceSlug && e.target_slug === targetSlug),
        ),
      );
    } else {
      setEdges((prev) => [
        ...prev,
        {
          id: `${sourceSlug}->${targetSlug}`,
          source_slug: sourceSlug,
          target_slug: targetSlug,
        },
      ]);
    }
    setDirty(true);
  }

  function applyAutoLayout() {
    const positions = autoLayoutNodes(
      nodes.map((n) => ({ id: n.slug, sort_order: n.sort_order })),
      edges.map((e) => ({ source_id: e.source_slug, target_id: e.target_slug })),
    );
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        pos_x: positions[n.slug]?.x ?? n.pos_x,
        pos_y: positions[n.slug]?.y ?? n.pos_y,
      })),
    );
    setDirty(true);
  }

  function updateResource(
    nodeSlug: string,
    index: number,
    patch: Partial<DraftResource>,
  ) {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.slug !== nodeSlug) return n;
        const resources = n.resources.map((r, i) =>
          i === index ? { ...r, ...patch } : r,
        );
        return { ...n, resources };
      }),
    );
    setDirty(true);
  }

  function addResource(nodeSlug: string) {
    const nextRes: DraftResource = {
      youtube_id: "",
      title: "",
      channel_name: "Elzero Web School",
      language: "ar",
      role: "primary",
      source_url: "",
      state: "reviewed",
      link_verified_at: null,
      reviewed_at: null,
      sort_order: 0,
    };
    setNodes((prev) =>
      prev.map((n) =>
        n.slug === nodeSlug
          ? {
              ...n,
              resources: [
                ...n.resources,
                {
                  ...nextRes,
                  role: n.resources.length === 0 ? "primary" : "alternate",
                  sort_order: n.resources.length,
                },
              ],
            }
          : n,
      ),
    );
    setDirty(true);
  }

  function removeResource(nodeSlug: string, index: number) {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.slug !== nodeSlug) return n;
        return {
          ...n,
          resources: n.resources
            .filter((_, i) => i !== index)
            .map((r, i) => ({ ...r, sort_order: i })),
        };
      }),
    );
    setDirty(true);
  }

  return (
    <div className="studio-editor">
      <div className="studio-toolbar panel">
        <div className="studio-toolbar-left">
          <Link className="quiet" href="/studio">
            <ArrowLeft size={16} />
            {t("الاستوديو", "Studio")}
          </Link>
          <strong dir="auto">
            {lang === "en"
              ? bundle.track.title_en || bundle.track.title
              : bundle.track.title}
          </strong>
          <span className="badge" dir="ltr">
            v{bundle.release.version} · {bundle.release.state} · r
            {bundle.release.revision}
          </span>
          {dirty && (
            <span className="badge priority-3">
              {t("تغييرات غير محفوظة", "Unsaved changes")}
            </span>
          )}
        </div>

        <div className="studio-toolbar-actions">
          {!readOnly && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void saveDraft()}
              >
                <Save size={16} />
                {t("حفظ المسودة", "Save draft")}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void runValidation()}
              >
                <ShieldCheck size={16} />
                {t("تحقّق", "Validate")}
              </button>
              {bundle.release.state === "draft" && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void submitReview()}
                >
                  <Send size={16} />
                  {t("إرسال للمراجعة", "Submit for review")}
                </button>
              )}
              {isAdmin ? (
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void publishRelease()}
                >
                  <Upload size={16} />
                  {t("نشر الإصدار", "Publish release")}
                </button>
              ) : (
                <span className="badge">
                  {t("النشر يتطلب صلاحية مسؤول", "Admin required to publish")}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {conflict && (
        <div className="notice conflict-banner" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void reloadLatest()}
          >
            <RefreshCw size={15} />
            {t("إعادة تحميل أحدث مسودة", "Reload latest draft")}
          </button>
        </div>
      )}

      {!conflict && error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="notice" role="status">
          {status}
        </p>
      )}

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "edit"}
          onClick={() => setTab("edit")}
        >
          {t("تحرير المسودة", "Edit draft")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "preview-en"}
          disabled={busy}
          onClick={() => void openPreview("en")}
        >
          <Eye size={16} />
          {t("معاينة (EN)", "Preview (EN)")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "preview-ar"}
          disabled={busy}
          onClick={() => void openPreview("ar")}
        >
          <Eye size={16} />
          {t("معاينة (AR)", "Preview (AR)")}
        </button>
      </div>

      {tab === "edit" && (
        <>
          <section className="panel validation-panel">
            <div className="panel-title">
              <h2>
                {validation.valid ? (
                  <CheckCircle2 size={18} />
                ) : (
                  <AlertTriangle size={18} />
                )}
                {t("حالة التحقّق", "Validation status")}
              </h2>
              <span className="count">
                {validation.valid
                  ? t("صالح للنشر", "Valid")
                  : `${validation.errors.length} ${t("أخطاء", "issues")}`}
              </span>
            </div>
            {!validation.valid && (
              <ul className="validation-list">
                {validation.errors.map((issue, idx) => (
                  <li key={idx}>
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => {
                        if (issue.skillSlug) setSelectedSlug(issue.skillSlug);
                      }}
                    >
                      <span>{issue.message}</span>
                      {issue.field && (
                        <span className="badge" dir="ltr">
                          {issue.field}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="studio-grid">
            <aside className="panel studio-sidebar">
              <h3>{t("ملخص الإصدار", "Release summary")}</h3>
              <div className="fields">
                <label>
                  {t("ملخص إنجليزي", "Summary (EN)")}
                  <input
                    dir="ltr"
                    disabled={readOnly}
                    value={summaryEn}
                    onChange={(e) => {
                      setSummaryEn(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label>
                  {t("ملخص عربي", "Summary (AR)")}
                  <input
                    dir="rtl"
                    disabled={readOnly}
                    value={summaryAr}
                    onChange={(e) => {
                      setSummaryAr(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
              </div>

              <div className="group-head studio-subhead">
                <h3>{t("الوحدات", "Modules")}</h3>
                {!readOnly && (
                  <button type="button" className="quiet" onClick={addModule}>
                    <Plus size={15} />
                    {t("وحدة", "Add module")}
                  </button>
                )}
              </div>
              <div className="studio-module-list">
                {modules.map((mod, idx) => (
                  <div key={mod.slug} className="studio-module-card">
                    <small dir="ltr">{mod.slug}</small>
                    <input
                      aria-label={`Module ${mod.slug} EN`}
                      dir="ltr"
                      disabled={readOnly}
                      value={mod.title_en}
                      onChange={(e) => {
                        setModules((prev) =>
                          prev.map((m, i) =>
                            i === idx ? { ...m, title_en: e.target.value } : m,
                          ),
                        );
                        setDirty(true);
                      }}
                    />
                    <input
                      aria-label={`Module ${mod.slug} AR`}
                      dir="rtl"
                      disabled={readOnly}
                      value={mod.title_ar}
                      onChange={(e) => {
                        setModules((prev) =>
                          prev.map((m, i) =>
                            i === idx ? { ...m, title_ar: e.target.value } : m,
                          ),
                        );
                        setDirty(true);
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="group-head studio-subhead">
                <h3>{t("المهارات", "Skills")}</h3>
                {!readOnly && (
                  <div className="header-controls">
                    <button
                      type="button"
                      className="quiet"
                      onClick={applyAutoLayout}
                      title={t("ترتيب الخريطة تلقائياً", "Auto-layout graph")}
                    >
                      <LayoutGrid size={15} />
                    </button>
                    <button type="button" className="quiet" onClick={addSkill}>
                      <Plus size={15} />
                      {t("مهارة", "Add skill")}
                    </button>
                  </div>
                )}
              </div>
              <div className="topic-list">
                {nodes.map((node, idx) => (
                  <div key={node.slug} className="studio-skill-item">
                    <button
                      type="button"
                      className={
                        node.slug === selectedNode?.slug ? "active" : ""
                      }
                      onClick={() => setSelectedSlug(node.slug)}
                    >
                      <span className="node-num">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span dir="auto">
                        {lang === "en"
                          ? node.title_en || node.slug
                          : node.title_ar || node.slug}
                      </span>
                    </button>
                    {!readOnly && (
                      <div className="task-actions">
                        <button
                          type="button"
                          className="quiet icon-btn"
                          aria-label={`Move up ${node.slug}`}
                          disabled={idx === 0}
                          onClick={() => moveSkill(idx, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="quiet icon-btn"
                          aria-label={`Move down ${node.slug}`}
                          disabled={idx === nodes.length - 1}
                          onClick={() => moveSkill(idx, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </aside>

            <section className="panel studio-main">
              {selectedNode ? (
                <div className="fields">
                  <div className="group-head">
                    <h2>
                      {t("تحرير المهارة:", "Edit skill:")}{" "}
                      <span dir="ltr">{selectedNode.slug}</span>
                    </h2>
                    {!readOnly && nodes.length > 1 && (
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => removeSkill(selectedNode.slug)}
                      >
                        <Trash2 size={15} />
                        {t("حذف المهارة", "Remove skill")}
                      </button>
                    )}
                  </div>

                  <div className="task-create-fields">
                    <label>
                      {t("الوحدة", "Module")}
                      <select
                        disabled={readOnly}
                        value={selectedNode.module_slug}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            module_slug: e.target.value,
                          })
                        }
                      >
                        <option value="">{t("بدون وحدة", "None")}</option>
                        {modules.map((m) => (
                          <option key={m.slug} value={m.slug}>
                            {m.title_en || m.slug}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="studio-check">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={selectedNode.required}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            required: e.target.checked,
                          })
                        }
                      />
                      {t("مهارة مطلوبة", "Required skill")}
                    </label>
                    <label className="studio-check">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={selectedNode.is_capstone}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            is_capstone: e.target.checked,
                          })
                        }
                      />
                      {t("مشروع ختامي", "Capstone")}
                    </label>
                    <label className="studio-check">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={selectedNode.dataset_downloadable}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            dataset_downloadable: e.target.checked,
                          })
                        }
                      />
                      {t("إظهار ملفات البيانات", "Dataset downloads")}
                    </label>
                  </div>

                  <div className="bilingual-pair">
                    <label>
                      {t("العنوان (EN)", "Title (EN)")}
                      <input
                        dir="ltr"
                        disabled={readOnly}
                        value={selectedNode.title_en}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            title_en: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("العنوان (AR)", "Title (AR)")}
                      <input
                        dir="rtl"
                        disabled={readOnly}
                        value={selectedNode.title_ar}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            title_ar: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="bilingual-pair">
                    <label>
                      {t("الشرح (EN)", "Explanation (EN)")}
                      <textarea
                        rows={3}
                        dir="ltr"
                        disabled={readOnly}
                        value={selectedNode.description_en}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            description_en: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("الشرح (AR)", "Explanation (AR)")}
                      <textarea
                        rows={3}
                        dir="rtl"
                        disabled={readOnly}
                        value={selectedNode.description_ar}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            description_ar: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="bilingual-pair">
                    <label>
                      {t("نتيجة التعلّم (EN)", "Learning outcome (EN)")}
                      <input
                        dir="ltr"
                        disabled={readOnly}
                        value={selectedNode.outcome_en}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            outcome_en: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("نتيجة التعلّم (AR)", "Learning outcome (AR)")}
                      <input
                        dir="rtl"
                        disabled={readOnly}
                        value={selectedNode.outcome_ar}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            outcome_ar: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="bilingual-pair">
                    <label>
                      {t("التمرين (EN)", "Exercise (EN)")}
                      <textarea
                        rows={3}
                        dir="ltr"
                        disabled={readOnly}
                        value={selectedNode.exercise_en}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            exercise_en: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("التمرين (AR)", "Exercise (AR)")}
                      <textarea
                        rows={3}
                        dir="rtl"
                        disabled={readOnly}
                        value={selectedNode.exercise_ar}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            exercise_ar: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="bilingual-pair">
                    <label>
                      {t("التحقّق من الإجابة (EN)", "Answer check (EN)")}
                      <textarea
                        rows={2}
                        dir="ltr"
                        disabled={readOnly}
                        value={selectedNode.answer_check_en}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            answer_check_en: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("التحقّق من الإجابة (AR)", "Answer check (AR)")}
                      <textarea
                        rows={2}
                        dir="rtl"
                        disabled={readOnly}
                        value={selectedNode.answer_check_ar}
                        onChange={(e) =>
                          updateNode(selectedNode.slug, {
                            answer_check_ar: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>

                  <div className="prereq">
                    <strong>{t("المتطلبات السابقة", "Prerequisites")}</strong>
                    {cycleDetected && (
                      <p className="notice" role="alert">
                        {t(
                          "تحذير: المتطلبات الحالية تكوّن دورة مغلقة.",
                          "Warning: current prerequisites form a cycle.",
                        )}
                      </p>
                    )}
                    <div className="prereq-grid">
                      {nodes
                        .filter((other) => other.slug !== selectedNode.slug)
                        .map((other) => {
                          const checked = edges.some(
                            (e) =>
                              e.source_slug === other.slug &&
                              e.target_slug === selectedNode.slug,
                          );
                          return (
                            <label key={other.slug} className="studio-check">
                              <input
                                type="checkbox"
                                disabled={readOnly}
                                checked={checked}
                                onChange={() =>
                                  togglePrereq(other.slug, selectedNode.slug)
                                }
                              />
                              <span dir="auto">
                                {lang === "en"
                                  ? other.title_en || other.slug
                                  : other.title_ar || other.slug}
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>

                  <div className="prereq">
                    <div className="group-head">
                      <strong>{t("المصادر التعليمية", "Resources")}</strong>
                      {!readOnly && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => addResource(selectedNode.slug)}
                        >
                          <Plus size={15} />
                          {t("إضافة مصدر", "Add resource")}
                        </button>
                      )}
                    </div>
                    {selectedNode.resources.map((res, rIdx) => (
                      <div key={rIdx} className="resource-editor-card">
                        <div className="bilingual-pair">
                          <label>
                            {t("رابط أو معرّف YouTube", "YouTube URL or ID")}
                            <input
                              dir="ltr"
                              disabled={readOnly}
                              value={res.source_url || res.youtube_id}
                              onChange={(e) =>
                                updateResource(selectedNode.slug, rIdx, {
                                  source_url: e.target.value,
                                  youtube_id:
                                    parseYouTubeUrl(e.target.value) ??
                                    e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            {t("عنوان الفيديو", "Resource title")}
                            <input
                              dir="auto"
                              disabled={readOnly}
                              value={res.title}
                              onChange={(e) =>
                                updateResource(selectedNode.slug, rIdx, {
                                  title: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            {t("اسم القناة", "Channel name")}
                            <input
                              dir="ltr"
                              disabled={readOnly}
                              value={res.channel_name}
                              onChange={(e) =>
                                updateResource(selectedNode.slug, rIdx, {
                                  channel_name: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            {t("اللغة والدور", "Language & role")}
                            <div className="header-controls">
                              <select
                                disabled={readOnly}
                                value={res.language}
                                onChange={(e) =>
                                  updateResource(selectedNode.slug, rIdx, {
                                    language:
                                      e.target.value === "en" ? "en" : "ar",
                                  })
                                }
                              >
                                <option value="ar">ar</option>
                                <option value="en">en</option>
                              </select>
                              <select
                                disabled={readOnly}
                                value={res.role}
                                onChange={(e) =>
                                  updateResource(selectedNode.slug, rIdx, {
                                    role:
                                      e.target.value === "alternate"
                                        ? "alternate"
                                        : "primary",
                                  })
                                }
                              >
                                <option value="primary">primary</option>
                                <option value="alternate">alternate</option>
                              </select>
                              {!readOnly && (
                                <button
                                  type="button"
                                  className="quiet icon-btn"
                                  aria-label={`Remove resource ${rIdx + 1}`}
                                  onClick={() =>
                                    removeResource(selectedNode.slug, rIdx)
                                  }
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="empty">
                  {t("اختر مهارة للتحرير.", "Select a skill to edit.")}
                </p>
              )}
            </section>
          </div>
        </>
      )}

      {(tab === "preview-en" || tab === "preview-ar") && previewMap && (
        <div
          className="preview-frame"
          dir={tab === "preview-ar" ? "rtl" : "ltr"}
          lang={tab === "preview-ar" ? "ar" : "en"}
        >
          <RoadmapView
            map={previewMap}
            lang={tab === "preview-ar" ? "ar" : "en"}
            authenticated={false}
            preview
          />
        </div>
      )}
    </div>
  );
}
