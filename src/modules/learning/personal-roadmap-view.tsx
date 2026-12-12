"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ReactFlow,
  Controls,
  Background,
  Position,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CalendarPlus,
  Check,
  Eye,
  EyeOff,
  GitBranch,
  List,
  Map as MapIcon,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { useFocus } from "@/modules/focus/focus-provider";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import type { ModuleInfo } from "./catalog";
import type {
  PersonalEdge,
  PersonalNode,
  PersonalResource,
  PersonalRoadmap,
} from "./personal";
import { computePersonalProgress } from "./personal-rules";
import { autoLayoutNodes } from "./rules";
import { LessonPlayer } from "./lesson-player";

type DraftNode = PersonalNode & {
  tempKey?: string;
};

export function PersonalRoadmapView({
  initialMap,
  lang,
}: {
  initialMap: PersonalRoadmap;
  lang: Locale;
}) {
  const router = useRouter();
  const { start, busy: focusBusy } = useFocus();
  const t = (ar: string, en: string) => words(lang, ar, en);

  const [mapTitle, setMapTitle] = useState(initialMap.title);
  const [revision, setRevision] = useState(initialMap.revision);
  const [nodes, setNodes] = useState<DraftNode[]>(initialMap.nodes);
  const [edges, setEdges] = useState<PersonalEdge[]>(initialMap.edges);
  const [selectedId, setSelectedId] = useState<string>(
    initialMap.nodes.find((n) => !n.hidden)?.id ?? initialMap.nodes[0]?.id ?? "",
  );
  const [view, setView] = useState<"graph" | "list">("list");
  const [search, setSearch] = useState("");
  const [showHidden, setShowHidden] = useState(false);

  const [dirtyStructure, setDirtyStructure] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [structureMsg, setStructureMsg] = useState("");
  const [structureErr, setStructureErr] = useState("");
  const [conflictStale, setConflictStale] = useState(false);

  // New custom step form
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newRequired, setNewRequired] = useState(true);
  const [beforeStepId, setBeforeStepId] = useState("");
  const [linkAsPrereq, setLinkAsPrereq] = useState(true);

  // Per-node note drafts keyed strictly by nodeId to prevent cross-step races
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const n of initialMap.nodes) out[n.id] = n.note;
    return out;
  });
  const [noteStatus, setNoteStatus] = useState<
    Record<string, { state: "saving" | "saved" | "error"; text?: string }>
  >({});

  // Private resource form
  const [resTitle, setResTitle] = useState("");
  const [resUrl, setResUrl] = useState("");
  const [resChannel, setResChannel] = useState("");
  const [resLang, setResLang] = useState<"en" | "ar">("en");
  const [resBusy, setResBusy] = useState(false);
  const [resMsg, setResMsg] = useState("");

  // Step action feedback
  const [stepBusy, setStepBusy] = useState(false);
  const [stepStatus, setStepStatus] = useState("");
  const [stepError, setStepError] = useState("");

  function applyServerMap(next: PersonalRoadmap) {
    setMapTitle(next.title);
    setRevision(next.revision);
    setNodes(next.nodes);
    setEdges(next.edges);
    setDirtyStructure(false);
    setConflictStale(false);
    setNoteDrafts((prev) => {
      const merged: Record<string, string> = { ...prev };
      for (const n of next.nodes) {
        if (merged[n.id] === undefined) merged[n.id] = n.note;
      }
      return merged;
    });
    if (!next.nodes.some((n) => n.id === selectedId)) {
      const fallback = next.nodes.find((n) => !n.hidden) ?? next.nodes[0];
      if (fallback) setSelectedId(fallback.id);
    }
  }

  const moduleById = new Map<string, ModuleInfo>(
    initialMap.modules.map((m) => [m.id, m]),
  );

  const visibleOrAllowed = nodes.filter((n) => showHidden || !n.hidden);
  const query = search.trim().toLowerCase();
  const filtered = visibleOrAllowed.filter((n) => {
    if (!query) return true;
    const modTitle = n.moduleId
      ? (moduleById.get(n.moduleId)?.title ?? "")
      : "";
    return (
      n.title.toLowerCase().includes(query) ||
      n.description.toLowerCase().includes(query) ||
      modTitle.toLowerCase().includes(query)
    );
  });

  const selected =
    nodes.find((n) => n.id === selectedId) ?? visibleOrAllowed[0] ?? nodes[0];

  const progress = computePersonalProgress(nodes);

  const prereqEdgesForSelected = selected
    ? edges.filter((e) => e.target_id === selected.id)
    : [];
  const prereqSetForSelected = new Set(
    prereqEdgesForSelected.map((e) => e.source_id),
  );
  const prerequisites = prereqEdgesForSelected
    .map((e) => nodes.find((n) => n.id === e.source_id))
    .filter((n): n is DraftNode => !!n);

  function selectStep(id: string) {
    setSelectedId(id);
    setStepStatus("");
    setStepError("");
    setResMsg("");
  }

  function applyLayout(nextNodes: DraftNode[], nextEdges: PersonalEdge[]) {
    const ordered = [...nextNodes]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((n, idx) => ({ ...n, sortOrder: idx + 1 }));
    const coords = autoLayoutNodes(
      ordered.map((n) => ({ id: n.id, sort_order: n.sortOrder })),
      nextEdges,
    );
    return ordered.map((n) => ({
      ...n,
      x: coords[n.id]?.x ?? n.x,
      y: coords[n.id]?.y ?? n.y,
    }));
  }

  function moveStep(nodeId: string, delta: -1 | 1) {
    const sorted = [...nodes].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = sorted.findIndex((n) => n.id === nodeId);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;
    const copy = [...sorted];
    const [item] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, item);
    const relaid = applyLayout(
      copy.map((n, i) => ({ ...n, sortOrder: i + 1 })),
      edges,
    );
    setNodes(relaid);
    setDirtyStructure(true);
    setStructureMsg("");
    setStructureErr("");
  }

  function updateNodeField(
    nodeId: string,
    patch: Partial<
      Pick<
        DraftNode,
        "titleOverride" | "descriptionOverride" | "required" | "hidden"
      >
    >,
  ) {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        const nextTitleOverride =
          patch.titleOverride !== undefined
            ? patch.titleOverride
            : n.titleOverride;
        const nextDescOverride =
          patch.descriptionOverride !== undefined
            ? patch.descriptionOverride
            : n.descriptionOverride;
        return {
          ...n,
          ...patch,
          title: nextTitleOverride?.trim() || n.officialTitle || "Untitled step",
          description:
            nextDescOverride !== null && nextDescOverride !== undefined
              ? nextDescOverride
              : n.officialDescription,
        };
      }),
    );
    setDirtyStructure(true);
    setStructureMsg("");
    setStructureErr("");
  }

  function togglePrereq(targetId: string, sourceId: string) {
    const exists = edges.some(
      (e) => e.source_id === sourceId && e.target_id === targetId,
    );
    const nextEdges = exists
      ? edges.filter(
          (e) => !(e.source_id === sourceId && e.target_id === targetId),
        )
      : [
          ...edges,
          {
            id: `edge-${crypto.randomUUID()}`,
            source_id: sourceId,
            target_id: targetId,
          },
        ];
    setEdges(nextEdges);
    setNodes((prev) => applyLayout(prev, nextEdges));
    setDirtyStructure(true);
    setStructureMsg("");
    setStructureErr("");
  }

  async function saveStructure(
    overrideNodes?: DraftNode[],
    overrideEdges?: PersonalEdge[],
    focusCustomTitle?: string,
  ): Promise<boolean> {
    if (saveBusy) return false;
    setSaveBusy(true);
    setStructureMsg("");
    setStructureErr("");

    const activeNodes = overrideNodes ?? nodes;
    const activeEdges = overrideEdges ?? edges;

    try {
      const updated = (await mutate(
        `personal-roadmaps/${initialMap.id}`,
        "PATCH",
        {
          expectedRevision: revision,
          title: mapTitle.trim() || initialMap.title,
          nodes: activeNodes.map((n, idx) => ({
            ...(n.tempKey ? { tempKey: n.tempKey } : { id: n.id }),
            is_custom: n.isCustom,
            title_override: n.isCustom
              ? (n.titleOverride ?? n.title)
              : (n.titleOverride?.trim() || null),
            description_override: n.descriptionOverride,
            required: n.required,
            hidden: n.hidden,
            sort_order: idx + 1,
            pos_x: Math.round(n.x),
            pos_y: Math.round(n.y),
            module_id: n.moduleId,
          })),
          edges: activeEdges.map((e) => ({
            sourceRef: e.source_id,
            targetRef: e.target_id,
          })),
        },
      )) as PersonalRoadmap;

      const selectedWasTemp = activeNodes.find((n) => n.id === selectedId)?.tempKey;
      applyServerMap(updated);
      if (focusCustomTitle) {
        const addedNode = updated.nodes.find(
          (n) => n.isCustom && n.title === focusCustomTitle,
        );
        if (addedNode) setSelectedId(addedNode.id);
      } else if (selectedWasTemp) {
        const match =
          updated.nodes.find(
            (n) =>
              n.isCustom &&
              n.title === activeNodes.find((x) => x.id === selectedId)?.title,
          ) ?? updated.nodes[0];
        if (match) setSelectedId(match.id);
      }
      setStructureMsg(
        t("تم حفظ تغييرات المسار الشخصي.", "Personal roadmap changes saved."),
      );
      router.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictStale(true);
        setStructureErr(
          t(
            "تغيّر المسار في علامة تبويب أخرى. أعد تحميل أحدث نسخة ثم أعد المحاولة.",
            "This roadmap was updated elsewhere. Reload the latest version before saving.",
          ),
        );
      } else if (err instanceof ApiError && err.serverMessage) {
        setStructureErr(err.serverMessage);
      } else {
        setStructureErr(
          t("تعذّر حفظ التغييرات. تحقّق من الترابطات.", "Could not save roadmap changes."),
        );
      }
      return false;
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleAddCustomStep(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;

    const tempKey = `custom-${crypto.randomUUID()}`;
    const sorted = [...nodes].sort((a, b) => a.sortOrder - b.sortOrder);
    const insertIdx = beforeStepId
      ? sorted.findIndex((n) => n.id === beforeStepId)
      : sorted.length;
    const clampedIdx = insertIdx >= 0 ? insertIdx : sorted.length;
    const anchor = beforeStepId
      ? sorted.find((n) => n.id === beforeStepId)
      : sorted[sorted.length - 1];

    const customNode: DraftNode = {
      id: tempKey,
      tempKey,
      originNodeId: null,
      skillId: null,
      skillSlug: null,
      moduleId: anchor?.moduleId ?? initialMap.modules[0]?.id ?? null,
      isCustom: true,
      officialTitle: "",
      titleOverride: cleanTitle,
      title: cleanTitle,
      officialDescription: "",
      descriptionOverride: newDesc.trim(),
      description: newDesc.trim(),
      outcome: "",
      exercise: "",
      answerCheck: "",
      isCapstone: false,
      datasetDownloadable: false,
      required: newRequired,
      hidden: false,
      sortOrder: clampedIdx + 1,
      x: (anchor?.x ?? 0) + 120,
      y: anchor?.y ?? 100,
      state: "not_started",
      resources: [],
      note: "",
    };

    const nextList = [...sorted];
    nextList.splice(clampedIdx, 0, customNode);
    let nextEdges = [...edges];
    if (beforeStepId && linkAsPrereq) {
      nextEdges = [
        ...nextEdges,
        {
          id: `edge-${crypto.randomUUID()}`,
          source_id: tempKey,
          target_id: beforeStepId,
        },
      ];
    }

    const laidOut = applyLayout(
      nextList.map((n, i) => ({ ...n, sortOrder: i + 1 })),
      nextEdges,
    );

    const savedOk = await saveStructure(laidOut, nextEdges, cleanTitle);
    if (savedOk) {
      setNewTitle("");
      setNewDesc("");
      setNewRequired(true);
      setBeforeStepId("");
      setAddOpen(false);
    }
  }

  async function saveNoteForNode(targetNodeId: string) {
    const body = noteDrafts[targetNodeId] ?? "";
    setNoteStatus((prev) => ({
      ...prev,
      [targetNodeId]: { state: "saving" },
    }));
    try {
      await mutate(
        `personal-roadmaps/${initialMap.id}/nodes/${targetNodeId}/note`,
        "PUT",
        { body },
      );
      setNodes((prev) =>
        prev.map((n) => (n.id === targetNodeId ? { ...n, note: body } : n)),
      );
      setNoteStatus((prev) => ({
        ...prev,
        [targetNodeId]: {
          state: "saved",
          text: body.trim()
            ? t("تم حفظ الملاحظة.", "Note saved.")
            : t("تم مسح الملاحظة.", "Note cleared."),
        },
      }));
    } catch {
      // Unsaved text remains untouched in noteDrafts[targetNodeId]
      setNoteStatus((prev) => ({
        ...prev,
        [targetNodeId]: {
          state: "error",
          text: t(
            "تعذّر حفظ الملاحظة. النص محفوظ محلياً لإعادة المحاولة.",
            "Could not save note. Your unsaved text is preserved to retry.",
          ),
        },
      }));
    }
  }

  async function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || selected.tempKey) {
      setResMsg(
        t(
          "احفظ تغييرات المسار أولاً قبل إرفاق مصدر.",
          "Save roadmap changes before attaching a resource.",
        ),
      );
      return;
    }
    setResBusy(true);
    setResMsg("");
    try {
      const result = (await mutate(
        `personal-roadmaps/${initialMap.id}/nodes/${selected.id}/resources`,
        "POST",
        {
          expectedRevision: revision,
          title: resTitle.trim(),
          youtubeUrl: resUrl.trim(),
          channelName: resChannel.trim(),
          language: resLang,
        },
      )) as {
        revision: number;
        resource: {
          id: string;
          title: string;
          youtube_id: string;
          source_url: string;
          channel_name: string;
          language: string;
        };
      };

      setRevision(result.revision);
      const nextResource: PersonalResource = {
        id: result.resource.id,
        isPersonal: true,
        title: result.resource.title,
        youtube_id: result.resource.youtube_id,
        channel_name: result.resource.channel_name || "YouTube",
        language: result.resource.language,
        source_url: result.resource.source_url,
        role: "primary",
        link_verified_at: null,
        reviewed_at: null,
      };
      setNodes((prev) =>
        prev.map((n) =>
          n.id === selected.id
            ? {
                ...n,
                resources: [
                  nextResource,
                  ...n.resources.filter((r) => r.id !== nextResource.id),
                ],
              }
            : n,
        ),
      );
      setResTitle("");
      setResUrl("");
      setResChannel("");
      setResMsg(t("تمت إضافة المصدر الشخصي.", "Personal resource attached."));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictStale(true);
        setResMsg(
          t(
            "تغيّر المسار. أعد التحميل للمتابعة.",
            "Roadmap changed elsewhere. Reload latest version first.",
          ),
        );
      } else {
        setResMsg(
          err instanceof ApiError && err.serverMessage
            ? err.serverMessage
            : t(
                "تعذّر إضافة الرابط. تأكد من صحة رابط YouTube.",
                "Could not attach resource. Check the title and YouTube URL.",
              ),
        );
      }
    } finally {
      setResBusy(false);
    }
  }

  async function handleRemoveResource(resourceId: string) {
    if (!selected) return;
    setResBusy(true);
    setResMsg("");
    try {
      const result = (await mutate(
        `personal-roadmaps/${initialMap.id}/resources/${resourceId}`,
        "DELETE",
        { expectedRevision: revision },
      )) as { revision: number; removedId: string };
      setRevision(result.revision);
      setNodes((prev) =>
        prev.map((n) =>
          n.id === selected.id
            ? {
                ...n,
                resources: n.resources.filter((r) => r.id !== resourceId),
              }
            : n,
        ),
      );
      setResMsg(t("تم حذف المصدر الشخصي.", "Personal resource removed."));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictStale(true);
      }
      setResMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر حذف المصدر.", "Could not remove resource."),
      );
    } finally {
      setResBusy(false);
    }
  }

  async function reloadLatest() {
    setSaveBusy(true);
    try {
      const response = await fetch(
        `/api/v1/personal-roadmaps/${initialMap.id}`,
        { cache: "no-store" },
      );
      if (response.ok) {
        const json = (await response.json()) as { data: PersonalRoadmap };
        applyServerMap(json.data);
        setStructureErr("");
        setStructureMsg(t("تم تحديث أحدث نسخة.", "Reloaded latest version."));
      }
    } finally {
      setSaveBusy(false);
    }
  }

  const flowVisibleNodes = nodes.filter((n) => !n.hidden);
  const flowVisibleIds = new Set(flowVisibleNodes.map((n) => n.id));
  const rfNodes = flowVisibleNodes.map((n, i) => ({
    id: n.id,
    position: { x: n.x, y: n.y },
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    data: {
      label: (
        <span dir="auto">
          {String(i + 1).padStart(2, "0")} · {n.title}
          {n.state === "completed" ? " ✓" : ""}
        </span>
      ),
    },
    className: n.id === selected?.id ? "chosen" : "",
  }));

  const rfEdges = edges
    .filter(
      (e) => flowVisibleIds.has(e.source_id) && flowVisibleIds.has(e.target_id),
    )
    .map((e) => ({
      id: e.id,
      source: e.source_id,
      target: e.target_id,
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-edge)" },
    }));

  const currentNoteStatus = selected ? noteStatus[selected.id] : undefined;

  return (
    <>
      <div className="eyeline">
        <GitBranch size={17} />
        {t("مسار شخصي", "Personal roadmap")} · {t("مبني على الإصدار", "Source release")} v
        {initialMap.sourceVersion} · v{revision}
      </div>

      <div className="roadmap-title-row">
        <div>
          <h1 dir="auto">{mapTitle}</h1>
          <p className="intro">
            {t(
              "نسخة خاصة بك يمكن تعديلها وإضافة ملاحظات ومصادر خاصة دون المساس بالمسار الرسمي.",
              "Your private editable copy. Custom steps, notes, and resources stay private to your account.",
            )}
          </p>
        </div>
        <div className="roadmap-fork-actions">
          <Link
            className="secondary"
            href={`/roadmap?track=${encodeURIComponent(initialMap.trackSlug)}`}
          >
            <ArrowLeft size={16} />
            {t("العودة إلى المسار الرسمي", "Back to official roadmap")}
          </Link>
          <button
            type="button"
            className="secondary"
            onClick={() => setAddOpen((v) => !v)}
          >
            <Plus size={16} />
            {t("إضافة خطوة خاصة", "Add custom step")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={saveBusy || !dirtyStructure}
            onClick={() => void saveStructure()}
          >
            <Save size={16} />
            {t("حفظ تغييرات المسار", "Save changes")}
          </button>
        </div>
      </div>

      {conflictStale && (
        <div className="notice personal-conflict" role="alert">
          <span>
            {t(
              "توجد تعديلات أحدث على الخادم لهذا المسار.",
              "Newer changes exist on the server for this roadmap.",
            )}
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => void reloadLatest()}
          >
            <RefreshCw size={15} />
            {t("تحميل أحدث نسخة", "Reload latest")}
          </button>
        </div>
      )}

      {structureErr && !conflictStale && (
        <p className="notice" role="alert">
          {structureErr}
        </p>
      )}
      {structureMsg && (
        <p className="notice" role="status">
          {structureMsg}
        </p>
      )}

      {addOpen && (
        <form className="panel personal-add-form" onSubmit={handleAddCustomStep}>
          <h2>{t("إضافة خطوة مخصّصة", "Add a custom study step")}</h2>
          <div className="studio-fields">
            <label>
              <span>{t("عنوان الخطوة", "Step title")}</span>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
                maxLength={120}
                placeholder={t("مثال: تدريب SQL Joins", "e.g. Practice SQL joins")}
              />
            </label>
            <label>
              <span>{t("الوصف (اختياري)", "Description (optional)")}</span>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                maxLength={4000}
              />
            </label>
            <div className="personal-inline-grid">
              <label>
                <span>{t("وضعها قبل الخطوة", "Place before step (optional)")}</span>
                <select
                  value={beforeStepId}
                  onChange={(e) => setBeforeStepId(e.target.value)}
                >
                  <option value="">{t("في نهاية القائمة", "At end of list")}</option>
                  {nodes
                    .slice()
                    .sort((a, b) => a.sortOrder - b.sortOrder)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                </select>
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={newRequired}
                  onChange={(e) => setNewRequired(e.target.checked)}
                />
                <span>{t("خطوة مطلوبة في التقدّم", "Required for progress")}</span>
              </label>
              {beforeStepId && (
                <label className="studio-checkbox">
                  <input
                    type="checkbox"
                    checked={linkAsPrereq}
                    onChange={(e) => setLinkAsPrereq(e.target.checked)}
                  />
                  <span>
                    {t(
                      "ربطها كمتطلب سابق لتلك الخطوة",
                      "Link as prerequisite for that step",
                    )}
                  </span>
                </label>
              )}
            </div>
          </div>
          <div className="detail-actions">
            <button type="submit" className="primary" disabled={saveBusy}>
              <Plus size={16} />
              {t("إضافة وحفظ", "Add step")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setAddOpen(false)}
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      )}

      <div className="map-layout">
        <section className="panel map-panel">
          <div className="panel-title">
            <h2>{t("خريطة مساري", "My steps")}</h2>
            <span className="count" data-testid="personal-progress">
              {progress.completed} / {progress.total} ({progress.percent}%)
            </span>
          </div>

          <p className="personal-hint">
            {t(
              "الترتيب بالأسهم يغيّر تسلسل العرض فقط، أما المتطلبات السابقة فتحدد روابط الاعتماد في الخريطة.",
              "Moving steps up/down changes display order; prerequisites define dependency links on the graph.",
            )}
          </p>

          <div className="map-tools">
            <label className="search">
              <Search size={16} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("ابحث في خطواتك", "Filter steps")}
                aria-label={t("ابحث في خطواتك", "Filter steps")}
              />
            </label>
            <label className="studio-checkbox">
              <input
                type="checkbox"
                checked={showHidden}
                onChange={(e) => setShowHidden(e.target.checked)}
              />
              <span>{t("إظهار المخفية", "Show hidden")}</span>
            </label>
            <div className="view-switch">
              <button
                type="button"
                aria-label={t("عرض القائمة", "List view")}
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <List size={19} />
              </button>
              <button
                type="button"
                aria-label={t("عرض الخريطة", "Graph view")}
                aria-pressed={view === "graph"}
                onClick={() => setView("graph")}
              >
                <MapIcon size={19} />
              </button>
            </div>
          </div>

          {view === "graph" && !query && (
            <div dir="ltr" className="flow">
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                fitView
                minZoom={0.25}
                nodesDraggable={false}
                nodesConnectable={false}
                onNodeClick={(_, node) => selectStep(node.id)}
              >
                <Background />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          )}

          <div className="topic-list">
            {filtered
              .slice()
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((n, idx) => (
                <div key={n.id} className="personal-step-row">
                  <button
                    type="button"
                    className={
                      "personal-step-btn " +
                      (n.id === selected?.id ? "active" : "") +
                      (n.hidden ? " is-hidden" : "")
                    }
                    aria-pressed={n.id === selected?.id}
                    onClick={() => selectStep(n.id)}
                  >
                    <span className="node-num">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="topic-title" dir="auto">
                      {n.title}
                    </span>
                    <span className="topic-badges">
                      {n.isCustom && (
                        <span className="badge">
                          {t("مخصّص", "Custom")}
                        </span>
                      )}
                      {!n.required && (
                        <span className="badge">
                          {t("اختياري", "Optional")}
                        </span>
                      )}
                      {n.hidden && (
                        <span className="badge">
                          {t("مخفي", "Hidden")}
                        </span>
                      )}
                      {n.state === "completed" && (
                        <Check size={17} aria-label={t("مكتمل", "Completed")} />
                      )}
                    </span>
                  </button>
                  <div className="personal-row-order">
                    <button
                      type="button"
                      className="quiet"
                      aria-label={t(`تحريك ${n.title} لأعلى`, `Move ${n.title} up`)}
                      onClick={() => moveStep(n.id, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="quiet"
                      aria-label={t(`تحريك ${n.title} لأسفل`, `Move ${n.title} down`)}
                      onClick={() => moveStep(n.id, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                  </div>
                </div>
              ))}
            {!filtered.length && (
              <p className="empty">
                {t("لا توجد خطوات ظاهرة.", "No visible steps.")}
              </p>
            )}
          </div>
        </section>

        {selected && (
          <aside className="panel detail">
            <div className="eyeline">
              <BookOpen size={16} />
              {selected.isCustom
                ? t("خطوة مخصّصة", "Custom step")
                : t("مهارة منسوخة من المسار الرسمي", "Copied official skill")}
            </div>

            <h2 dir="auto">{selected.title}</h2>
            {selected.description && <p dir="auto">{selected.description}</p>}

            <div className="detail-actions">
              <button
                type="button"
                className="primary"
                disabled={stepBusy || Boolean(selected.tempKey)}
                onClick={async () => {
                  setStepBusy(true);
                  setStepStatus("");
                  setStepError("");
                  const nextState =
                    selected.state === "completed" ? "not_started" : "completed";
                  try {
                    await mutate(
                      `personal-roadmaps/${initialMap.id}/nodes/${selected.id}/progress`,
                      "PUT",
                      { state: nextState },
                    );
                    setNodes((prev) =>
                      prev.map((n) =>
                        n.id === selected.id ? { ...n, state: nextState } : n,
                      ),
                    );
                    router.refresh();
                  } catch {
                    setStepError(
                      t("تعذّر حفظ التقدّم.", "Could not update progress."),
                    );
                  } finally {
                    setStepBusy(false);
                  }
                }}
              >
                <Check size={17} />
                {selected.state === "completed"
                  ? t("إعادة فتح الخطوة", "Reopen step")
                  : t("تحديد كمكتملة", "Mark complete")}
              </button>

              <button
                type="button"
                className="secondary"
                disabled={stepBusy}
                onClick={async () => {
                  setStepBusy(true);
                  setStepStatus("");
                  setStepError("");
                  try {
                    await mutate(
                      "tasks",
                      "POST",
                      selected.isCustom || !selected.skillId
                        ? { title: selected.title }
                        : { title: selected.title, skillId: selected.skillId },
                      crypto.randomUUID(),
                    );
                    setStepStatus(
                      selected.isCustom
                        ? t(
                            "أُنشئت مهمة شخصية عادية في خطة اليوم.",
                            "Added an ordinary private task to Today’s plan.",
                          )
                        : t(
                            "أُضيفت المهارة إلى خطة اليوم.",
                            "Added to today’s plan.",
                          ),
                    );
                    router.refresh();
                  } catch {
                    setStepError(
                      t(
                        "تعذّر الإضافة إلى خطة اليوم.",
                        "Could not add to today’s plan.",
                      ),
                    );
                  } finally {
                    setStepBusy(false);
                  }
                }}
              >
                <CalendarPlus size={17} />
                {t("أضف إلى خطة اليوم", "Add to today's plan")}
              </button>

              <button
                type="button"
                className="secondary"
                disabled={focusBusy}
                onClick={() =>
                  void start(
                    !selected.isCustom && selected.skillId
                      ? { skillId: selected.skillId }
                      : { label: selected.title },
                  )
                }
              >
                <Play size={17} />
                {t("ابدأ التركيز", "Start focus")}
              </button>
            </div>

            {selected.isCustom && (
              <p className="personal-hint">
                {t(
                  "الخطوات المخصّصة تُضاف إلى خطة اليوم كمهمة خاصة عادية دون ربط رسمي.",
                  "Custom steps create an ordinary private task without linking an official skill ID.",
                )}
              </p>
            )}
            {stepStatus && <p role="status">{stepStatus}</p>}
            {stepError && <p role="alert">{stepError}</p>}

            {/* Customize step title, required/optional, hidden, and prerequisites */}
            <details className="personal-edit-box">
              <summary>{t("تعديل خصائص الخطوة والمتطلبات", "Edit step settings & prerequisites")}</summary>
              <div className="studio-fields">
                <label>
                  <span>
                    {selected.isCustom
                      ? t("عنوان الخطوة", "Step title")
                      : t("عنوان مخصّص (اختياري)", "Personal title override")}
                  </span>
                  <input
                    dir="auto"
                    value={
                      selected.titleOverride ??
                      (selected.isCustom ? selected.title : "")
                    }
                    placeholder={selected.officialTitle}
                    maxLength={120}
                    onChange={(e) =>
                      updateNodeField(selected.id, {
                        titleOverride: e.target.value,
                      })
                    }
                  />
                </label>

                <label>
                  <span>
                    {selected.isCustom
                      ? t("الوصف", "Description")
                      : t("وصف مخصّص (اتركه فارغاً لاستخدام الرسمي)", "Description override (optional)")}
                  </span>
                  <textarea
                    dir="auto"
                    rows={2}
                    value={
                      selected.descriptionOverride ??
                      (selected.isCustom ? selected.description : "")
                    }
                    placeholder={selected.officialDescription}
                    onChange={(e) =>
                      updateNodeField(selected.id, {
                        descriptionOverride: e.target.value || null,
                      })
                    }
                  />
                </label>

                <div className="personal-inline-grid">
                  <label className="studio-checkbox">
                    <input
                      type="checkbox"
                      checked={selected.required}
                      onChange={(e) =>
                        updateNodeField(selected.id, {
                          required: e.target.checked,
                        })
                      }
                    />
                    <span>{t("مطلوبة في النسبة", "Required step")}</span>
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      updateNodeField(selected.id, { hidden: !selected.hidden })
                    }
                  >
                    {selected.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
                    {selected.hidden
                      ? t("إظهار الخطوة", "Restore step")
                      : t("إخفاء الخطوة", "Hide step")}
                  </button>
                </div>

                <div>
                  <strong>{t("المتطلبات السابقة", "Prerequisites")}</strong>
                  <div className="prereq-checklist">
                    {nodes
                      .filter((other) => other.id !== selected.id)
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map((other) => (
                        <label key={other.id} className="studio-checkbox">
                          <input
                            type="checkbox"
                            checked={prereqSetForSelected.has(other.id)}
                            onChange={() => togglePrereq(selected.id, other.id)}
                          />
                          <span dir="auto">{other.title}</span>
                        </label>
                      ))}
                  </div>
                </div>

                <div className="detail-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={saveBusy || !dirtyStructure}
                    onClick={() => void saveStructure()}
                  >
                    <Save size={15} />
                    {t("حفظ التغييرات", "Save changes")}
                  </button>
                </div>
              </div>
            </details>

            {/* Prerequisites quick navigation */}
            {prerequisites.length > 0 && (
              <div className="prereq">
                <strong>{t("المتطلبات السابقة", "Prerequisites")}</strong>
                <div className="prereq-links">
                  {prerequisites.map((pre) => (
                    <button
                      type="button"
                      key={pre.id}
                      className="quiet"
                      onClick={() => selectStep(pre.id)}
                    >
                      <span dir="auto">{pre.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Plain-text private note isolated per node */}
            <div className="personal-note-box">
              <div className="panel-title">
                <h3>{t("ملاحظتي الخاصة", "Private note")}</h3>
                <button
                  type="button"
                  className="secondary"
                  disabled={currentNoteStatus?.state === "saving"}
                  onClick={() => void saveNoteForNode(selected.id)}
                >
                  <Save size={15} />
                  {t("حفظ الملاحظة", "Save note")}
                </button>
              </div>
              <textarea
                dir="auto"
                rows={4}
                maxLength={10000}
                aria-label={t("ملاحظتي الخاصة", "Private note")}
                placeholder={t(
                  "اكتب ملخصك أو خطتك لهذه الخطوة...",
                  "Write your private study note for this step...",
                )}
                value={noteDrafts[selected.id] ?? ""}
                onChange={(e) => {
                  const nodeKey = selected.id;
                  const val = e.target.value;
                  setNoteDrafts((prev) => ({ ...prev, [nodeKey]: val }));
                  setNoteStatus((prev) => {
                    const copy = { ...prev };
                    delete copy[nodeKey];
                    return copy;
                  });
                }}
              />
              {currentNoteStatus?.text && (
                <p
                  role={
                    currentNoteStatus.state === "error" ? "alert" : "status"
                  }
                >
                  {currentNoteStatus.text}
                </p>
              )}
            </div>

            {/* Resources & private YouTube adder */}
            {selected.resources.map((r) => (
              <div key={r.id} className="personal-resource-wrap">
                <LessonPlayer resource={r} lang={lang} />
                {r.isPersonal && (
                  <div className="personal-resource-bar">
                    <span className="badge">
                      {t("مصدر شخصي", "Personal resource")}
                    </span>
                    <button
                      type="button"
                      className="quiet"
                      disabled={resBusy}
                      onClick={() => void handleRemoveResource(r.id)}
                    >
                      <Trash2 size={14} />
                      {t("إزالة المصدر", "Remove resource")}
                    </button>
                  </div>
                )}
              </div>
            ))}

            <form
              className="personal-resource-form"
              onSubmit={handleAddResource}
            >
              <h3>{t("إضافة فيديو YouTube خاص", "Attach YouTube resource")}</h3>
              <label>
                <span>{t("عنوان الفيديو", "Resource title")}</span>
                <input
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  required
                  maxLength={160}
                  placeholder={t("مثال: شرح SQL Joins", "e.g. SQL Joins walkthrough")}
                />
              </label>
              <label>
                <span>{t("رابط أو معرّف YouTube", "YouTube URL or ID")}</span>
                <input
                  dir="ltr"
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  required
                  placeholder="https://www.youtube.com/watch?v=..."
                />
              </label>
              <div className="personal-inline-grid">
                <label>
                  <span>{t("القناة (اختياري)", "Channel (optional)")}</span>
                  <input
                    value={resChannel}
                    onChange={(e) => setResChannel(e.target.value)}
                    maxLength={120}
                  />
                </label>
                <label>
                  <span>{t("اللغة", "Language")}</span>
                  <select
                    value={resLang}
                    onChange={(e) =>
                      setResLang(e.target.value === "ar" ? "ar" : "en")
                    }
                  >
                    <option value="en">English</option>
                    <option value="ar">العربية</option>
                  </select>
                </label>
              </div>
              <button type="submit" className="secondary" disabled={resBusy}>
                <Plus size={15} />
                {t("إرفاق الفيديو", "Attach resource")}
              </button>
              {resMsg && <p role="status">{resMsg}</p>}
            </form>

            {selected.exercise && (
              <>
                <h3>{t("تمرين عملي", "Practice exercise")}</h3>
                <p dir="auto">{selected.exercise}</p>
              </>
            )}
            {selected.answerCheck && (
              <details className="answer-check">
                <summary>{t("تحقّق من إجابتك", "Check your answer")}</summary>
                <p dir="auto">{selected.answerCheck}</p>
              </details>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
