"use client";
import { useSyncExternalStore } from "react";
import type { Task } from "./rules";
const key = "focuzzz-guest-tasks";
const empty: Task[] = [];
let raw: string | null = null,
  cached: Task[] = empty;
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(key, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(key, cb);
  };
}
function getTasks() {
  try {
    const value = localStorage.getItem(key);
    if (raw !== value) {
      const items = JSON.parse(value || "[]");
      cached = Array.isArray(items)
        ? items.filter(
            (task) =>
              typeof task?.id === "string" &&
              typeof task.title === "string" &&
              typeof task.due_date === "string",
          )
        : empty;
      raw = value;
    }
    return cached;
  } catch {
    return empty;
  }
}
export function useLocalTasks(enabled: boolean) {
  return useSyncExternalStore(
    subscribe,
    enabled ? getTasks : () => empty,
    () => empty,
  );
}
export function saveLocal(tasks: Task[]) {
  localStorage.setItem(key, JSON.stringify(tasks));
  window.dispatchEvent(new Event(key));
}
export function localDate() {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function useLocalDay(fallback: string) {
  return useSyncExternalStore(subscribe, localDate, () => fallback);
}
