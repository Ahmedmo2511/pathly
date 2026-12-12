export type Priority = 0 | 1 | 2 | 3;

export type Task = {
  id: string;
  title: string;
  due_date: string;
  state: "open" | "completed";
  priority: Priority;
  estimate_seconds: number | null;
  sort_order: number;
  skill_id: string | null;
  revision: number;
};

export const PRIORITIES: Record<Priority, { ar: string; en: string }> = {
  0: { ar: "بدون أولوية", en: "None" },
  1: { ar: "منخفضة", en: "Low" },
  2: { ar: "متوسطة", en: "Medium" },
  3: { ar: "عالية", en: "High" },
};

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function compareTasks(a: Task, b: Task): number {
  if (a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function groupTasks(
  tasks: Task[],
  today: string,
): {
  overdue: Task[];
  today: Task[];
  upcoming: Task[];
} {
  const overdue: Task[] = [];
  const dueToday: Task[] = [];
  const upcoming: Task[] = [];

  for (const task of tasks) {
    if (task.due_date < today) {
      if (task.state === "open") overdue.push(task);
    } else if (task.due_date === today) {
      dueToday.push(task);
    } else {
      upcoming.push(task);
    }
  }

  overdue.sort(compareTasks);
  dueToday.sort(compareTasks);
  upcoming.sort(compareTasks);

  return { overdue, today: dueToday, upcoming };
}
