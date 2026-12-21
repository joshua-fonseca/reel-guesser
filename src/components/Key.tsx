import { useEffect, useRef } from "react";

/** Runs `fn` when a letter key is pressed (once per press, and not for shortcuts like Ctrl+C). */
export function useKey(letter: string, fn: () => void, on = true): void {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === letter && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [letter, on]);
}

/** A little keyboard key, shown on a button that has a shortcut. */
export function Key({ letter }: { letter: string }) {
  return (
    <kbd className="key" title={`or press ${letter.toUpperCase()}`}>
      {letter.toUpperCase()}
    </kbd>
  );
}
