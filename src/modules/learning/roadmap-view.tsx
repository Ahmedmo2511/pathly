"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  Controls,
  Background,
  Position,
  MarkerType,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BookOpen,
  CalendarPlus,
  Check,
  Download,
  GitBranch,
  List,
  Map as MapIcon,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import { useFocus } from "@/modules/focus/focus-provider";
import { GuestInvite } from "@/modules/identity/guest-invite";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import type { ModuleInfo, Roadmap, Topic } from "./catalog";
import { LessonPlayer } from "./lesson-player";

export function RoadmapView({
  map,
  lang,
  authenticated = true,
  preview = false,
  existingPersonalRoadmapId = null,
  initial,
}: {
  map: Roadmap;
  lang: Locale;
  authenticated?: boolean;
  preview?: boolean;
  existingPersonalRoadmapId?: string | null;
  initial?: string;
}) {
  const [selected, select] = useState(initial ?? map.topics[0]?.id),
    [view, setView] = useState<"graph" | "list">("graph");
  const [search, find] = useState(""),
    [busy, setBusy] = useState(false),
    [forkBusy, setForkBusy] = useState(false),
    [error, setError] = useState(""),
    [added, setAdded] = useState(false);
  const forkKeyRef = useRef<string | null>(null);
  const { start, busy: focusBusy } = useFocus();
  const router = useRouter(),
    t = (ar: string, en: string) => words(lang, ar, en);

  const topic = map.topics.find((n) => n.id === selected) ?? map.topics[0];
  const moduleById = new Map<string, ModuleInfo>(
    map.modules.map((m) => [m.id, m]),
  );

  const query = search.trim().toLowerCase();
  const filtered = map.topics.filter((n) => {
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

  const required = map.topics.filter((n) => n.required);
  const done = required.filter((n) => n.state === "completed").length;

  const prereqCountByNode = new Map<string, number>();
  for (const e of map.edges) {
    prereqCountByNode.set(
      e.target_id,
      (prereqCountByNode.get(e.target_id) ?? 0) + 1,
    );
  }

  const prerequisites = map.edges
    .filter((e) => e.target_id === topic?.nodeId)
    .map((e) => map.topics.find((n) => n.nodeId === e.source_id))
    .filter((n): n is Topic => !!n);

  function open(id: string) {
    select(id);
    setError("");
    setAdded(false);
  }

  const nodes = map.topics.map((n, i) => ({
    id: n.nodeId,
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
    className: n.id === topic?.id ? "chosen" : "",
  }));

  const edges = map.edges.map((e) => ({
    id: e.id,
    source: e.source_id,
    target: e.target_id,
    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--flow-edge)" },
  }));

  const groupedModules: { module: ModuleInfo | null; items: Topic[] }[] = [];
  for (const mod of map.modules) {
    const items = filtered.filter((n) => n.moduleId === mod.id);
    if (items.length > 0) groupedModules.push({ module: mod, items });
  }
  const ungrouped = filtered.filter(
    (n) => !n.moduleId || !moduleById.has(n.moduleId),
  );
  if (ungrouped.length > 0) {
    groupedModules.push({ module: null, items: ungrouped });
  }

  const activeModule = topic?.moduleId
    ? moduleById.get(topic.moduleId)
    : undefined;

  return (
    <>
      {preview && (
        <p className="notice preview-banner" role="status">
          {t(
            "وضع المعاينة — هذا الإصدار مسودة ولم يُنشر للمتعلّمين بعد.",
            "Preview mode — this release is not yet published to learners.",
          )}
        </p>
      )}
      <div className="eyeline">
        <GitBranch size={17} />
        {preview
          ? t("معاينة المسار", "Roadmap preview")
          : t("المسار الرسمي", "Official roadmap")}{" "}
        · {t("الإصدار", "Version")} {map.version}
      </div>
      <div className="roadmap-title-row">
        <div>
          <h1 dir="auto">{map.track.title}</h1>
          <p className="intro" dir="auto">
            {map.track.description}
          </p>
        </div>
        {authenticated && !preview && (
          <div className="roadmap-fork-actions">
            {existingPersonalRoadmapId && (
              <Link
                className="secondary"
                href={`/my-roadmap/${existingPersonalRoadmapId}`}
              >
                <GitBranch size={16} />
                {t("افتح مساري الشخصي", "Open my roadmap")}
              </Link>
            )}
            <button
              type="button"
              className="primary"
              disabled={forkBusy}
              onClick={async () => {
                if (forkBusy) return;
                setForkBusy(true);
                setError("");
                const idempotencyKey =
                  forkKeyRef.current ?? crypto.randomUUID();
                forkKeyRef.current = idempotencyKey;
                try {
                  const created = (await mutate(
                    "personal-roadmaps",
                    "POST",
                    { releaseId: map.releaseId },
                    idempotencyKey,
                  )) as { id: string };
                  forkKeyRef.current = null;
                  router.push(`/my-roadmap/${created.id}`);
                } catch {
                  setError(
                    t(
                      "تعذّر إنشاء نسخة شخصية من المسار. حاول مرة أخرى.",
                      "Could not create a personal roadmap copy. Try again.",
                    ),
                  );
                } finally {
                  setForkBusy(false);
                }
              }}
            >
              <Sparkles size={16} />
              {t("تخصيص المسار", "Customize roadmap")}
            </button>
          </div>
        )}
      </div>
      <div className="map-layout">
        <section className="panel map-panel">
          <div className="panel-title">
            <h2>{t("خريطة المهارات", "Skill map")}</h2>
            <span className="count">
              {authenticated && !preview
                ? `${done} / ${required.length} ✓`
                : `${map.topics.length} ${t("مهارات", "skills")}`}
            </span>
          </div>
          <div className="map-tools">
            <label className="search">
              <Search size={16} />
              <input
                value={search}
                onChange={(e) => find(e.target.value)}
                placeholder={t(
                  "ابحث عن مهارة أو وحدة",
                  "Find a skill or module",
                )}
                aria-label={t(
                  "ابحث عن مهارة أو وحدة",
                  "Find a skill or module",
                )}
              />
            </label>
            <div className="view-switch">
              <button
                type="button"
                aria-label={t("عرض الخريطة", "Graph view")}
                aria-pressed={view === "graph"}
                onClick={() => setView("graph")}
              >
                <MapIcon size={19} />
              </button>
              <button
                type="button"
                aria-label={t("عرض القائمة", "List view")}
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <List size={19} />
              </button>
            </div>
          </div>
          {view === "graph" && !query && (
            <div dir="ltr" className="flow">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                fitView
                minZoom={0.25}
                nodesDraggable={false}
                nodesConnectable={false}
                onNodeClick={(_, node) => {
                  const n = map.topics.find((n) => n.nodeId === node.id);
                  if (n) open(n.id);
                }}
              >
                <Background />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          )}
          <div className="module-groups">
            {groupedModules.map((group) => (
              <div
                key={group.module?.id ?? "ungrouped"}
                className="module-group"
              >
                {group.module && (
                  <div className="module-heading">
                    <h3 dir="auto">{group.module.title}</h3>
                    {group.module.summary && (
                      <p dir="auto">{group.module.summary}</p>
                    )}
                  </div>
                )}
                <div className="topic-list">
                  {group.items.map((n) => {
                    const isStart = (prereqCountByNode.get(n.nodeId) ?? 0) === 0;
                    return (
                      <button
                        type="button"
                        key={n.id}
                        className={n.id === topic?.id ? "active" : ""}
                        aria-pressed={n.id === topic?.id}
                        onClick={() => open(n.id)}
                      >
                        <span className="node-num">
                          {String(map.topics.indexOf(n) + 1).padStart(2, "0")}
                        </span>
                        <span className="topic-title" dir="auto">
                          {n.title}
                        </span>
                        <span className="topic-badges">
                          {isStart && (
                            <span className="badge">
                              {t("نقطة بداية", "Start")}
                            </span>
                          )}
                          {!n.required && (
                            <span className="badge">
                              {t("اختياري", "Optional")}
                            </span>
                          )}
                          {n.isCapstone && (
                            <span className="badge priority-2">
                              {t("مشروع ختامي", "Capstone")}
                            </span>
                          )}
                          {n.state === "completed" && (
                            <Check
                              size={17}
                              aria-label={t("مكتمل", "Completed")}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {!filtered.length && (
              <p className="empty">
                {t("لا توجد مهارات مطابقة.", "No matching skills.")}
              </p>
            )}
          </div>
        </section>

        {topic && (
          <aside className="panel detail">
            <div className="eyeline">
              <BookOpen size={16} />
              {activeModule ? (
                <span dir="auto">{activeModule.title}</span>
              ) : (
                t("تفاصيل المهارة", "Skill details")
              )}
            </div>
            <div className="task-meta">
              <span className="badge">
                {topic.required
                  ? t("مهارة مطلوبة", "Required")
                  : t("اختياري", "Optional")}
              </span>
              {topic.isCapstone && (
                <span className="badge priority-2">
                  {t("المشروع النهائي", "Capstone")}
                </span>
              )}
            </div>
            <h2 dir="auto">{topic.title}</h2>
            <p dir="auto">{topic.description}</p>

            {topic.outcome && (
              <div className="prereq">
                <strong>{t("نتيجة التعلّم", "Learning outcome")}</strong>
                <p dir="auto">{topic.outcome}</p>
              </div>
            )}

            <div className="prereq">
              <strong>{t("المتطلبات السابقة", "Prerequisites")}</strong>
              {prerequisites.length ? (
                <div className="prereq-links">
                  {prerequisites.map((pre) => (
                    <button
                      type="button"
                      key={pre.id}
                      className="quiet"
                      onClick={() => open(pre.id)}
                    >
                      <span dir="auto">{pre.title}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p>{t("يمكنك البدء مباشرة.", "You can start here.")}</p>
              )}
            </div>

            {(topic.datasetDownloadable || topic.isCapstone) && (
              <div className="dataset-box">
                <strong>
                  {t("ملفات المشروع والبيانات", "Project dataset & starter kit")}
                </strong>
                <div className="dataset-links">
                  <a
                    className="secondary"
                    href="/curriculum/orders-pipeline/orders_raw.csv"
                    download
                  >
                    <Download size={15} />
                    orders_raw.csv
                  </a>
                  <a
                    className="secondary"
                    href="/curriculum/orders-pipeline/customers.csv"
                    download
                  >
                    <Download size={15} />
                    customers.csv
                  </a>
                  <a
                    className="secondary"
                    href="/curriculum/orders-pipeline/data_dictionary.md"
                    download
                  >
                    <Download size={15} />
                    data_dictionary.md
                  </a>
                  <a
                    className="secondary"
                    href="/curriculum/orders-pipeline/starter_pipeline.py"
                    download
                  >
                    <Download size={15} />
                    starter_pipeline.py
                  </a>
                </div>
                {topic.isCapstone && (
                  <details className="solution-box">
                    <summary>
                      {t(
                        "الحل المرجعي (يُفضّل فتحه بعد المحاولة)",
                        "Worked solution (spoiler — open after trying)",
                      )}
                    </summary>
                    <p>
                      {t(
                        "هذا الحل المرجعي يحسب 7 طلبات مقبولة (1941.00 EGP إجمالي و1701.00 EGP مدفوعة) عبر التشغيلين.",
                        "Reference Python + SQLite solution producing 7 stored orders (1941.00 EGP accepted, 1701.00 EGP paid) across both runs.",
                      )}
                    </p>
                    <a
                      className="text-link"
                      href="/curriculum/orders-pipeline/solution/reference_pipeline.py"
                      download
                    >
                      <Download size={14} />
                      {t("تنزيل الحل المرجعي", "Download reference_pipeline.py")}
                    </a>
                  </details>
                )}
              </div>
            )}

            <h3>{t("تمرين عملي", "Practice exercise")}</h3>
            <p dir="auto">{topic.exercise}</p>

            {topic.answerCheck && (
              <details className="answer-check">
                <summary>
                  {t("تحقّق من إجابتك", "Check your answer")}
                </summary>
                <p dir="auto">{topic.answerCheck}</p>
              </details>
            )}

            {topic.resources.map((r) => (
              <LessonPlayer key={r.id} resource={r} lang={lang} />
            ))}

            {!preview && (
              <>
                <div className="detail-actions">
                  {authenticated && (
                    <>
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await mutate(
                              "progress/skills/" + topic.id,
                              "PUT",
                              {
                                state:
                                  topic.state === "completed"
                                    ? "not_started"
                                    : "completed",
                              },
                            );
                            router.refresh();
                          } catch {
                            setError(
                              t(
                                "تعذّر حفظ التقدّم.",
                                "Could not save progress.",
                              ),
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <Check size={17} />
                        {topic.state === "completed"
                          ? t("إعادة فتح المهارة", "Reopen skill")
                          : t("تحديد كمكتملة", "Mark complete")}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          setAdded(false);
                          try {
                            await mutate(
                              "tasks",
                              "POST",
                              { title: topic.title, skillId: topic.id },
                              crypto.randomUUID(),
                            );
                            setAdded(true);
                            router.refresh();
                          } catch {
                            setError(
                              t(
                                "تعذّر إضافة المهارة إلى خطة اليوم.",
                                "Could not add skill to today's plan.",
                              ),
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <CalendarPlus size={17} />
                        {t("أضف إلى خطة اليوم", "Add to today's plan")}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    disabled={focusBusy}
                    onClick={() =>
                      void start(
                        authenticated
                          ? { skillId: topic.id }
                          : { label: topic.title },
                      )
                    }
                  >
                    <Play size={17} />
                    {t(
                      "ابدأ التركيز على هذه المهارة",
                      "Start focus on this skill",
                    )}
                  </button>
                </div>
                {!authenticated && <GuestInvite lang={lang} />}
                {added && (
                  <p role="status">
                    {t("أُضيفت إلى خطة اليوم.", "Added to today's plan.")}
                  </p>
                )}
                {error && <p role="alert">{error}</p>}
              </>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
