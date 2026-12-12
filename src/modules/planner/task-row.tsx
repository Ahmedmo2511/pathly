"use client";

import { useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CalendarArrowUp,
  Pencil,
  Play,
} from "lucide-react";
import { PRIORITIES, type Priority, type Task } from "./rules";
import { type Locale, words } from "@/shared/locale";

export type TaskPatch = {
  title: string;
  dueDate: string;
  priority: Priority;
  estimateSeconds: number | null;
};

export function TaskRow({
  task,
  lang,
  today,
  busy,
  showDueDate = false,
  canMoveUp = false,
  canMoveDown = false,
  onToggle,
  onSaveEdit,
  onMoveToTomorrow,
  onMoveOrder,
  onArchive,
  onStartFocus,
}: {
  task: Task;
  lang: Locale;
  today: string;
  busy: boolean;
  showDueDate?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onToggle: (task: Task) => void;
  onSaveEdit: (task: Task, patch: TaskPatch) => Promise<void>;
  onMoveToTomorrow: (task: Task) => void;
  onMoveOrder?: (task: Task, direction: "up" | "down") => void;
  onArchive: (task: Task) => void;
  onStartFocus: (task: Task) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [dueDate, setDueDate] = useState(task.due_date);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [estimateMinutes, setEstimateMinutes] = useState(
    task.estimate_seconds ? String(Math.round(task.estimate_seconds / 60)) : "",
  );
  const t = (ar: string, en: string) => words(lang, ar, en);

  function openEdit() {
    setTitle(task.title);
    setDueDate(task.due_date);
    setPriority(task.priority);
    setEstimateMinutes(
      task.estimate_seconds ? String(Math.round(task.estimate_seconds / 60)) : "",
    );
    setEditing(true);
  }

  if (editing) {
    return (
      <form
        className="task-edit"
        onSubmit={async (e) => {
          e.preventDefault();
          const trimmed = title.trim();
          if (!trimmed || busy) return;
          const mins = estimateMinutes.trim();
          const estimateSeconds = mins ? Number(mins) * 60 : null;
          try {
            await onSaveEdit(task, {
              title: trimmed,
              dueDate,
              priority,
              estimateSeconds,
            });
            setEditing(false);
          } catch {
            /* parent displays status */
          }
        }}
      >
        <div className="task-edit-fields">
          <label>
            {t("عنوان المهمة", "Task title")}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={160}
              disabled={busy}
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
        <div className="task-edit-actions">
          <button className="primary" type="submit" disabled={busy || !title.trim()}>
            {t("حفظ", "Save")}
          </button>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => setEditing(false)}
          >
            {t("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className={"task-row " + task.state}>
      <label className="task-check">
        <input
          type="checkbox"
          checked={task.state === "completed"}
          disabled={busy}
          onChange={() => onToggle(task)}
        />
        <bdi>{task.title}</bdi>
      </label>
      <div className="task-meta">
        {task.priority > 0 && (
          <span className={"badge priority-" + task.priority}>
            {PRIORITIES[task.priority][lang]}
          </span>
        )}
        {task.estimate_seconds !== null && (
          <span className="badge" dir="ltr">
            {Math.round(task.estimate_seconds / 60)} {t("د", "min")}
          </span>
        )}
        {showDueDate && task.due_date !== today && (
          <small dir="ltr">{task.due_date}</small>
        )}
      </div>
      <div className="task-actions">
        <button
          type="button"
          className="quiet icon-btn"
          disabled={busy}
          aria-label={t("ابدأ التركيز: ", "Start focus: ") + task.title}
          title={t("ابدأ التركيز", "Start focus")}
          onClick={() => onStartFocus(task)}
        >
          <Play size={16} />
        </button>
        {onMoveOrder && (
          <>
            <button
              type="button"
              className="quiet icon-btn"
              disabled={busy || !canMoveUp}
              aria-label={t("تحريك لأعلى: ", "Move up: ") + task.title}
              title={t("تحريك لأعلى", "Move up")}
              onClick={() => onMoveOrder(task, "up")}
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              className="quiet icon-btn"
              disabled={busy || !canMoveDown}
              aria-label={t("تحريك لأسفل: ", "Move down: ") + task.title}
              title={t("تحريك لأسفل", "Move down")}
              onClick={() => onMoveOrder(task, "down")}
            >
              <ArrowDown size={16} />
            </button>
          </>
        )}
        {task.state === "open" && task.due_date <= today && (
          <button
            type="button"
            className="quiet icon-btn"
            disabled={busy}
            aria-label={t("نقل إلى الغد: ", "Move to tomorrow: ") + task.title}
            title={t("نقل إلى الغد", "Move to tomorrow")}
            onClick={() => onMoveToTomorrow(task)}
          >
            <CalendarArrowUp size={16} />
          </button>
        )}
        <button
          type="button"
          className="quiet icon-btn"
          disabled={busy}
          aria-label={t("تعديل: ", "Edit: ") + task.title}
          title={t("تعديل", "Edit")}
          onClick={openEdit}
        >
          <Pencil size={16} />
        </button>
        <button
          type="button"
          className="quiet icon-btn"
          disabled={busy}
          aria-label={t("أرشفة: ", "Archive: ") + task.title}
          title={t("أرشفة", "Archive")}
          onClick={() => onArchive(task)}
        >
          <Archive size={16} />
        </button>
      </div>
    </div>
  );
}
