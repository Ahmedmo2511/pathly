"use client";

import { Modal } from "@/shared/modal";
import { useState } from "react";
import {
  Archive,
  Copy,
  ArrowDown,
  ArrowUp,
  Ellipsis,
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
  onDuplicate,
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
  onDuplicate?: (task: Task) => void;
  onArchive: (task: Task) => void;
  onStartFocus: (task: Task) => void;
}) {
  const [menu, showMenu] = useState(false);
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
      task.estimate_seconds
        ? String(Math.round(task.estimate_seconds / 60))
        : "",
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
          <button
            className="primary"
            type="submit"
            disabled={busy || !title.trim()}
          >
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
        <button
          type="button"
          className="quiet icon-btn"
          disabled={busy}
          aria-label={t("خيارات: ", "Options: ") + task.title}
          title={t("خيارات المهمة", "Task options")}
          onClick={() => showMenu(true)}
        >
          <Ellipsis size={19} />
        </button>
        {menu && (
          <Modal
            title={task.title}
            close={() => showMenu(false)}
            closeLabel={t("إغلاق", "Close")}
          >
            <div
              className="task-options"
              onClick={(e) => {
                if ((e.target as Element).closest("button")) showMenu(false);
              }}
            >
              <button className="quiet" onClick={openEdit}>
                <Pencil size={18} />
                {t("تعديل أو تغيير الموعد", "Edit or reschedule")}
              </button>
              {task.state === "open" && task.due_date <= today && (
                <button
                  className="quiet"
                  onClick={() => onMoveToTomorrow(task)}
                >
                  <CalendarArrowUp size={18} />
                  {t("نقل إلى الغد", "Move to tomorrow")}
                </button>
              )}
              {onDuplicate && (
                <button className="quiet" onClick={() => onDuplicate(task)}>
                  <Copy size={18} />
                  {t("نسخ", "Duplicate")}
                </button>
              )}
              {onMoveOrder && (
                <>
                  <button
                    className="quiet"
                    disabled={!canMoveUp}
                    onClick={() => onMoveOrder(task, "up")}
                  >
                    <ArrowUp size={18} />
                    {t("تحريك لأعلى", "Move up")}
                  </button>
                  <button
                    className="quiet"
                    disabled={!canMoveDown}
                    onClick={() => onMoveOrder(task, "down")}
                  >
                    <ArrowDown size={18} />
                    {t("تحريك لأسفل", "Move down")}
                  </button>
                </>
              )}
              <button className="quiet" onClick={() => onArchive(task)}>
                <Archive size={18} />
                {t("أرشفة", "Archive")}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}
