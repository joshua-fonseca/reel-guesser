import { useSyncExternalStore } from "react";

// "better lobby": the TV lobby moves some seats out of the ring into little scenes
// (pool, ping pong, a bed, a chair). A TV-only display choice, saved on this device; on unless turned off.

const KEY = "rg.betterLobby";
const listeners = new Set<() => void>();
const read = () => localStorage.getItem(KEY) !== "off";

export function setBetterLobby(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  listeners.forEach((l) => l());
}

export const useBetterLobby = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), read);
