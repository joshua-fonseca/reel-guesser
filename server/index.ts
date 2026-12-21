import express from "express";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { Readable } from "node:stream";
import { execFileSync } from "node:child_process";
import { Server, type Socket } from "socket.io";
import { clock, wakeAt } from "./clock.ts";
import { GameError, Lobby, makeCode } from "./lobby.ts";
import type { ClientToServer, ServerToClient } from "../shared/types.ts";
import { checkVideoResolver, isUnavailable, prefetch, resolveVideo, videoResolverAvailable } from "./video.ts";
const YTDLP_VERSION = checkVideoResolver();

const PORT = Number(process.env.PORT) || 3000;
const MAX_LOBBIES = 200;
const MAX_HELD_CODES = 1_000_000; // liked/saved reel codes kept across all lobbies, so nobody can fill the memory
const MAX_LIVE_LOBBIES_PER_IP = 3; // a TV per IP is normal; 3 leaves room for a refresh or two
const EMPTY_LOBBY_TTL_MS = 2 * 60_000; // no players and the TV gone → removed after this
const VIDEO_WAIT_MS = 15_000; // longest a round's watch clock waits for its video
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

// Optional local config from a git-ignored folder: extra abilities for some players. It runs only
// here on the server, so phones only ever see their own perks, never who gets them or why.
type Perks = { perks?: (name: string) => string[] };
const perksFile = path.join(root, "secret", "perks.ts");
const local: Perks = existsSync(perksFile)
  ? await import(pathToFileURL(perksFile).href).catch((e) => (console.error("secret/perks.ts didn't load:", e), {}))
  : {};

/** A player's view, plus any perks they have. */
function viewFor(lobby: Lobby, id: string, now: number) {
  const v = lobby.view(id, now);
  const name = lobby.players.get(id)?.name;
  let perks: unknown = [];
  try {
    if (name && local.perks) perks = local.perks(name);
  } catch (e) {
    console.error("secret/perks.ts threw:", e);
  }
  return Array.isArray(perks) && perks.length ? { ...v, perks: perks.map(String) } : v;
}

const lobbies = new Map<string, Lobby>();
const timers = new Map<string, () => void>(); // lobby code → cancels its timer
/** socket.id → where that socket sits. playerId is the public id (or the TV's screen id). */
const seats = new Map<string, { code: string; playerId: string }>();

const app = express();

/**
 * WSL's default "NAT" networking gives Linux a private address that nothing else on the
 * Wi-Fi can reach. Advertising it would send phones to a dead end, so in that case we
 * advertise nothing and point people at the tunnel instead.
 */
