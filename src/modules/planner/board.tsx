"use client";
import { useState, type ReactNode } from "react";
import {
  CalendarClock,
  CalendarDays,
  CircleCheck,
  ClockAlert,
} from "lucide-react";
import { type Locale, words } from "@/shared/locale";
import { addDays, groupTasks, type Task } from "./rules";

export function Board({
  tasks,
  today,
  lang,
  busy,
  order,
  render,
  move,
}: {
  tasks: Task[];
  today: string;
  lang: Locale;
  busy: boolean;
  order: string;
  render: (tasks: Task[]) => ReactNode;
  move: (task: Task, state: Task["state"], dueDate: string) => void;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState("");
  const active = tasks.find((task) => task.id === drag);
  const groups = groupTasks(
    tasks.filter((task) => task.state === "open"),
    today,
  );
  const lanes = [
    {
      id: "overdue",
      title: t("متأخرة", "Overdue"),
      icon: ClockAlert,
      items: groups.overdue,
    },
    {
      id: "today",
      title: t("اليوم", "Today"),
      icon: CalendarDays,
      items: groups.today,
    },
    {
      id: "later",
      title: t("القادمة", "Upcoming"),
      icon: CalendarClock,
      items: groups.upcoming,
    },
    {
      id: "done",
      title: t("مكتملة", "Completed"),
      icon: CircleCheck,
      items: tasks
        .filter((task) => task.state === "completed")
        .sort((a, b) => b.due_date.localeCompare(a.due_date)),
    },
  ];
  function clear() {
    setDrag(null);
    setOver("");
  }
  return (
    <>
      <p className="board-hint">
        {t(
          "اسحب المهمة إلى اليوم أو القادمة (غدًا) أو مكتملة، أو استخدم خيارات المهمة.",
          "Drag to Today, Upcoming (tomorrow) or Completed, or use task options.",
        )}
      </p>
      <div className="plan-lanes">
        {lanes.map(({ id, title, items, icon: Icon }) => {
          if (id === "overdue" && !items.length) return null;
          if (order !== "manual")
            items.sort((a, b) =>
              order === "priority"
                ? b.priority - a.priority
                : a.title.localeCompare(b.title, lang),
            );
          const accepts =
            active && !busy && id !== "overdue" && !items.includes(active);
          return (
            <section
              key={id}
              aria-label={title}
              className="plan-lane"
              data-lane={id}
              data-over={over === id}
              onDragOver={(event) => {
                if (accepts) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setOver(id);
                }
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setOver("");
              }}
              onDrop={(event) => {
                event.preventDefault();
                clear();
                if (!accepts || !active) return;
                move(
                  active,
                  id === "done" ? "completed" : "open",
                  id === "done"
                    ? active.due_date
                    : id === "today"
                      ? today
                      : addDays(today, 1),
                );
              }}
            >
              <h2>
                <Icon size={18} />
                {title}
                <span className="count">{items.length}</span>
              </h2>
              {items.length ? (
                items.map((task) => (
                  <div
                    className="board-card"
                    key={task.id}
                    draggable={!busy}
                    data-dragging={drag === task.id}
                    onDragStart={(event) => {
                      if (
                        (event.target as HTMLElement).closest("form,dialog") ||
                        event.currentTarget.querySelector("form,dialog")
                      ) {
                        event.preventDefault();
                        return;
                      }
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(
                        "application/x-focuzzz-task",
                        task.id,
                      );
                      setDrag(task.id);
                    }}
                    onDragEnd={clear}
                  >
                    {render([task])}
                  </div>
                ))
              ) : (
                <p className="lane-empty">
                  {id === "done"
                    ? t(
                        "تظهر المهام المكتملة هنا.",
                        "Completed tasks appear here.",
                      )
                    : t("لا توجد مهام", "No tasks here")}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
