"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { addDays, groupTasks, PRIORITIES, type Priority, type Task } from "./rules";
import { TaskRow, type TaskPatch } from "./task-row";
import { useFocus } from "@/modules/focus/focus-provider";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

export function TaskBoard({
  tasks,
  today,
  lang,
}: {
  tasks: Task[];
  today: string;
  lang: Locale;
}) {
  const router = useRouter();
  const { start } = useFocus();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [priority, setPriority] = useState<Priority>(0);
  const [estimateMinutes, setEstimateMinutes] = useState("");
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const key = useRef("");
  const [visibleTasks, showState] = useOptimistic(
    tasks,
    (rows, update: Pick<Task, "id" | "state">) =>
      rows.map((row) =>
        row.id === update.id ? { ...row, state: update.state } : row,
      ),
  );
  const t = (ar: string, en: string) => words(lang, ar, en);

  function save(action: () => Promise<void>) {
    setMessage("");
    startTransition(async () => {
      try {
        await action();
      } catch (err) {
        setMessage(
          err instanceof Error && err.message === "409"
            ? t(
                "تعدّلت المهمة. راجع أحدث نسخة.",
                "This task changed. Check the refreshed plan.",
              )
            : t("تعذّر الحفظ. حاول مجدداً.", "Could not save. Try again."),
        );
      } finally {
        router.refresh();
      }
    });
  }

  const { overdue, today: todayTasks, upcoming } = groupTasks(
    visibleTasks,
    today,
  );
  const tomorrow = addDays(today, 1);

  const upcomingDates: { date: string; items: Task[] }[] = [];
  for (const item of upcoming) {
    const last = upcomingDates[upcomingDates.length - 1];
    if (last && last.date === item.due_date) last.items.push(item);
    else upcomingDates.push({ date: item.due_date, items: [item] });
  }

  const handleToggle = (task: Task) =>
    save(async () => {
      const state = task.state === "completed" ? "open" : "completed";
      showState({ id: task.id, state });
      await mutate("tasks/" + task.id, "PATCH", {
        state,
        expectedRevision: task.revision,
      });
    });

  const handleEdit = (task: Task, patch: TaskPatch) =>
    new Promise<void>((resolve, reject) => {
      setMessage("");
      startTransition(async () => {
        try {
          await mutate("tasks/" + task.id, "PATCH", {
            expectedRevision: task.revision,
            ...patch,
          });
          resolve();
        } catch (err) {
          setMessage(
            err instanceof Error && err.message === "409"
              ? t(
                  "تعدّلت المهمة. راجع أحدث نسخة.",
                  "This task changed. Check the refreshed plan.",
                )
              : t("تعذّر الحفظ. حاول مجدداً.", "Could not save. Try again."),
          );
          reject(err);
        } finally {
          router.refresh();
        }
      });
    });

  const handleMoveToTomorrow = (task: Task) =>
    save(async () => {
      await mutate("tasks/" + task.id, "PATCH", {
        dueDate: tomorrow,
        expectedRevision: task.revision,
      });
    });

  const handleMoveOrder = (task: Task, direction: "up" | "down") =>
    save(async () => {
      await mutate("tasks/" + task.id, "PATCH", {
        move: direction,
        expectedRevision: task.revision,
      });
    });

  const handleArchive = (task: Task) =>
    save(async () => {
      await mutate("tasks/" + task.id, "DELETE", {
        expectedRevision: task.revision,
      });
    });

  const startTaskFocus = (task: Task) =>
    void start({
      taskId: task.id,
      ...(task.skill_id ? { skillId: task.skill_id } : {}),
    });

  return (
    <div className="tasks-board">
      <section className="panel">
        <form
          className="task-create-form"
          aria-label={t("إنشاء مهمة", "Create task")}
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim() || busy) return;
            if (!key.current) key.current = crypto.randomUUID();
            const mins = estimateMinutes.trim();
            const estimateSeconds = mins ? Number(mins) * 60 : undefined;
            void save(async () => {
              await mutate(
                "tasks",
                "POST",
                {
                  title,
                  dueDate,
                  priority,
                  ...(estimateSeconds !== undefined ? { estimateSeconds } : {}),
                },
                key.current,
              );
              key.current = "";
              setTitle("");
              setDueDate(today);
              setPriority(0);
              setEstimateMinutes("");
            });
          }}
        >
          <div className="task-create-fields">
            <label>
              {t("عنوان المهمة", "New task title")}
              <input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  key.current = "";
                }}
                maxLength={160}
                required
                disabled={busy}
                placeholder={t(
                  "ماذا تودّ أن تنجز؟",
                  "What would you like to accomplish?",
                )}
              />
            </label>
            <label>
              {t("تاريخ الاستحقاق", "Due date")}
              <input
                type="date"
                dir="ltr"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
                disabled={busy}
              />
            </label>
            <label>
              {t("الأولوية", "Priority")}
              <select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) as Priority)}
                disabled={busy}
              >
                {([0, 1, 2, 3] as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITIES[p][lang]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("المدة المتوقعة (بالدقائق)", "Estimate (minutes)")}
              <input
                type="number"
                dir="ltr"
                min={1}
                max={1440}
                value={estimateMinutes}
                onChange={(e) => setEstimateMinutes(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          <button
            className="primary"
            type="submit"
            disabled={busy || !title.trim()}
          >
            <Plus size={18} />
            {t("إضافة مهمة", "Add task")}
          </button>
        </form>
        {message && (
          <p className="notice" role="alert">
            {message}
          </p>
        )}
      </section>

      {overdue.length > 0 && (
        <section className="panel">
          <div className="group-head">
            <h2>{t("مهام متأخرة", "Overdue")}</h2>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() =>
                save(async () => {
                  await mutate("tasks/reschedule-overdue", "POST", {});
                })
              }
            >
              {t("انقل المتأخر إلى اليوم", "Move overdue to today")}
            </button>
          </div>
          {overdue.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              lang={lang}
              today={today}
              busy={busy}
              showDueDate
              onToggle={handleToggle}
              onSaveEdit={handleEdit}
              onMoveToTomorrow={handleMoveToTomorrow}
              onArchive={handleArchive}
              onStartFocus={startTaskFocus}
            />
          ))}
        </section>
      )}

      <section className="panel">
        <div className="panel-title">
          <h2>{t("اليوم", "Today")}</h2>
          <span className="count">{todayTasks.length}</span>
        </div>
        {todayTasks.length === 0 ? (
          <p className="empty">
            {t(
              "لا توجد مهام مجدولة لليوم.",
              "No tasks scheduled for today.",
            )}
          </p>
        ) : (
          todayTasks.map((task, idx) => (
            <TaskRow
              key={task.id}
              task={task}
              lang={lang}
              today={today}
              busy={busy}
              canMoveUp={idx > 0}
              canMoveDown={idx < todayTasks.length - 1}
              onToggle={handleToggle}
              onSaveEdit={handleEdit}
              onMoveToTomorrow={handleMoveToTomorrow}
              onMoveOrder={handleMoveOrder}
              onArchive={handleArchive}
              onStartFocus={startTaskFocus}
            />
          ))
        )}
      </section>

      <section className="panel">
        <div className="panel-title">
          <h2>{t("القادمة", "Upcoming")}</h2>
          <span className="count">{upcoming.length}</span>
        </div>
        {upcomingDates.length === 0 ? (
          <p className="empty">
            {t("لا توجد مهام قادمة بعد.", "No upcoming tasks yet.")}
          </p>
        ) : (
          upcomingDates.map((bucket) => (
            <div key={bucket.date} className="task-group">
              <h3 dir="ltr">{bucket.date}</h3>
              {bucket.items.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  lang={lang}
                  today={today}
                  busy={busy}
                  onToggle={handleToggle}
                  onSaveEdit={handleEdit}
                  onMoveToTomorrow={handleMoveToTomorrow}
                  onArchive={handleArchive}
                  onStartFocus={startTaskFocus}
                />
              ))}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
