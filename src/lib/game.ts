import { useEffect, useState, useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import type { ClientToServer, LobbyView, ServerToClient } from "../../shared/types.ts";
import { getAvatar, getLastLobby, getName, isTvPath, playerId, screenId, setLastLobby } from "./storage.ts";

export const socket: Socket<ServerToClient, ClientToServer> = io({ autoConnect: true });

interface Store {
  view: LobbyView | null;
  offset: number; // serverNow - clientNow
  connected: boolean;
  synced: boolean; // the server has sent our state since the last (re)connect
  kicked: boolean;
}
let store: Store = { view: null, offset: 0, connected: false, synced: false, kicked: false };
const subs = new Set<() => void>();
function set(patch: Partial<Store>) {
  store = { ...store, ...patch };
  subs.forEach((f) => f());
}

let poolCountRef = () => 0;
export function registerPoolCount(fn: () => number) {
  poolCountRef = fn;
}

/**
 * The lobby we just left or were kicked from. A state update the server sent just before
 * it processed our leave can still arrive afterwards; it must not pull us back in.
 */
let leftCode: string | null = null;

socket.on("state", (v) => {
  if (v.code === leftCode) return;
  set({ view: v, synced: true, offset: v.serverNow - Date.now() });
  setLastLobby(v.code);
});
socket.on("kicked", () => {
  leftCode = store.view?.code ?? leftCode;
  setLastLobby(null);
  set({ view: null, kicked: true });
});
socket.on("disconnect", () => set({ connected: false, synced: false }));
socket.on("connect", () => {
  set({ connected: true });
  // Rejoin our seat after a refresh or a dropped connection.
  const code = store.view?.code ?? getLastLobby();
  const asTv = isTvPath();
  if (code)
    socket.emit(
      "join",
      asTv
        ? { code, playerId: screenId(), role: "screen" }
        : { code, playerId: playerId(), name: getName(), avatar: getAvatar(), poolCount: poolCountRef() },
      (r) => {
      if (!r.ok) {
        setLastLobby(null);
        set({ view: null });
      }
      },
    );
});

export function useGame(): Store {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => store,
  );
}

export function leaveLobby() {
  leftCode = store.view?.code ?? null;
  socket.emit("leave");
  setLastLobby(null);
  set({ view: null });
}

export function clearKicked() {
  set({ kicked: false });
}

/** Seconds left until the server deadline, ticking ~4×/s. */
export function useCountdown(deadline: number | null, offset: number): { left: number; frac: number } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const [total, setTotal] = useState(1);
  useEffect(() => {
    if (deadline) setTotal(Math.max(1, deadline - (Date.now() + offset)));
  }, [deadline]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!deadline) return { left: 0, frac: 0 };
  const ms = Math.max(0, deadline - (now + offset));
  return { left: Math.ceil(ms / 1000), frac: Math.min(1, ms / total) };
}

export function emitAck<E extends "host" | "join">(event: E, payload: Parameters<ClientToServer[E]>[0]): Promise<string> {
  return new Promise((resolve, reject) => {
    (socket.emit as any)(event, payload, (r: any) => {
      if (!r.ok) return reject(new Error(r.error));
      if (r.code === leftCode) leftCode = null; // deliberately joining it again is fine
      resolve(r.code);
    });
  });
}
