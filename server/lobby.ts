import { isEmoteId } from "../shared/emotes.ts";
// Pure lobby/game state machine. No sockets, no timers: the caller passes `now`
// and calls tick() when `deadline` passes. This keeps every rule unit-testable.
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  SETTING_LIMITS,
  type LobbyView,
  type Phase,
  type PublicPlayer,
  type Reel,
  type Settings,
} from "../shared/types.ts";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

export function makeCode(rand = Math.random): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

interface Player {
  id: string; // public: sent to every client, used for votes and display
  secret: string; // private: only this player's device knows it; proves who you are on (re)join
  name: string;
  avatar: string;
  connected: boolean;
  poolCount: number;
  picks: Reel[];
  score: number;
  streak: number;
  joinedAt: number;
}

export interface Round {
  code: string;
  kind: Reel["kind"];
  creator?: string;
  ownerIds: string[];
}

interface Vote {
  target: string;
  at: number;
}

export class GameError extends Error {}

export function shuffle<T>(arr: T[], rand = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function clampSettings(cur: Settings, patch: Partial<Settings>): Settings {
  const next = { ...cur };
  for (const [k, [lo, hi]] of Object.entries(SETTING_LIMITS) as [keyof typeof SETTING_LIMITS, [number, number]][]) {
    const v = patch[k];
    if (typeof v === "number" && Number.isFinite(v)) next[k] = Math.round(Math.min(hi, Math.max(lo, v)));
  }
  if (typeof patch.speedBonus === "boolean") next.speedBonus = patch.speedBonus;
  return next;
}

/**
 * Merge everyone's picks into rounds. A reel liked by several players becomes ONE
 * round with several owners. With a cap, rounds are drawn round-robin across players
 * so everyone is represented evenly.
 */
export function buildRounds(players: { id: string; picks: Reel[] }[], maxRounds: number, rand = Math.random): Round[] {
  const byCode = new Map<string, Round>();
  for (const p of players) {
    for (const r of p.picks) {
      const existing = byCode.get(r.code);
      if (existing) {
        if (!existing.ownerIds.includes(p.id)) existing.ownerIds.push(p.id);
        existing.creator ??= r.creator;
        if (r.kind === "reel") existing.kind = "reel";
      } else {
        byCode.set(r.code, { code: r.code, kind: r.kind, creator: r.creator, ownerIds: [p.id] });
      }
    }
  }
  const all = [...byCode.values()];
  if (!maxRounds || maxRounds >= all.length) return shuffle(all, rand);

  // Round-robin draw: each player's own reels in random order, take one per player per pass.
  const queues = shuffle(players, rand).map((p) => shuffle(p.picks.map((r) => r.code), rand));
  const chosen = new Set<string>();
  while (chosen.size < maxRounds && queues.some((q) => q.length)) {
    for (const q of queues) {
      while (q.length && chosen.has(q[0])) q.shift();
      const c = q.shift();
      if (c) chosen.add(c);
      if (chosen.size >= maxRounds) break;
    }
  }
  return shuffle(all.filter((r) => chosen.has(r.code)), rand);
}

export function scoreFor(correct: boolean, answeredAt: number, guessStart: number, guessMs: number, speedBonus: boolean): number {
  if (!correct) return 0;
  if (!speedBonus) return 100;
  const frac = Math.max(0, Math.min(1, 1 - (answeredAt - guessStart) / guessMs));
  return 100 + Math.round(50 * frac);
}

export class Lobby {
  phase: Phase = "lobby";
  settings: Settings = { ...DEFAULT_SETTINGS };
  /** The TV ("screen") that created the room. It controls the game but isn't a player. */
  hostId: string;
  screenConnected = true;
  players = new Map<string, Player>();
  deadline: number | null = null;
  rounds: Round[] = [];
  roundIndex = -1;
  votes = new Map<string, Vote>();
  guessStart = 0;
  gains: Record<string, number> = {};
  notice?: string;
  lastActive: number;
  /** When true, each round's watch phase waits for startWatch() (the server resolving the video). */
  holdForVideo = false;
  waitingForVideo = false;
  /** Bumped on every start, so per-round bookkeeping from an earlier game never carries over. */
  gameId = 0;

  constructor(public code: string, screenId: string, now: number) {
    this.hostId = screenId;
    this.lastActive = now;
  }

  // ---------- membership ----------

  /**
   * Join or rejoin. Players are recognised by their device's `secret`, which is never
   * broadcast, so knowing someone's public id isn't enough to take over their seat.
   * Returns the player's public id.
   */
  addPlayer(p: { secret: string; publicId?: string; name?: string; avatar?: string; poolCount?: number }, now: number): string {
    if (typeof p.secret !== "string" || p.secret.length < 8 || p.secret.length > 128) throw new GameError("Bad device id");
    if (p.secret === this.hostId) throw new GameError("This device is the TV for this lobby");
    const existing = this.playerBySecret(p.secret);
    const name = cleanName(p.name);
    if (existing) {
      existing.connected = true;
      if (name && !this.nameTaken(name, existing.id)) existing.name = name;
      existing.avatar = cleanAvatar(p.avatar) || existing.avatar;
      // A just-refreshed page may report 0 before it has loaded its likes; only the explicit
      // poolCount event can lower the count.
      if ((this.phase === "lobby" || this.phase === "results") && typeof p.poolCount === "number" && p.poolCount > 0)
        existing.poolCount = p.poolCount | 0;
      return existing.id;
    }
    if (this.phase !== "lobby" && this.phase !== "results") throw new GameError("Game already in progress");
    if (this.players.size >= MAX_PLAYERS) throw new GameError(`Lobby is full (${MAX_PLAYERS} max)`);
    if (!name) throw new GameError("Pick a name");
    if (this.nameTaken(name)) throw new GameError("Someone already has that name");
    let id = p.publicId ?? randomId();
    while (this.players.has(id)) id = randomId();
    this.players.set(id, {
      id,
      secret: p.secret,
      name,
      avatar: cleanAvatar(p.avatar) || "🙂",
      connected: true,
      poolCount: Math.max(0, (p.poolCount ?? 0) | 0),
      picks: [],
      score: 0,
      streak: 0,
      joinedAt: now,
    });
    return id;
  }

  playerBySecret(secret: string): Player | undefined {
    for (const p of this.players.values()) if (p.secret === secret) return p;
  }

  private nameTaken(name: string, except?: string): boolean {
    return [...this.players.values()].some((o) => o.id !== except && o.name.toLowerCase() === name.toLowerCase());
  }

  /** Voluntary leave (or kick). Mid-game we keep their seat so their reels still count. */
  removePlayer(id: string): void {
    if (!this.players.has(id)) return;
    if (this.phase === "lobby" || this.phase === "results") this.players.delete(id);
    else this.players.get(id)!.connected = false;
  }

  setConnected(id: string, connected: boolean): void {
    if (id === this.hostId) this.screenConnected = connected;
    const p = this.players.get(id);
    if (p) p.connected = connected;
  }

  get connectedCount(): number {
    return [...this.players.values()].filter((p) => p.connected).length + (this.screenConnected ? 1 : 0);
  }

  setPoolCount(id: string, n: number): void {
    const p = this.players.get(id);
    if (p && (this.phase === "lobby" || this.phase === "results")) p.poolCount = Math.max(0, n | 0);
  }

  // ---------- host controls ----------

  private requireHost(by: string): void {
    if (by !== this.hostId) throw new GameError("Only the host can do that");
  }

  updateSettings(by: string, patch: Partial<Settings>): void {
    this.requireHost(by);
    if (this.phase !== "lobby" && this.phase !== "results") throw new GameError("Can't change settings mid-game");
    this.settings = clampSettings(this.settings, patch);
  }

  start(by: string, now: number): void {
    this.requireHost(by);
    if (this.phase !== "lobby" && this.phase !== "results") throw new GameError("Already started");
    // Players whose phones are asleep (socket dropped) keep their seat and can rejoin
    // mid-game. Only an explicit "leave" or a kick removes someone.
    if (this.players.size < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players`);
    const notReady = [...this.players.values()].filter((p) => p.poolCount === 0).map((p) => p.name);
    if (notReady.length) throw new GameError(`Waiting on imports from: ${notReady.join(", ")}`);
    for (const p of this.players.values()) {
      p.picks = [];
      p.score = 0;
      p.streak = 0;
    }
    this.rounds = [];
    this.roundIndex = -1;
    this.gameId++;
    this.notice = undefined;
    this.phase = "reroll";
    this.deadline = now + this.settings.rerollSeconds * 1000;
  }

  kick(by: string, target: string): void {
    this.requireHost(by);
    this.players.delete(target);
    if (this.phase === "watch" || this.phase === "guess") this.votes.delete(target);
  }

  /** Host skips a reel that won't load (no points awarded). */
  skip(by: string, now: number): void {
    this.requireHost(by);
    if (this.phase !== "watch" && this.phase !== "guess" && this.phase !== "reveal") return;
    this.gains = {};
    this.nextRound(now);
  }

  /** Host moves on from the reveal (Jackbox/Kahoot style: nobody gets rushed). */
  next(by: string, now: number): void {
    this.requireHost(by);
    if (this.phase === "reveal") this.nextRound(now);
  }

  endGame(by: string): void {
    this.requireHost(by);
    if (this.phase === "lobby") return;
    this.phase = "results";
    this.deadline = null;
    this.waitingForVideo = false;
  }

  backToLobby(by: string): void {
    this.requireHost(by);
    if (this.phase !== "results") return;
    this.phase = "lobby";
    this.deadline = null;
    this.rounds = []; // nothing left to look up videos for
    this.roundIndex = -1;
  }

  // ---------- player actions ----------

  setPicks(id: string, reels: Reel[]): void {
    const p = this.players.get(id);
    if (!p || this.phase !== "reroll" || !Array.isArray(reels)) return;
    const seen = new Set<string>();
    const clean: Reel[] = [];
    for (const r of reels) {
      if (!r || typeof r.code !== "string" || !/^[A-Za-z0-9_-]{5,64}$/.test(r.code) || seen.has(r.code)) continue;
      seen.add(r.code);
      clean.push({
        code: r.code,
        kind: r.kind === "p" ? "p" : "reel",
        creator: typeof r.creator === "string" ? r.creator.slice(0, 64) : undefined,
      });
      if (clean.length >= this.settings.reelsPerPlayer) break;
    }
    p.picks = clean;
  }

  vote(id: string, target: string, now: number): void {
    if (this.phase !== "guess") return;
    const round = this.rounds[this.roundIndex];
    if (!round || round.ownerIds.includes(id) || id === target) return;
    if (!this.players.has(id) || !this.players.has(target) || this.votes.has(id)) return;
    this.votes.set(id, { target, at: now });
    if (this.eligibleVoters().every((v) => this.votes.has(v))) this.toReveal(now);
  }

  private eligibleVoters(): string[] {
    const round = this.rounds[this.roundIndex];
    return [...this.players.values()].filter((p) => p.connected && !round?.ownerIds.includes(p.id)).map((p) => p.id);
  }

  // ---------- clock ----------

  /** Advance if the deadline has passed. Returns true if anything changed. */
  tick(now: number): boolean {
    if (this.deadline === null || now < this.deadline) return false;
    switch (this.phase) {
      case "reroll":
        this.beginGame(now);
        break;
      case "watch":
        this.phase = "guess";
        this.guessStart = now;
        this.deadline = now + this.settings.guessSeconds * 1000;
        if (this.eligibleVoters().length === 0) this.toReveal(now);
        break;
      case "guess":
        this.toReveal(now);
        break;
      default:
        this.deadline = null;
    }
    return true;
  }

  private beginGame(now: number): void {
    const players = [...this.players.values()];
    this.rounds = buildRounds(players, this.settings.maxRounds);
    if (this.rounds.length === 0) {
      this.phase = "lobby";
      this.deadline = null;
      this.notice = "Nobody had any reels picked, so the game was cancelled.";
      return;
    }
    this.roundIndex = -1;
    this.nextRound(now);
  }

  private nextRound(now: number): void {
    this.roundIndex++;
    this.votes = new Map();
    this.gains = {};
    if (this.roundIndex >= this.rounds.length) {
      this.phase = "results";
      this.deadline = null;
      return;
    }
    this.phase = "watch";
    if (this.holdForVideo) {
      // The server is fetching this reel's video; the watch clock starts once it's ready.
      this.waitingForVideo = true;
      this.deadline = null;
    } else {
      this.waitingForVideo = false;
      this.deadline = now + this.settings.watchSeconds * 1000;
    }
  }

  /**
   * The reel for `roundIndex` turned out to be deleted or private: take it out of the game
   * and go straight on to the next one (nobody has seen it yet, so nothing to reveal).
   */
  dropUnavailable(roundIndex: number, now: number): boolean {
    if (this.phase !== "watch" || !this.waitingForVideo || roundIndex !== this.roundIndex) return false;
    this.rounds.splice(roundIndex, 1);
    this.roundIndex--;
    this.nextRound(now);
    return true;
  }

  /** Start the watch timer for `roundIndex` once its video is ready (or the wait timed out). */
  startWatch(roundIndex: number, now: number): boolean {
    if (this.phase !== "watch" || !this.waitingForVideo || roundIndex !== this.roundIndex) return false;
    this.waitingForVideo = false;
    this.deadline = now + this.settings.watchSeconds * 1000;
    return true;
  }

  private toReveal(now: number): void {
    const round = this.rounds[this.roundIndex];
    this.gains = {};
    for (const p of this.players.values()) {
      if (round.ownerIds.includes(p.id)) continue;
      const v = this.votes.get(p.id);
      const correct = !!v && round.ownerIds.includes(v.target);
      const pts = v ? scoreFor(correct, v.at, this.guessStart, this.settings.guessSeconds * 1000, this.settings.speedBonus) : 0;
      if (correct) p.streak++;
      else if (p.connected) p.streak = 0;
      p.score += pts;
      this.gains[p.id] = pts;
    }
    this.phase = "reveal";
    this.deadline = null; // the host presses Next
  }

  // ---------- views ----------

  view(forId: string, now: number): LobbyView {
    const round = this.rounds[this.roundIndex];
    const inRound = (this.phase === "watch" || this.phase === "guess" || this.phase === "reveal") && round;
    const players: PublicPlayer[] = [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        connected: p.connected,
        poolCount: p.poolCount,
        pickedCount: p.picks.length,
        score: p.score,
        streak: p.streak,
      }));
    return {
      code: this.code,
      phase: this.phase,
      you: forId,
      role: forId === this.hostId ? "screen" : "player",
      screenConnected: this.screenConnected,
      settings: this.settings,
      players,
      deadline: this.deadline,
      serverNow: now,
      notice: this.notice,
      round: inRound
        ? {
            index: this.roundIndex,
            total: this.rounds.length,
            code: round.code,
            kind: round.kind,
            creator: round.creator,
            isYours: round.ownerIds.includes(forId),
            votedCount: this.votes.size,
            myVote: this.votes.get(forId)?.target ?? null,
            ...(this.phase === "reveal"
              ? {
                  ownerIds: round.ownerIds,
                  votes: Object.fromEntries([...this.votes].map(([k, v]) => [k, v.target])),
                  gains: this.gains,
                }
              : {}),
          }
        : null,
    };
  }
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function cleanAvatar(a: unknown): string {
  if (isEmoteId(a)) return a;
  return typeof a === "string" ? [...a].slice(0, 4).join("") : "";
}

function cleanName(n: unknown): string {
  return typeof n === "string" ? n.replace(/\s+/g, " ").trim().slice(0, 20) : "";
}
