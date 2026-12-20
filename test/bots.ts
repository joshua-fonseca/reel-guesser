// Socket-level end-to-end test / play-test helper.
//   npx tsx test/bots.ts <url> e2e            → 20 bots play a full fast game, asserts results
//   npx tsx test/bots.ts <url> join CODE [n]  → n bots join a lobby you created in the browser and play along
// The server for e2e should run with SKIP_REEL_CHECK=1, or it drops the bots' made-up reels as "deleted".
//   BOT_REELS="code1,code2" npx tsx test/bots.ts …  → bots submit those real reel codes instead of made-up ones
import { io, type Socket } from "socket.io-client";
import type { LobbyView } from "../shared/types.ts";
import { libraryChunks } from "../shared/library.ts";
import { EMOTES } from "../shared/emotes.ts";

// Bots mix it up like real phones: some import likes, some saved posts, some both.
const VIA = ["liked", "saved", "both"] as const;

const [url = "http://localhost:3000", mode = "e2e", codeArg, nArg] = process.argv.slice(2);
const NAMES = process.env.BOT_NAMES?.split(",") ?? ["Alex", "Sam", "Jo", "Riley", "Casey", "Drew", "Max", "Taylor", "Jordan", "Quinn", "Avery", "Skyler", "Rowan", "Reese", "Parker", "Emery", "Kai", "Sage", "Remy", "Blake"];
const AV = EMOTES.slice(0, 20).map((e) => e.id);

interface Bot { secret: string; id: string; s: Socket; v?: LobbyView; picksSent?: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeBot(i: number, shared: string[]): Promise<Bot> {
  const s = io(url, { transports: ["websocket"], forceNew: true });
  let votingOn = -1;
  const bot: Bot = { secret: `bot-${i}-${Math.random().toString(36).slice(2, 12)}`, id: "", s };
  s.on("state", (v: LobbyView) => {
    bot.v = v;
    bot.id = v.you; // public id assigned by the server
    if (v.phase === "reroll" && bot.picksSent !== `${v.deadline}`) {
      bot.picksSent = `${v.deadline}`;
      const n = v.settings.reelsPerPlayer;
      // BOT_REELS="code1,code2,…" makes bots submit real reels (so the TV gets real videos); else made-up codes.
      const real = (process.env.BOT_REELS ?? "").split(",").filter(Boolean);
      const own = Array.from({ length: n }, (_, k) => ({
        code: real.length ? real[(i * n + k) % real.length] : `Bot${i}Reel${k}xx`,
        kind: "reel" as const,
        creator: `creator${k}`,
        via: VIA[i % 3] === "both" ? (k % 2 ? "saved" as const : "liked" as const) : (VIA[i % 3] as "liked" | "saved"),
      }));
      s.emit("picks", [...shared.map((code) => ({ code, kind: "reel" as const })), ...own].slice(0, n));
    }
    if (v.phase === "guess" && v.round && !v.round.isYours && !v.round.myVote && votingOn !== v.round.index) {
      votingOn = v.round.index; // one vote per round, even if more state updates arrive while we wait
      const others = v.players.filter((p) => p.id !== bot.id);
      const pick = others[Math.floor(Math.random() * others.length)];
      // BOT_VOTE_DELAY_MS slows voting down (each bot votes at a random time up to it), e.g. to watch the TV's voting screen.
      const delay = (Number(process.env.BOT_VOTE_DELAY_MS) || 350) * Math.random();
      setTimeout(() => {
        s.emit("vote", pick.id);
        // Most bots also 👍 or 👎 the reel (for the end-of-game awards).
        if (Math.random() < 0.8) s.emit("react", Math.random() < 0.6 ? 1 : -1);
      }, delay);
    }
  });
  return new Promise((res) => s.on("connect", () => res(bot)));
}

const join = (b: Bot, code: string, i: number) =>
  new Promise<void>((res, rej) =>
    b.s.emit("join", { code, playerId: b.secret, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? i : ""), avatar: AV[i % 20], poolCount: 60 }, (r: any) => {
      if (!r.ok) return rej(new Error(r.error));
      b.s.emit("poolCount", 60 + ((i * 37) % 140), 30, VIA[i % 3]); // like a phone: its reel count over the last month
      res();
    }),
  );

