import { useMemo, useSyncExternalStore } from "react";
import { addDead, getDead, subscribeDead, type ImportOpts } from "./storage.ts";
import { filterLikes, type LikedReel } from "./parseLikes.ts";

// Right after import, ask the server which reels are deleted or private (it can see
// Instagram's 404s; the phone can't). Those are added to the "dead" list, which the pool
// filters out, so they're never dealt and can't come back on a reroll. Each reel is
// checked once per phone; results are remembered.

const CHECKED_KEY = "rg.checked";
const BATCH = 100;

let checked: Set<string> = (() => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(CHECKED_KEY) ?? "[]"));
  } catch {
    return new Set<string>();
  }
})();

export type CheckStatus = { running: boolean; done: number; total: number; removed: number };
let status: CheckStatus = { running: false, done: 0, total: 0, removed: 0 };
const listeners = new Set<() => void>();
const update = (s: Partial<CheckStatus>) => {
  status = { ...status, ...s };
  listeners.forEach((l) => l());
};
export const useCheckStatus = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => status,
  );

const queue: string[] = [];
const queued = new Set<string>();
let working = false;

/**
 * Queue every code not checked yet; one worker sends them to the server in batches.
 * Safe to call as often as the pool changes: codes already queued aren't added again.
 */
export function checkReels(codes: string[]): void {
  const fresh = codes.filter((c) => !checked.has(c) && !queued.has(c) && !getDead().has(c));
  if (!fresh.length) return;
  for (const c of fresh) queued.add(c), queue.push(c);
  if (!working) {
    update({ running: true, done: 0, total: queue.length, removed: 0 });
    void work();
  } else update({ total: status.total + fresh.length });
}

async function work() {
  working = true;
  let removed = status.removed;
  while (queue.length) {
    const batch = queue.splice(0, BATCH);
    try {
      const r = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ codes: batch }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const { gone } = (await r.json()) as { gone: string[] };
      for (const c of batch) checked.add(c);
      localStorage.setItem(CHECKED_KEY, JSON.stringify([...checked].slice(-5000)));
      removed += gone.length;
      for (const c of gone) addDead(c);
    } catch {
      // Offline or an old server: give up for now (the reroll and round checks still
      // catch dead reels); these get retried the next time the pool changes.
      for (const c of [...batch, ...queue]) queued.delete(c);
      queue.length = 0;
      break;
    }
    for (const c of batch) queued.delete(c);
    update({ done: status.done + batch.length, removed });
  }
  working = false;
  update({ running: false, removed });
}

/**
 * The reels a player can actually be dealt: their likes in the chosen window, minus reels
 * known to be deleted or private. Private-account posts are also recognisable without
 * asking: their share codes are far longer than a normal 11-character shortcode.
 */
export function usePlayablePool(likes: LikedReel[], opts: ImportOpts): LikedReel[] {
  const dead = useSyncExternalStore(subscribeDead, getDead);
  return useMemo(() => filterLikes(likes, opts).filter((r) => !dead.has(r.code) && r.code.length <= 20), [likes, opts, dead]);
}
