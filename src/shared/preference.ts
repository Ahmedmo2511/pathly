"use client";
import { useSyncExternalStore } from "react";
const event = "focuzzz-preferences";
function subscribe(fn: () => void) {
  window.addEventListener(event, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(event, fn);
    window.removeEventListener("storage", fn);
  };
}
export function usePreference(key: string, fallback: string) {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem("focuzzz-" + key) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  function save(next: string) {
    try {
      localStorage.setItem("focuzzz-" + key, next);
      window.dispatchEvent(new Event(event));
    } catch {}
  }
  return [value, save] as const;
}
