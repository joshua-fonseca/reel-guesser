// Everything that lives on this device only.
import type { LikedReel } from "./parseLikes.ts";
import { EMOTES } from "../../shared/emotes.ts";

const K = { id: "rg.playerId", name: "rg.name", avatar: "rg.avatar", likes: "rg.likes", opts: "rg.importOpts", lobby: "rg.lobby" };

export const AVATARS = EMOTES.map((e) => e.id);

export function playerId(): string {
  let id = localStorage.getItem(K.id);
  if (!id) {
    id = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(K.id, id);
  }
  return id;
}

/** Separate id for when this device is the TV, so the same browser can also test as a player. */
export function screenId(): string {
  let id = localStorage.getItem("rg.screenId");
  if (!id) {
    id = "tv-" + (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
    localStorage.setItem("rg.screenId", id);
  }
  return id;
}

export const getName = () => localStorage.getItem(K.name) ?? "";
export const setName = (n: string) => localStorage.setItem(K.name, n);
// A saved avatar from before the emote list (an emoji) is replaced with a random emote.
export const getAvatar = () => {
  const saved = localStorage.getItem(K.avatar);
  return saved && AVATARS.includes(saved) ? saved : AVATARS[Math.floor(Math.random() * AVATARS.length)];
};
export const setAvatar = (a: string) => localStorage.setItem(K.avatar, a);

export interface ImportOpts {
  days: number; // 0 = all
  includePosts: boolean;
}
export const DEFAULT_IMPORT_OPTS: ImportOpts = { days: 30, includePosts: false };

/** Photo posts are switched off for now (reels only). Set to true to bring the option back. */
export const PHOTO_POSTS_ENABLED = false;

export function getLikes(): LikedReel[] {
  try {
    return JSON.parse(localStorage.getItem(K.likes) ?? "[]");
  } catch {
    return [];
  }
}
export function setLikes(likes: LikedReel[]) {
  const slim = likes.map((l) => ({ ...l, caption: l.caption?.slice(0, 220) }));
  try {
    localStorage.setItem(K.likes, JSON.stringify(slim));
  } catch {
    // Quota: drop captions and try again.
    localStorage.setItem(K.likes, JSON.stringify(slim.map(({ caption, ...r }) => r)));
  }
}
export function clearLikes() {
  localStorage.removeItem(K.likes);
}
export function getImportOpts(): ImportOpts {
  try {
    const o: ImportOpts = { ...DEFAULT_IMPORT_OPTS, ...JSON.parse(localStorage.getItem(K.opts) ?? "{}") };
    return PHOTO_POSTS_ENABLED ? o : { ...o, includePosts: false }; // phones that ticked it earlier
  } catch {
    return DEFAULT_IMPORT_OPTS;
  }
}
export const setImportOpts = (o: ImportOpts) => localStorage.setItem(K.opts, JSON.stringify(o));

export const getLastLobby = () => sessionStorage.getItem(K.lobby);
export const setLastLobby = (c: string | null) => (c ? sessionStorage.setItem(K.lobby, c) : sessionStorage.removeItem(K.lobby));
const onPath = (p: string) => location.pathname.replace(/\/+$/, "") === p;
export const isTvPath = () => onPath("/tv");
export const isDebugPath = () => onPath("/debug");

/** Reroll-phase picks survive a refresh. */
export interface PickState {
  key: string;
  picks: LikedReel[];
  reserve: LikedReel[];
}
export function getPickState(key: string): PickState | null {
  try {
    const s = JSON.parse(sessionStorage.getItem("rg.picks") ?? "null");
    return s?.key === key ? s : null;
  } catch {
    return null;
  }
}
export const setPickState = (s: PickState) => sessionStorage.setItem("rg.picks", JSON.stringify(s));

/* ---------- reels found to be deleted or private (thumbnail wouldn't load) ---------- */
const DEAD_KEY = "rg.dead";
let dead: Set<string> = (() => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(DEAD_KEY) ?? "[]"));
  } catch {
    return new Set<string>();
  }
})();
const deadListeners = new Set<() => void>();
export const getDead = () => dead;
export function subscribeDead(l: () => void) {
  deadListeners.add(l);
  return () => void deadListeners.delete(l);
}
export function addDead(code: string) {
  if (dead.has(code)) return;
  dead = new Set(dead).add(code);
  localStorage.setItem(DEAD_KEY, JSON.stringify([...dead].slice(-2000)));
  deadListeners.forEach((l) => l());
}
