import express from "express";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Readable } from "node:stream";
import { Server, type Socket } from "socket.io";
import { GameError, Lobby, makeCode } from "./lobby.ts";
import type { ClientToServer, ServerToClient } from "../shared/types.ts";
import { prefetch, resolveVideo, videoResolverAvailable } from "./video.ts";

const PORT = Number(process.env.PORT) || 3000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

const app = express();

/** LAN addresses, so the TV can show phones where to go even when opened as localhost. */
function lanUrls(): string[] {
  const out: string[] = [];
  for (const addrs of Object.values(networkInterfaces()))
    for (const a of addrs ?? []) if (a.family === "IPv4" && !a.internal) out.push(`http://${a.address}:${PORT}`);
  return out;
}
app.get("/api/info", (_req, res) => res.json({ urls: lanUrls(), publicUrl: process.env.PUBLIC_URL ?? null, video: videoResolverAvailable() }));
app.get("/api/video/:code", async (req, res) => {
  const url = await resolveVideo(req.params.code);
  // Hand the TV a same-origin stream URL: Instagram's CDN links are tied to the connection
  // that resolved them, so the browser fetching them directly gets refused.
  res.json({ url: url ? `/api/video/${req.params.code}/stream` : null });
});
app.get("/api/video/:code/stream", async (req, res) => {
  const url = await resolveVideo(req.params.code);
  if (!url) return res.sendStatus(404);
  try {
    const headers: Record<string, string> = {};
    if (req.headers.range) headers.range = String(req.headers.range);
    const upstream = await fetch(url, { headers });
    res.status(upstream.status);
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader("cache-control", "private, max-age=600");
    if (!upstream.body) return res.end();
    const body = Readable.fromWeb(upstream.body as any);
    req.on("close", () => body.destroy());
    body.on("error", () => res.end());
    body.pipe(res);
  } catch {
    if (!res.headersSent) res.sendStatus(502);
  }
});
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  app.get("/", (_req, res) => res.send("No build found. Run `npm run build`, or use `npm run dev` and open the Vite URL."));
}

const http = createServer(app);
const io = new Server<ClientToServer, ServerToClient>(http, { cors: { origin: true } });

const lobbies = new Map<string, Lobby>();
const timers = new Map<string, NodeJS.Timeout>();
/** socket.id → where that socket sits */
const seats = new Map<string, { code: string; playerId: string }>();

function socketsOf(code: string, playerId: string): Socket[] {
  const out: Socket[] = [];
  for (const [sid, s] of seats) if (s.code === code && s.playerId === playerId) {
    const sock = io.sockets.sockets.get(sid);
    if (sock) out.push(sock);
  }
  return out;
}

/** Push each player their personalised view, then (re)arm the phase timer. */
function sync(lobby: Lobby): void {
  const now = Date.now();
  lobby.lastActive = now;
  for (const id of [lobby.hostId, ...lobby.players.keys()]) for (const s of socketsOf(lobby.code, id)) s.emit("state", lobby.view(id, now));

  // Resolve the current + next couple of reels to direct video URLs ahead of time.
  if (lobby.phase === "watch" || lobby.phase === "guess" || lobby.phase === "reveal") prefetch(lobby.rounds.slice(lobby.roundIndex, lobby.roundIndex + 3).map((r) => r.code));

  clearTimeout(timers.get(lobby.code));
  if (lobby.deadline !== null) {
    timers.set(
      lobby.code,
      setTimeout(() => {
        if (lobby.tick(Date.now())) sync(lobby);
      }, Math.max(0, lobby.deadline - now) + 20),
    );
  }
}

function newCode(): string {
  let c = makeCode();
  while (lobbies.has(c)) c = makeCode();
  return c;
}

