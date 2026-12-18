import { useSyncExternalStore } from "react";

// Light / dark theme. index.html sets <html data-theme> before the first paint (saved
// choice, else the device setting); this keeps it in sync and lets the TV switch it.

export type Theme = "light" | "dark";
const KEY = "rg.theme";
const listeners = new Set<() => void>();
const current = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  document.documentElement.dataset.theme = t;
  listeners.forEach((l) => l());
}

// No saved choice yet: follow the device when it switches between light and dark.
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
  if (localStorage.getItem(KEY)) return;
  document.documentElement.dataset.theme = e.matches ? "dark" : "light";
  listeners.forEach((l) => l());
});

export const useTheme = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    current,
  );