function detectWslNat(): boolean {
  try {
    return execFileSync("wslinfo", ["--networking-mode"], { timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() === "nat";
  } catch {
    return false; // not WSL, or an old WSL without wslinfo
  }
}
const WSL_NAT = detectWslNat();

/** LAN addresses, so the TV can show phones where to go even when opened as localhost. */
function lanUrls(): string[] {
  if (WSL_NAT) return [];
  const out: string[] = [];
  for (const addrs of Object.values(networkInterfaces()))
    for (const a of addrs ?? []) if (a.family === "IPv4" && !a.internal) out.push(`http://${a.address}:${PORT}`);
  return out;
}

/** Only reels in a round that's being played, or on the results screen's summary, may be looked up (no free yt-dlp for strangers). */
function inActiveGame(code: string): boolean {
  for (const l of lobbies.values())
    if ((l.phase === "watch" || l.phase === "guess" || l.phase === "reveal") && l.rounds.some((r) => r.code === code)) return true;
    else if (l.phase === "results" && l.summary.reels.some((r) => r.code === code)) return true;
  return false;
}

/** Who created each lobby. Behind the Cloudflare tunnel every socket looks like 127.0.0.1, so prefer its header. */
const creatorIp = new WeakMap<Lobby, string>();
const isLoopback = (addr: string | undefined) => addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";

/**
 * Cloudflare sets cf-connecting-ip on tunnel traffic, which reaches us from cloudflared
 * on loopback. Anyone on the LAN connects directly and could fake the header, so only
 * believe it for loopback connections.
 */
function clientIp(socket: Socket): string {
  const addr = socket.handshake.address;
  const cf = socket.handshake.headers["cf-connecting-ip"];
  return isLoopback(addr) && typeof cf === "string" && cf ? cf : addr;
}
/** A lobby is "live" while its TV is connected or anyone has joined it. */
const isLive = (l: Lobby) => l.screenConnected || l.players.size > 0;

function removeLobby(code: string): void {
  timers.get(code)?.();
  timers.delete(code);
  lobbies.delete(code);
}

/**
 * Before a TV hosts, clear out this network's lobbies that nobody is using any more, so old
 * ones (a closed tab, a refreshed TV) never block a new game: lobbies with no TV and no phone
 * connected, and this same TV's earlier lobbies that no phone is connected to. A lobby with
 * a phone still connected is a game someone is in, and is never closed here.
 */
function closeAbandoned(ip: string, screenId: string): void {
  for (const [code, l] of lobbies) {
    if (creatorIp.get(l) !== ip) continue;
    const phonesConnected = [...l.players.values()].some((pl) => pl.connected);
    if (l.connectedCount > 0 && !(l.hostId === screenId && !phonesConnected)) continue;
    // Anything still seated there (another tab of this TV) goes back to the start screen.
    for (const [sid, st] of seats)
      if (st.code === code) {
        io.sockets.sockets.get(sid)?.emit("kicked");
        seats.delete(sid);
      }
    removeLobby(code);
  }
}

app.get("/api/info", (req, res) => {
  // Only the TV on this laptop needs the LAN addresses. Don't hand them to the internet via the tunnel.
  const local = isLoopback(req.socket.remoteAddress) && !req.headers["cf-connecting-ip"];
  res.json({ urls: local ? lanUrls() : [], publicUrl: process.env.PUBLIC_URL ?? null, wslNat: WSL_NAT, video: videoResolverAvailable() });
});
// Phones check their imported reels here (they can't see Instagram's 404s themselves),
// so deleted / private reels are removed before they can ever be dealt.
const CHECK_MAX = 200;
app.post("/api/check", express.json({ limit: "16kb" }), async (req, res) => {
  const codes = Array.isArray(req.body?.codes) ? req.body.codes : null;
  if (!codes || codes.length > CHECK_MAX || !codes.every((c: unknown) => typeof c === "string" && /^[A-Za-z0-9_-]{5,64}$/.test(c)))
    return void res.status(400).json({ error: `send { codes: [...] } with at most ${CHECK_MAX} reel codes` });
  const results = await Promise.all(codes.map((c: string) => isUnavailable(c)));
  res.json({ gone: codes.filter((_: string, i: number) => results[i]) });
});

app.get("/api/video/:code", async (req, res) => {
  const code = req.params.code;
  if (!inActiveGame(code)) return res.json({ url: null });
  const url = await resolveVideo(code);
  // Hand the TV a same-origin stream URL: Instagram's CDN links are tied to the connection
  // that resolved them, so the browser fetching them directly gets refused.
  res.json({ url: url ? `/api/video/${code}/stream` : null });
});
app.get("/api/video/:code/stream", async (req, res) => {
  const code = req.params.code;
  if (!inActiveGame(code)) return res.sendStatus(404);
  const url = await resolveVideo(code);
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
  app.get(/^(?!\/socket\.io|\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  app.get("/", (_req, res) => res.send("No build found. Run `npm run build`, or use `npm run dev` and open the Vite URL."));
}

const http = createServer(app);
const io = new Server<ClientToServer, ServerToClient>(http, { cors: { origin: true }, maxHttpBufferSize: 256 * 1024 });

function socketsOf(code: string, playerId: string): Socket[] {
  const out: Socket[] = [];
  for (const [sid, s] of seats)
    if (s.code === code && s.playerId === playerId) {
      const sock = io.sockets.sockets.get(sid);
      if (sock) out.push(sock);
    }
  return out;
}

/**
 * Before a round's watch clock starts, make sure its video is ready so the TV can
 * autoplay it from the first second. Gives up after VIDEO_WAIT_MS and falls back to the embed.
 */
// "gameId:roundIndex:code" we're already waiting on. The code matters: when a dead reel is
// dropped, the next reel moves into the same roundIndex and must get its own wait.
const holding = new WeakMap<Lobby, string>();

function holdForVideo(lobby: Lobby): void {
  const idx = lobby.roundIndex;
  const code = lobby.rounds[idx]?.code;
  const key = `${lobby.gameId}:${idx}:${code}`;
  if (!code || holding.get(lobby) === key) return;
  holding.set(lobby, key);
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), VIDEO_WAIT_MS));
  Promise.race([Promise.all([resolveVideo(code), isUnavailable(code)]), timeout])
    .catch(() => null)
    .then((res) => {
      const now = clock();
      // Deleted / private reel: skip it without anyone seeing Instagram's "unavailable" page.
      const dead = res !== null && res[1] && !res[0];
      if (dead ? lobby.dropUnavailable(idx, now) : lobby.startWatch(idx, now)) sync(lobby);
    });
}

/** Push each player their personalised view, then (re)arm the phase timer. */
function sync(lobby: Lobby): void {
  const now = clock();
  lobby.lastActive = now;
  for (const id of [lobby.hostId, ...lobby.players.keys()]) for (const s of socketsOf(lobby.code, id)) s.emit("state", viewFor(lobby, id, now));

  if (lobby.phase === "watch" || lobby.phase === "guess" || lobby.phase === "reveal") {
    // Look up the current + next couple of reels ahead of time.
    const upcoming = lobby.rounds.slice(lobby.roundIndex, lobby.roundIndex + 3).map((r) => r.code);
    prefetch(upcoming);
    for (const c of upcoming) void isUnavailable(c);
    if (lobby.waitingForVideo) holdForVideo(lobby);
  }

  // One timer per lobby: the phase deadline, or an owner lighting up on the "who voted" grid.
  // It always ends in a sync, which sets the next one, so a round can't get stuck.
  timers.get(lobby.code)?.();
  timers.delete(lobby.code);
  const wake = lobby.nextWake();
  if (wake !== null)
    timers.set(
      lobby.code,
      wakeAt(wake, () => {
        lobby.tick(clock());
        sync(lobby);
      }),
    );
}

function newCode(): string {
  let c = makeCode();
  while (lobbies.has(c)) c = makeCode();
  return c;
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const errMsg = (e: unknown) => (e instanceof GameError ? e.message : "Something went wrong");

io.on("connection", (socket) => {
  const seat = () => seats.get(socket.id);
  const lobbyOf = () => {
    const s = seat();
    return s ? lobbies.get(s.code) : undefined;
  };

  /**
   * Run a mutation on this socket's lobby; GameErrors are reported back, then everyone
   * is synced. Never throws: a malformed message must not take the server down.
   */
  const act = (fn: (l: Lobby, me: string) => void, ack?: unknown) => {
    const reply = typeof ack === "function" ? (ack as (r: any) => void) : () => {};
    const l = lobbyOf();
    const s = seat();
    if (!l || !s) return reply({ ok: false, error: "Not in a lobby" });
    try {
      fn(l, s.playerId);
      reply({ ok: true });
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      reply({ ok: false, error: errMsg(e) });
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
    const reply = typeof ack === "function" ? ack : () => {};
    try {
      if (!isObj(p) || typeof p.screenId !== "string" || p.screenId.length < 8 || p.screenId.length > 128)
        throw new GameError("Bad screen id");
      // Hosting again from the same TV replaces its previous lobby if nobody joined it.
      const prev = seat();
      const prevLobby = prev ? lobbies.get(prev.code) : undefined;
      leaveCurrent();
      if (prevLobby && prevLobby.hostId === prev!.playerId && prevLobby.players.size === 0) removeLobby(prevLobby.code);
      const ip = clientIp(socket);
      closeAbandoned(ip, p.screenId);
      const mine = [...lobbies.values()].filter((l) => creatorIp.get(l) === ip && isLive(l)).length;
      if (mine >= MAX_LIVE_LOBBIES_PER_IP)
        throw new GameError("Too many lobbies are in use from this network. Finish or close one of those games first.");
      if (lobbies.size >= MAX_LOBBIES) throw new GameError("Server is full, try again later");
      const code = newCode();
      const lobby = new Lobby(code, p.screenId, clock());
      lobby.holdForVideo = true; // every round waits for its video and a deleted-post check
      creatorIp.set(lobby, ip);
      lobbies.set(code, lobby);
      seats.set(socket.id, { code, playerId: p.screenId });
      socket.join(code);
      reply({ ok: true, code });
      sync(lobby);
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      reply({ ok: false, error: errMsg(e) });
    }
  });

  socket.on("join", (p, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};
    try {
      if (!isObj(p)) throw new GameError("Bad request");
      const code = String(p.code ?? "").toUpperCase().trim();
      const lobby = lobbies.get(code);
      if (!lobby) throw new GameError("No lobby with that code");
      const secret = String(p.playerId ?? "");
      let id: string;
      if (p.role === "screen") {
        if (secret !== lobby.hostId) throw new GameError("That lobby is hosted on another screen");
        lobby.setConnected(lobby.hostId, true);
        id = lobby.hostId;
      } else {
        id = lobby.addPlayer({ secret, name: p.name, avatar: p.avatar, poolCount: Number(p.poolCount) || 0 }, clock());
      }
      const prev = seat();
      if (prev && (prev.code !== code || prev.playerId !== id)) leaveCurrent();
      seats.set(socket.id, { code, playerId: id });
      socket.join(code);
      reply({ ok: true, code });
      sync(lobby);
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      reply({ ok: false, error: errMsg(e) });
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

  socket.on("poolCount", (n, days, via) => act((l, me) => l.setPoolCount(me, Number(n) || 0, Number(days) || 0, via)));
  // Nothing on screen changes, so nobody needs an update.
  socket.on("library", (part) => {
    const s = seat();
    let held = 0;
    for (const l of lobbies.values()) held += l.librarySize;
    if (s && isObj(part) && held < MAX_HELD_CODES) lobbyOf()?.addLibrary(s.playerId, part);
  });
  socket.on("settings", (patch) => act((l, me) => l.updateSettings(me, isObj(patch) ? patch : {})));
  socket.on("start", (ack) => act((l, me) => l.start(me, clock()), ack));
  socket.on("picks", (reels) => act((l, me) => l.setPicks(me, Array.isArray(reels) ? reels : [])));
  socket.on("vote", (target) => act((l, me) => l.vote(me, String(target), clock())));
  // A Yeah!/Nah! tap only changes the tapper's own screen, so only they get an update.
  socket.on("react", (r) => {
    const l = lobbyOf();
    const s = seat();
    if (!l || !s) return;
    try {
      l.react(s.playerId, Number(r));
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      return;
    }
    const now = clock();
    l.lastActive = now; // tapping counts as activity, so the idle sweep leaves the lobby open
    for (const sock of socketsOf(l.code, s.playerId)) sock.emit("state", viewFor(l, s.playerId, now));
  });
  socket.on("skip", () => act((l, me) => l.skip(me, clock())));
  socket.on("next", () => act((l, me) => l.next(me, clock())));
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

// Sweep: lobbies nobody joined whose TV left go after 2 min; any lobby with nobody
// connected goes after 30 min.
setInterval(() => {
  const now = clock();
  for (const [code, l] of lobbies) {
    const idle = now - l.lastActive;
    if ((!isLive(l) && idle > EMPTY_LOBBY_TTL_MS) || (l.connectedCount === 0 && idle > 30 * 60_000)) removeLobby(code);
  }
}, 30_000).unref();

http.listen(PORT, "0.0.0.0", () => {
  console.log(`\n  Reel Guesser running on port ${PORT}`);
  console.log(`  TV (open on this laptop): http://localhost:${PORT}/tv`);
  for (const u of lanUrls()) console.log(`  Phones (same Wi-Fi):      ${u}`);
  if (process.env.PUBLIC_URL) console.log(`  Phones (anywhere):        ${process.env.PUBLIC_URL}`);
  else if (WSL_NAT) {
    console.log("");
    console.log("  ⚠ Phones can't reach this laptop directly: WSL is in NAT mode, so its address is");
    console.log("    private to this computer, even for people on the same Wi-Fi.");
    console.log("    Stop this (Ctrl-C) and run   npm run tunnel   instead. Its link works for everyone.");
  }
  console.log(
    YTDLP_VERSION
      ? `  Reels autoplay on the TV: yes (yt-dlp ${YTDLP_VERSION})`
      : "  ⚠ Reels WON'T autoplay: yt-dlp isn't installed. See step 1 of \"how to run.txt\".",
  );
  console.log("");
});
