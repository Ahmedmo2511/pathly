"use client";
import {
  useOptimistic,
  useRef,
  useState,
  useTransition,
  useEffect,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Columns3,
  List,
  ArrowRight,
  CalendarDays,
  Plus,
  Search,
  ListChecks,
  ChevronRight,
} from "lucide-react";
import { Board } from "./board";
import { usePreference } from "@/shared/preference";
import { useFocus } from "@/modules/focus/focus-provider";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import { TaskRow, type TaskPatch } from "./task-row";
import {
  addDays,
  PRIORITIES,
  type Task,
  type Priority,
  groupTasks,
} from "./rules";
import { saveLocal, useLocalDay, useLocalTasks } from "./local";

export function Planner({
  tasks,
  today: serverDay,
  lang,
  view = "board",
  date,
}: {
  tasks: Task[];
  today: string;
  lang: Locale;
  view?: "board" | "day" | "home";
  date?: string;
}) {
  const { authenticated, start } = useFocus();
  const local = useLocalTasks(!authenticated),
    localDay = useLocalDay(serverDay);
  const today = authenticated ? serverDay : localDay;
  const day = date ?? today;
  const [rows, toggle] = useOptimistic(
    authenticated ? tasks : local,
    (all, task: Task) => all.map((r) => (r.id === task.id ? task : r)),
  );
  const [busy, transition] = useTransition(),
    [error, setError] = useState(""),
    [query, search] = useState(""),
    [filter, apply] = useState("all"),
    [order, sort] = useState("manual");
  const [layout, chooseLayout] = usePreference("planner-layout", "list");
  const lanes = view === "board" && layout === "lanes";
  const router = useRouter(),
    key = useRef(""),
    form = useRef<HTMLFormElement>(null);
  const t = (ar: string, en: string) => words(lang, ar, en),
    home = view === "home",
    board = view === "board";
  useEffect(() => {
    if (new URLSearchParams(location.search).has("new"))
      form.current?.querySelector("input")?.focus();
  }, []);
  function save(action: () => Promise<void>) {
    setError("");
    transition(async () => {
      try {
        await action();
      } catch (e) {
        setError(
          e instanceof Error && e.message === "409"
            ? t(
                "تم تعديل المهمة. راجع الخطة.",
                "Task changed. Check the refreshed plan.",
              )
            : t("تعذر الحفظ. حاول مجدداً.", "Couldn’t save. Please try again."),
        );
      } finally {
        if (authenticated) router.refresh();
      }
    });
  }
  async function create(item: TaskPatch, id: string, skillId?: string | null) {
    if (authenticated) {
      await mutate(
        "tasks",
        "POST",
        {
          title: item.title,
          priority: item.priority,
          dueDate: item.dueDate,
          estimateSeconds: item.estimateSeconds ?? undefined,
          skillId: skillId ?? undefined,
        },
        id,
      );
    } else
      saveLocal([
        ...local,
        {
          id,
          title: item.title,
          state: "open",
          due_date: item.dueDate,
          priority: item.priority,
          estimate_seconds: item.estimateSeconds,
          revision: 1,
          sort_order: Math.max(0, ...local.map((r) => r.sort_order)) + 1,
          skill_id: null,
        },
      ]);
  }
  async function update(
    task: Task,
    patch: Partial<TaskPatch> & { state?: Task["state"] },
  ) {
    if (authenticated)
      await mutate("tasks/" + task.id, "PATCH", {
        expectedRevision: task.revision,
        ...patch,
      });
    else
      saveLocal(
        local.map((r) =>
          r.id !== task.id
            ? r
            : {
                ...r,
                title: patch.title ?? r.title,
                due_date: patch.dueDate ?? r.due_date,
                priority: patch.priority ?? r.priority,
                state: patch.state ?? r.state,
                estimate_seconds:
                  patch.estimateSeconds === undefined
                    ? r.estimate_seconds
                    : patch.estimateSeconds,
              },
        ),
      );
  }
  const shown = rows.filter(
    (r) =>
      r.title.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "completed"
          ? r.state === "completed"
          : filter === "open"
            ? r.state === "open"
            : filter === "today"
              ? r.due_date === today
              : filter === "upcoming"
                ? r.due_date > today
                : r.due_date < today && r.state === "open")),
  );
  const groups = groupTasks(shown, day);
  const done = groups.today.filter((r) => r.state === "completed").length;
  function render(list: Task[], reorder = false) {
    const manual = reorder && !query && filter === "all" && order === "manual";
    const sorted =
      lanes || order === "manual"
        ? list
        : [...list].sort(
            (a, b) =>
              a.due_date.localeCompare(b.due_date) ||
              (order === "priority"
                ? b.priority - a.priority
                : a.title.localeCompare(b.title)),
          );
    return sorted.map((row, i) => (
      <TaskRow
        task={row}
        key={row.id}
        lang={lang}
        busy={busy}
        today={today}
        showDueDate={row.due_date !== day}
        canMoveUp={i > 0}
        canMoveDown={i < list.length - 1}
        onMoveOrder={
          manual
            ? (task, move) =>
                save(async () => {
                  if (authenticated)
                    await mutate("tasks/" + task.id, "PATCH", {
                      expectedRevision: task.revision,
                      move,
                    });
                  else {
                    const other = list[move === "up" ? i - 1 : i + 1];
                    saveLocal(
                      local.map((r) =>
                        r.id === task.id
                          ? { ...r, sort_order: other.sort_order }
                          : r.id === other.id
                            ? { ...r, sort_order: task.sort_order }
                            : r,
                      ),
                    );
                  }
                })
            : undefined
        }
        onToggle={(task) =>
          save(async () => {
            const state = task.state === "open" ? "completed" : "open";
            toggle({ ...task, state });
            await update(task, { state });
          })
        }
        onSaveEdit={async (task, patch) => {
          setError("");
          try {
            await update(task, patch);
          } catch (err) {
            setError(
              t(
                "تعذر حفظ التغييرات",
                "Couldn’t save changes. Refresh and try again.",
              ),
            );
            throw err;
          } finally {
            if (authenticated) router.refresh();
          }
        }}
        onStartFocus={(task) =>
          void start(
            authenticated
              ? { taskId: task.id, skillId: task.skill_id ?? undefined }
              : { label: task.title },
          )
        }
        onMoveToTomorrow={(task) =>
          save(() => update(task, { dueDate: addDays(today, 1) }))
        }
        onDuplicate={(task) =>
          save(() =>
            create(
              {
                title: task.title,
                dueDate: task.due_date,
                priority: task.priority,
                estimateSeconds: task.estimate_seconds,
              },
              crypto.randomUUID(),
              task.skill_id,
            ),
          )
        }
        onArchive={(task) =>
          save(async () => {
            if (authenticated)
              await mutate("tasks/" + task.id, "DELETE", {
                expectedRevision: task.revision,
              });
            else saveLocal(local.filter((r) => r.id !== task.id));
          })
        }
      />
    ));
  }
  const empty = (
    <div className="task-empty">
      <div className="empty-plan" />
      <div>
        <strong>
          {query || filter !== "all"
            ? t("لا توجد نتائج", "No matching tasks")
            : t("ابدأ خطتك", "Your day starts here")}
        </strong>
        <p>
          {query || filter !== "all"
            ? t("جرّب تغيير البحث.", "Try a different search or filter.")
            : t("أضف مهمة للبدء.", "Add your first task to get started.")}
        </p>
      </div>
    </div>
  );
  const entry = (
    <form
      key={day}
      ref={form}
      className={board ? "task-create-form" : "quick-add"}
      aria-label={t("إنشاء مهمة", "Create task")}
      onChange={() => (key.current = "")}
      onSubmit={(e) => {
        e.preventDefault();
        const current = e.currentTarget,
          data = new FormData(current),
          title = String(data.get("title")).trim();
        if (!title || busy) return;
        if (!key.current) key.current = crypto.randomUUID();
        save(async () => {
          await create(
            {
              title,
              dueDate: String(data.get("dueDate") || day),
              priority: Number(data.get("priority")) as Priority,
              estimateSeconds: Number(data.get("estimate")) * 60 || null,
            },
            key.current,
          );
          key.current = "";
          current.reset();
          search("");
          apply("all");
        });
      }}
    >
      {board ? (
        <div className="task-create-fields">
          <label>
            {t("عنوان المهمة", "New task title")}
            <input
              required
              name="title"
              maxLength={160}
              disabled={busy}
              placeholder={t(
                "ماذا تود إنجازه؟",
                "What would you like to accomplish?",
              )}
            />
          </label>
          <label>
            {t("تاريخ الاستحقاق", "Due date")}
            <input
              required
              type="date"
              name="dueDate"
              defaultValue={day}
              disabled={busy}
            />
          </label>
          <label>
            {t("الأولوية", "Priority")}
            <select name="priority" disabled={busy}>
              {Object.entries(PRIORITIES).map(([id, name]) => (
                <option value={id} key={id}>
                  {name[lang]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("المدة المتوقعة بالدقائق", "Estimate (minutes)")}
            <input
              type="number"
              min={1}
              max={1440}
              name="estimate"
              disabled={busy}
            />
          </label>
        </div>
      ) : (
        <input
          name="title"
          disabled={busy}
          required
          maxLength={160}
          placeholder={t("ماذا تود أن تنجز اليوم؟", "Add a task for today…")}
          aria-label={t("مهمة جديدة", "New task")}
        />
      )}
      <button
        className="primary"
        disabled={busy}
        aria-label={t("إضافة مهمة", "Add task")}
      >
        <Plus size={19} />
        {board && t("إضافة مهمة", "Add task")}
      </button>
    </form>
  );
  return (
    <div className="tasks-board">
      {board && (
        <>
          <div className="planner-tools">
            <div
              className="segmented"
              role="group"
              aria-label={t("طريقة العرض", "Task view")}
            >
              <button
                className={!lanes ? "primary" : "quiet"}
                aria-pressed={!lanes}
                onClick={() => chooseLayout("list")}
              >
                <List size={17} />
                {t("قائمة", "List")}
              </button>
              <button
                className={lanes ? "primary" : "quiet"}
                aria-pressed={lanes}
                onClick={() => chooseLayout("lanes")}
              >
                <Columns3 size={17} />
                {t("لوحة", "Board")}
              </button>
            </div>
            <label>
              <Search size={18} />
              <input
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder={t("بحث", "Search tasks")}
                aria-label={t("بحث", "Search tasks")}
              />
            </label>
            <select
              aria-label={t("تصفية", "Filter")}
              value={filter}
              onChange={(e) => apply(e.target.value)}
            >
              {["all", "open", "today", "upcoming", "overdue", "completed"].map(
                (id, i) => (
                  <option key={id} value={id}>
                    {lang === "ar"
                      ? [
                          "الكل",
                          "مفتوحة",
                          "اليوم",
                          "القادمة",
                          "المتأخرة",
                          "مكتملة",
                        ][i]
                      : id[0].toUpperCase() + id.slice(1)}
                  </option>
                ),
              )}
            </select>
            <select
              aria-label={t("ترتيب", "Sort")}
              value={order}
              onChange={(e) => sort(e.target.value)}
            >
              <option value="manual">{t("يدوي", "Manual order")}</option>
              <option value="priority">{t("الأولوية", "By priority")}</option>
              <option value="title">{t("العنوان", "By title")}</option>
            </select>
            <Link className="secondary" href="/calendar">
              <CalendarDays size={18} />
              {t("التقويم", "Calendar")}
            </Link>
          </div>
          <section className="panel">{entry}</section>
        </>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {lanes ? (
        <>
          {shown.length === 0 && (query || filter !== "all") ? (
            <section className="panel">{empty}</section>
          ) : (
            <Board
              tasks={shown}
              today={today}
              lang={lang}
              busy={busy}
              render={render}
              order={order}
              move={(task, state, dueDate) =>
                save(async () => {
                  toggle({ ...task, state, due_date: dueDate });
                  await update(task, {
                    state,
                    ...(task.due_date !== dueDate ? { dueDate } : {}),
                  });
                })
              }
            />
          )}
          {!authenticated && (
            <p className="device-note">
              {t(
                "تُحفظ مهام الزائر على هذا الجهاز فقط.",
                "Guest tasks stay in this browser.",
              )}
            </p>
          )}
        </>
      ) : (
        <>
          {board && shown.length === 0 && filter !== "all" && (
            <section className="panel">{empty}</section>
          )}
          {(!board || filter === "all" || groups.today.length > 0) && (
            <section className="panel plan">
              <div className="panel-title">
                <h2>
                  <ListChecks size={21} />
                  {home
                    ? t("خطة اليوم", "Today’s plan")
                    : board
                      ? t("اليوم", "Today")
                      : day}
                  <span className="count">
                    {done} / {groups.today.length}
                  </span>
                </h2>
                {home && (
                  <Link className="card-link" href="/tasks">
                    {t("الكل", "View all")}
                    <ChevronRight size={16} />
                  </Link>
                )}
              </div>
              {!board && entry}
              {groups.today.length ? render(groups.today, true) : empty}
              {!authenticated && (
                <p className="device-note">
                  {t(
                    "تُحفظ مهام الزائر على هذا الجهاز فقط.",
                    "Guest tasks stay in this browser.",
                  )}
                </p>
              )}
            </section>
          )}
          {view !== "day" && groups.overdue.length > 0 && (
            <section className="panel">
              <div className="group-head">
                <h2>{t("متأخرة", "Overdue")}</h2>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    save(async () => {
                      if (authenticated)
                        await mutate("tasks/reschedule-overdue", "POST", {});
                      else
                        saveLocal(
                          local.map((r) =>
                            r.due_date < today && r.state === "open"
                              ? { ...r, due_date: today }
                              : r,
                          ),
                        );
                    })
                  }
                >
                  {t("نقل إلى اليوم", "Move overdue to today")}
                  <ArrowRight size={16} />
                </button>
              </div>
              {render(groups.overdue)}
            </section>
          )}
          {board && groups.upcoming.length > 0 && (
            <section className="panel">
              <div className="panel-title">
                <h2>{t("القادمة", "Upcoming")}</h2>
                <span className="count">{groups.upcoming.length}</span>
              </div>
              {render(groups.upcoming)}
            </section>
          )}
          {board &&
            ["all", "completed"].includes(filter) &&
            shown.some((r) => r.due_date < day && r.state === "completed") && (
              <section className="panel">
                <h2>{t("مكتملة", "Completed")}</h2>
                {render(
                  shown.filter(
                    (r) => r.due_date < day && r.state === "completed",
                  ),
                )}
              </section>
            )}
        </>
      )}
    </div>
  );
}
