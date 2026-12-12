"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, ListChecks } from "lucide-react";
import { addDays, groupTasks, type Task } from "./rules";
import { TaskRow, type TaskPatch } from "./task-row";
import { useFocus } from "@/modules/focus/focus-provider";
import { mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

export function DailyPlan({
  tasks,
  today,
  lang,
}: {
  tasks: Task[];
  today: string;
  lang: Locale;
}) {
  const router = useRouter(),
    [title, setTitle] = useState(""),
    [busy, startTransition] = useTransition(),
    [message, setMessage] = useState("");
  const { start } = useFocus();
  const [visibleTasks, showState] = useOptimistic(
    tasks,
    (rows, update: Pick<Task, "id" | "state">) =>
      rows.map((row) =>
        row.id === update.id ? { ...row, state: update.state } : row,
      ),
  );
  const key = useRef("");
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

  const { overdue, today: todayTasks } = groupTasks(visibleTasks, today);
  const done = todayTasks.filter((x) => x.state === "completed").length;
  const tomorrow = addDays(today, 1);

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

  return (
    <section className="panel plan">
      <div className="panel-title">
        <h2>
          <ListChecks size={23} />
          {t("مهامي", "My tasks")}
        </h2>
        <span className="count">
          {done} / {todayTasks.length}
        </span>
      </div>
      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim() || busy) return;
          if (!key.current) key.current = crypto.randomUUID();
          void save(async () => {
            await mutate("tasks", "POST", { title }, key.current);
            key.current = "";
            setTitle("");
          });
        }}
      >
        <input
          aria-label={t("مهمة جديدة", "New task")}
          placeholder={t(
            "ماذا تودّ أن تنجز اليوم؟",
            "What would you like to accomplish today?",
          )}
          value={title}
          maxLength={160}
          disabled={busy}
          onChange={(e) => {
            setTitle(e.target.value);
            key.current = "";
          }}
        />
        <button
          className="primary"
          disabled={busy || !title.trim()}
          aria-label={t("إضافة مهمة", "Add task")}
        >
          <Plus size={20} />
        </button>
      </form>
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}

      <div className="task-group">
        <h3>{t("مهام اليوم", "Today's tasks")}</h3>
        {todayTasks.length === 0 && (
          <p className="empty">
            {t(
              "أضف أول مهمة إلى خطة اليوم.",
              "Add your first task to today’s plan.",
            )}
          </p>
        )}
        {todayTasks.map((task, idx) => (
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
            onStartFocus={(item) =>
              void start({
                taskId: item.id,
                ...(item.skill_id ? { skillId: item.skill_id } : {}),
              })
            }
          />
        ))}
      </div>

      {overdue.length > 0 && (
        <div className="task-group">
          <div className="group-head">
            <h3>{t("مهام متأخرة", "Overdue tasks")}</h3>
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
              onStartFocus={(item) =>
                void start({
                  taskId: item.id,
                  ...(item.skill_id ? { skillId: item.skill_id } : {}),
                })
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