io.on("connection", (socket) => {
  const seat = () => seats.get(socket.id);
  const lobbyOf = () => {
    const s = seat();
    return s ? lobbies.get(s.code) : undefined;
  };

  /** Run a mutation on this socket's lobby; GameErrors are reported, then everyone is synced. */
  const act = (fn: (l: Lobby, me: string) => void, ack?: (r: any) => void) => {
    const l = lobbyOf();
    const s = seat();
    if (!l || !s) return ack?.({ ok: false, error: "Not in a lobby" });
    try {
      fn(l, s.playerId);
      ack?.({ ok: true });
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      ack?.({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
    sync(l);
  };

  const leaveCurrent = () => {
    const s = seat();
    if (!s) return;
    seats.delete(socket.id);
    socket.leave(s.code);
    const l = lobbies.get(s.code);
    if (l && socketsOf(s.code, s.playerId).length === 0) {
      l.setConnected(s.playerId, false);
      sync(l);
    }
  };

  socket.on("host", (p, ack) => {
    try {
      leaveCurrent();
      const code = newCode();
      const lobby = new Lobby(code, String(p.screenId), Date.now());
      lobbies.set(code, lobby);
      seats.set(socket.id, { code, playerId: String(p.screenId) });
      socket.join(code);
      ack({ ok: true, code });
      sync(lobby);
    } catch (e) {
      ack({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  socket.on("join", (p, ack) => {
    const code = String(p.code || "").toUpperCase().trim();
    const lobby = lobbies.get(code);
    if (!lobby) return ack({ ok: false, error: "No lobby with that code" });
    try {
      if (p.role === "screen") {
        if (String(p.playerId) !== lobby.hostId) throw new GameError("That lobby is hosted on another screen");
        lobby.setConnected(lobby.hostId, true);
      } else lobby.addPlayer({ id: String(p.playerId), name: p.name, avatar: p.avatar, poolCount: p.poolCount }, Date.now());
      const prev = seat();
      if (prev && (prev.code !== code || prev.playerId !== String(p.playerId))) leaveCurrent();
      seats.set(socket.id, { code, playerId: String(p.playerId) });
      socket.join(code);
      ack({ ok: true, code });
      sync(lobby);
    } catch (e) {
      ack({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  socket.on("leave", () => {
    const l = lobbyOf();
    const s = seat();
    if (l && s) {
      l.removePlayer(s.playerId);
      seats.delete(socket.id);
      socket.leave(s.code);
      sync(l);
    }
  });

  socket.on("poolCount", (n) => act((l, me) => l.setPoolCount(me, Number(n))));
  socket.on("settings", (patch) => act((l, me) => l.updateSettings(me, patch ?? {})));
  socket.on("start", (ack) => act((l, me) => l.start(me, Date.now()), ack));
  socket.on("picks", (reels) => act((l, me) => l.setPicks(me, reels)));
  socket.on("vote", (target) => act((l, me) => l.vote(me, String(target), Date.now())));
  socket.on("skip", () => act((l, me) => l.skip(me, Date.now())));
  socket.on("next", () => act((l, me) => l.next(me, Date.now())));
  socket.on("endGame", () => act((l, me) => l.endGame(me)));
  socket.on("backToLobby", () => act((l, me) => l.backToLobby(me)));
  socket.on("kick", (target) =>
    act((l, me) => {
      l.kick(me, String(target));
      for (const s of socketsOf(l.code, String(target))) {
        s.emit("kicked");
        seats.delete(s.id);
      }
    }),
  );

  socket.on("disconnect", leaveCurrent);
});

// Sweep lobbies nobody has touched for 30 min with nobody connected.
setInterval(() => {
  const now = Date.now();
  for (const [code, l] of lobbies) {
    if (l.connectedCount === 0 && now - l.lastActive > 30 * 60_000) {
      clearTimeout(timers.get(code));
      timers.delete(code);
      lobbies.delete(code);
    }
  }
}, 60_000).unref();

http.listen(PORT, "0.0.0.0", () => {
  console.log(`\n  Reel Guesser running on port ${PORT}`);
  console.log(`  TV (open on this laptop): http://localhost:${PORT}/tv`);
  for (const u of lanUrls()) console.log(`  Phones (same Wi-Fi):      ${u}`);
  console.log("");
});