function assert(c: unknown, msg: string) {
  if (!c) { console.error("FAIL:", msg); process.exit(1); }
  console.log("ok  -", msg);
}

if (mode === "join") {
  const n = Number(nArg ?? 3);
  for (let i = 0; i < n; i++) { const b = await makeBot(i + 1, ["DxSHAREDaaa1"]); await join(b, codeArg!, i + 1); }
  console.log(`${n} bots joined ${codeArg}. Ctrl-C to stop.`);
} else {
  // The TV: creates the room, runs settings, presses Next after each reveal.
  const host = await makeBot(-1, []);
  host.s.on("state", (v: LobbyView) => {
    if (v.phase === "reveal") setTimeout(() => host.s.emit("next"), 300);
  });
  const code: string = await new Promise((res, rej) =>
    host.s.emit("host", { screenId: host.secret }, (r: any) => (r.ok ? res(r.code) : rej(new Error(r.error)))));
  assert(/^[A-Z2-9]{6}$/.test(code), `lobby created ${code}`);
  await sleep(100);
  assert(host.v!.role === "screen" && host.v!.players.length === 0, "TV is the host, not a player");
  const bots: Bot[] = [];
  for (let i = 0; i < 20; i++) { const b = await makeBot(i, i < 2 ? ["SharedReel01"] : []); await join(b, code, i); bots.push(b); }
  // The last player liked every reel the others can be dealt, so every reel is theirs too.
  for (const part of libraryChunks(["SharedReel01", ...bots.flatMap((_, i) => Array.from({ length: 10 }, (_, k) => `Bot${i}Reel${k}xx`))].map((code) => ({ code })))) bots[19].s.emit("library", part);
  await sleep(200);
  assert(host.v!.players.length === 20, "20 players joined");
  const extra = await makeBot(99, []);
  const err = await new Promise<string>((res) => extra.s.emit("join", { code, playerId: "extra-device-secret", name: "Extra", avatar: "x", poolCount: 5 }, (r: any) => res(r.ok ? "" : r.error)));
  assert(/full/.test(err), "21st player rejected: " + err);
  // Malformed messages must not crash the server.
  extra.s.emit("join", { code: "NOPE00" }); // no ack callback
  extra.s.emit("join", null);
  extra.s.emit("host", null);
  extra.s.emit("host", { screenId: "x" });
  (extra.s as any).emit("settings", "garbage");
  (extra.s as any).emit("picks", { not: "an array" });
  await sleep(300);
  const alive = await makeBot(98, []);
  const aliveCode: string = await new Promise((res) => alive.s.emit("host", { screenId: alive.secret }, (r: any) => res(r.ok ? r.code : "")));
  assert(!!aliveCode, "server survives malformed messages");
  alive.s.close();

  // Hosting again from the same socket replaces its empty lobby instead of piling up.
  const spammer = await makeBot(96, []);
  const hostOnce = (s: Socket) =>
    new Promise<string>((res) => s.emit("host", { screenId: `spam-${Math.random().toString(36).slice(2, 12)}` }, (r: any) => res(r.ok ? r.code : "ERR:" + r.error)));
  const first = await hostOnce(spammer.s);
  for (let i = 0; i < 5; i++) await hostOnce(spammer.s);
  const gone = await new Promise<string>((res) =>
    extra.s.emit("join", { code: first, playerId: "spam-check-secret", name: "Check", avatar: "x", poolCount: 5 }, (r: any) => res(r.ok ? "exists" : r.error)));
  assert(/No lobby/.test(gone), "re-hosting replaces the socket's previous empty lobby");
  // …and one network can only keep a few live lobbies open (TV + spammer = 2 so far, cap is 3).
  const more: string[] = [];
  for (let i = 0; i < 3; i++) {
    const b = await makeBot(90 + i, []);
    more.push(await hostOnce(b.s));
  }
  assert(more.some((c) => c.startsWith("ERR:Too many")), "per-network live lobby cap: " + more.join(", "));
  spammer.s.close();

  // A player's public id can't be used to take over their seat.
  const victim = host.v!.players[3];
  const thief = await makeBot(97, []);
  const stolen = await new Promise<string>((res) =>
    thief.s.emit("join", { code, playerId: victim.id, name: "Thief", avatar: "x", poolCount: 5 }, (r: any) => res(r.ok ? "joined" : r.error)));
  assert(stolen !== "joined" || thief.v?.you !== victim.id, "can't hijack a seat with a public id: " + stolen);
  thief.s.close();
  extra.s.close();

  host.s.emit("settings", { reelsPerPlayer: 10, rerollSeconds: 15, watchSeconds: 3, guessSeconds: 5, maxRounds: 6 });
  await sleep(100);
  assert(host.v!.settings.maxRounds === 6 && host.v!.settings.watchSeconds === 3, "settings applied");
  bots[3].s.emit("settings", { watchSeconds: 50 });
  await sleep(100);
  assert(host.v!.settings.watchSeconds === 3, "non-host can't change settings");

  const denied: any = await new Promise((res) => bots[0].s.emit("start", res));
  assert(!denied.ok, "a phone can't start the game");
  const startRes: any = await new Promise((res) => host.s.emit("start", res));
  assert(startRes.ok, "game started");
  await sleep(300);
  assert(host.v!.phase === "reroll", "in reroll phase");
  assert(host.v!.players.every((p) => p.pickedCount === 10), "all 20 bots submitted 10 picks");

  // simulate a disconnect + reconnect mid-game
  bots[5].s.close();
  await sleep(200);
  assert(host.v!.players.find((p) => p.id === bots[5].id)!.connected === false, "disconnect detected");
  const re = await makeBot(5, []);
  re.secret = bots[5].secret;
  await join(re, code, 5);
  bots[5] = re;
  await sleep(200);
  assert(host.v!.players.find((p) => p.id === re.id)!.connected, "reconnected to same seat");

  const t0 = Date.now();
  let sawOwnerLeak = false;
  const reveals = new Map<number, string[]>();
  let rounds = new Set<number>();
  while (host.v!.phase !== "results" && Date.now() - t0 < 120_000) {
    if (host.v!.phase === "reveal") reveals.set(host.v!.round!.index, host.v!.round!.ownerIds!);
    for (const b of [host, ...bots]) {
      const r = b.v?.round;
      if (r && b.v!.phase !== "reveal" && r.ownerIds) sawOwnerLeak = true;
      if (r) rounds.add(r.index);
    }
    await sleep(100);
  }
  assert(host.v!.phase === "results", `reached results in ${Math.round((Date.now() - t0) / 1000)}s`);
  assert(rounds.size === 6, "played 6 rounds (cap)");
  assert(reveals.size > 0 && [...reveals.values()].every((o) => o.includes(bots[19].id)), "someone who liked a reel but wasn't dealt it is an owner too");
  assert(!sawOwnerLeak, "owner never sent before reveal");
  const total = host.v!.players.reduce((a, p) => a + p.score, 0);
  console.log("scores:", host.v!.players.map((p) => `${p.name}:${p.score}`).join(" "));
  assert(total > 0 && host.v!.players.every((p) => Number.isInteger(p.score) && p.score >= 0), "scores are whole, non-negative numbers (guesses + owner points)");
  const awards = host.v!.awards ?? [];
  console.log("awards:", awards.map((a) => `${a.title}: ${a.playerIds.length} winner(s) with ${a.count}`).join(" | "));
  assert(awards.some((a) => a.key === "voted") && awards.some((a) => a.key === "based"), "end-of-game awards are given out");

  host.s.emit("backToLobby");
  await sleep(200);
  assert(bots[7].v!.phase === "lobby", "back to lobby for everyone");
  bots.forEach((b) => b.s.close());
  console.log("\nE2E PASSED");
  process.exit(0);
}
