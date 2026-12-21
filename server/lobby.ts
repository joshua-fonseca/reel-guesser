import { clock } from "./clock.ts";
import { isEmoteId } from "../shared/emotes.ts";
// Pure lobby/game state machine. No sockets, no timers: the caller passes `now`
// and calls tick() when `deadline` passes. This keeps every rule unit-testable.
import {
  DEFAULT_SETTINGS,
  cutName,
  MAX_LIBRARY,
  MAX_PLAYERS,
  MAX_SPEED_BONUS,
  MIN_PLAYERS,
  SETTING_LIMITS,
  type Award,
  type LobbyView,
  type Phase,
  type GameSummary,
  type PublicPlayer,
  type Via,
  type Reel,
  type Settings,
} from "../shared/types.ts";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

export function makeCode(rand = Math.random): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

const CODE_RE = /^[A-Za-z0-9_-]{5,64}$/; // an Instagram shortcode
const LIBRARY_CODE_RE = /^[A-Za-z0-9_-]{5,20}$/; // longer ones are private-account posts, which are never dealt

interface Player {
  id: string; // public: sent to every client, used for votes and display
  secret: string; // private: only this player's device knows it; proves who you are on (re)join
  name: string;
  avatar: string;
  connected: boolean;
  poolCount: number;
  poolDays: number;
  poolVia: Via | "both";
  picks: Reel[];
  library: Map<string, Via>; // every reel they liked or saved, dealt or not
  score: number;
  streak: number;
  joinedAt: number;
  // For the end-of-game awards:
  wrongVotes: number; // times someone guessed you on a reel that wasn't yours
  likes: number; // Yeah!s on your reels
  dislikes: number; // Nah!s on your reels
}

export interface Round {
  code: string;
  kind: Reel["kind"];
  creator?: string;
  ownerIds: string[];
  ownerVia: Record<string, Via>; // ownerId → liked or saved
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
  for (const k of ["speedBonus", "sharedInHandsOnly"] as const) if (typeof patch[k] === "boolean") next[k] = patch[k];
  return next;
}

/**
 * Merge everyone's picks into rounds. A reel liked by several players becomes ONE
 * round with several owners, including players who liked it (it's in their `library`) but
 * weren't dealt it. With a cap, rounds are drawn round-robin across players
 * so everyone is represented evenly.
 */
export function buildRounds(players: { id: string; picks: Reel[]; library?: Map<string, Via> }[], maxRounds: number, rand = Math.random): Round[] {
  const byCode = new Map<string, Round>();
  for (const p of players) {
    for (const r of p.picks) {
      const existing = byCode.get(r.code);
      if (existing) {
        if (!existing.ownerIds.includes(p.id)) existing.ownerIds.push(p.id);
        existing.ownerVia[p.id] ??= r.via ?? "liked";
        existing.creator ??= r.creator;
        if (r.kind === "reel") existing.kind = "reel";
      } else {
        byCode.set(r.code, { code: r.code, kind: r.kind, creator: r.creator, ownerIds: [p.id], ownerVia: { [p.id]: r.via ?? "liked" } });
      }
    }
  }
  for (const round of byCode.values())
    for (const p of players) {
      const via = p.library?.get(round.code);
      if (!via || round.ownerIds.includes(p.id)) continue;
      round.ownerIds.push(p.id);
      round.ownerVia[p.id] = via;
    }
  // A reel everyone owns leaves nobody to vote, so leave it out (unless that's all there is).
  const merged = [...byCode.values()];
  const votable = merged.filter((r) => r.ownerIds.length < players.length);
  const all = votable.length ? votable : merged;
  if (!maxRounds || maxRounds >= all.length) return spreadOut(all, rand);

  const playable = new Set(all.map((r) => r.code));
  // Round-robin draw: each player's own reels in random order, take one per player per pass.
  const queues = shuffle(players, rand).map((p) => shuffle(p.picks.map((r) => r.code).filter((c) => playable.has(c)), rand));
  const chosen = new Set<string>();
  while (chosen.size < maxRounds && queues.some((q) => q.length)) {
    for (const q of queues) {
      while (q.length && chosen.has(q[0])) q.shift();
      const c = q.shift();
      if (c) chosen.add(c);
      if (chosen.size >= maxRounds) break;
    }
  }
  return spreadOut(all.filter((r) => chosen.has(r.code)), rand);
}

/** The most reels in a row that can belong to the same player. */
export const MAX_RUN = 3;

/**
 * Random order in which no player owns more than MAX_RUN reels in a row. Built greedily:
 * walk a shuffled list, always taking the first reel that keeps every run short. Tries a
 * few times; if the picks are too lopsided for it to be possible (one player owns almost
 * everything), keeps the order with the fewest too-long runs.
 */
export function spreadOut(rounds: Round[], rand = Math.random): Round[] {
  let best: Round[] = [];
  let bestBreaks = Infinity;
  for (let attempt = 0; attempt < 30 && bestBreaks > 0; attempt++) {
    const left = shuffle(rounds, rand);
    const out: Round[] = [];
    const run = new Map<string, number>(); // player → reels of theirs in a row, ending now
    let breaks = 0;
    while (left.length) {
      let i = left.findIndex((r) => r.ownerIds.every((o) => (run.get(o) ?? 0) < MAX_RUN));
      if (i < 0) { i = 0; breaks++; }
      const [r] = left.splice(i, 1);
      for (const id of [...run.keys()]) if (!r.ownerIds.includes(id)) run.delete(id);
      for (const o of r.ownerIds) run.set(o, (run.get(o) ?? 0) + 1);
      out.push(r);
    }
    if (breaks < bestBreaks) { best = out; bestBreaks = breaks; }
  }
  return best;
}

/**
 * Points for owning a reel: what its voters scored on average, speed bonus included, so sitting
 * a round out is neither a gift nor a penalty. Without the bonus that's 100 × the share who got it.
 */
export function ownerPoints(voterPoints: number[]): number {
  return voterPoints.length ? Math.round(voterPoints.reduce((a, b) => a + b, 0) / voterPoints.length) : 0;
}

/**
 * 100 for a right guess. The speed bonus starts at MAX_SPEED_BONUS and falls quickest at the
 * start (the 1.5 power), since most votes land in the first second or so.
 */
export function scoreFor(correct: boolean, answeredAt: number, guessStart: number, guessMs: number, speedBonus: boolean): number {
  if (!correct) return 0;
  if (!speedBonus) return 100;
  const frac = Math.max(0, Math.min(1, 1 - (answeredAt - guessStart) / guessMs));
  return 100 + Math.round(MAX_SPEED_BONUS * frac ** 1.5);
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
  /** This game's reels that got to their reveal, for the summary at the end. */
  summary: GameSummary = { reels: [], people: {} };
  roundIndex = -1;
  votes = new Map<string, Vote>();
  guessStart = 0;
  /**
   * Owners never vote, so a "who has voted" list would give them away. Instead each owner
   * shows as voted from a random moment in the voting window: on its own, never in the same
   * update as a real vote (whoever cast that vote would know which tile was the owner).
   */
  ownerShowsAt = new Map<string, number>();
  /** Owners already showing as voted. Only `lightDueOwners` (the server's own timer) adds to it. */
  litOwners = new Set<string>();
  /** Owners whose moment was already pulled forward because only two voters were left. */
  private pulledOwners = new Set<string>();
  rand: () => number = Math.random;
  /** Yeah! (1) / Nah! (-1) on the current reel, by player. Credited to its owners when the round ends. */
  reactions = new Map<string, 1 | -1>();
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
      this.refreshOwners(now);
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
      poolDays: 0,
      poolVia: "liked",
      picks: [],
      library: new Map(),
      score: 0,
      streak: 0,
      wrongVotes: 0,
      likes: 0,
      dislikes: 0,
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
  removePlayer(id: string, now = clock()): void {
    if (!this.players.has(id)) return;
    if (this.phase === "lobby" || this.phase === "results") this.players.delete(id);
    else this.players.get(id)!.connected = false;
    this.refreshOwners(now); // one voter fewer can bring on the "two voters left" rule
  }

  setConnected(id: string, connected: boolean, now = clock()): void {
    if (id === this.hostId) this.screenConnected = connected;
    const p = this.players.get(id);
    if (p) p.connected = connected;
    this.refreshOwners(now);
  }

  get connectedCount(): number {
    return [...this.players.values()].filter((p) => p.connected).length + (this.screenConnected ? 1 : 0);
  }

  setPoolCount(id: string, n: number, days = 0, via: unknown = "liked"): void {
    const p = this.players.get(id);
    if (p && (this.phase === "lobby" || this.phase === "results")) {
      p.poolCount = Math.max(0, n | 0);
      p.poolDays = Math.min(36500, Math.max(0, days | 0));
      p.poolVia = via === "saved" || via === "both" ? via : "liked";
    }
  }

  /** How many reel codes this lobby is holding for its players. */
  get librarySize(): number {
    let n = 0;
    for (const p of this.players.values()) n += p.library.size;
    return n;
  }

  /**
   * Remember which reels a player liked or saved. Arrives in parts; `first` replaces the old list.
   * Only used to build the rounds, so it's ignored during them.
   */
  addLibrary(id: string, part: { first?: unknown; liked?: unknown; saved?: unknown }): void {
    const p = this.players.get(id);
    if (!p || this.phase === "watch" || this.phase === "guess" || this.phase === "reveal") return;
    if (part.first === true) p.library = new Map();
    for (const via of ["liked", "saved"] as const) {
      const codes = part[via];
      if (!Array.isArray(codes)) continue;
      for (const c of codes) {
        if (p.library.size >= MAX_LIBRARY) return;
        if (typeof c === "string" && LIBRARY_CODE_RE.test(c) && p.library.get(c) !== "liked") p.library.set(c, via);
      }
    }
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
      p.wrongVotes = p.likes = p.dislikes = 0;
    }
    this.rounds = [];
    this.summary = { reels: [], people: {} };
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
    this.refreshOwners(clock());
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
    this.creditReactions();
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
    this.summary = { reels: [], people: {} };
    this.roundIndex = -1;
  }

  // ---------- player actions ----------

  setPicks(id: string, reels: Reel[]): void {
    const p = this.players.get(id);
    if (!p || this.phase !== "reroll" || !Array.isArray(reels)) return;
    const seen = new Set<string>();
    const clean: Reel[] = [];
    for (const r of reels) {
      if (!r || typeof r.code !== "string" || !CODE_RE.test(r.code) || seen.has(r.code)) continue;
      seen.add(r.code);
      clean.push({
        code: r.code,
        kind: r.kind === "p" ? "p" : "reel",
        creator: typeof r.creator === "string" ? r.creator.slice(0, 64) : undefined,
        via: r.via === "saved" ? "saved" : "liked",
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
    else this.refreshOwners(now);
  }

  /** Each owner lights up somewhere between 15% and 60% of the way through voting. */
  private pickOwnerDecoys(now: number): void {
    const span = this.settings.guessSeconds * 1000;
    this.ownerShowsAt = new Map((this.rounds[this.roundIndex]?.ownerIds ?? []).map((id) => [id, now + Math.round(span * (0.15 + 0.45 * this.rand()))]));
    this.litOwners = new Set();
    this.pulledOwners = new Set();
    this.refreshOwners(now);
  }

  /**
   * Keeps the owners ahead of the voting. The last voter must never be left with a single grey
   * tile besides their own (it would be the owner), so once only two real voters are left (and
   * at least one vote is in, so a small game doesn't light the owner before anyone could have
   * voted), each owner's moment moves to a fraction of a second from now. If only the last
   * voter is left, it moves even sooner. Either way the owner lights from the timer on an update
   * of its own, never together with a real vote, so the TV never shows two tiles lighting at once.
   * Called whenever votes or the set of voters change.
   */
  refreshOwners(now: number): void {
    if (this.phase !== "guess") return;
    const voters = this.eligibleVoters();
    const n = voters.length;
    if (n < 2) return;
    const voted = voters.filter((v) => this.votes.has(v)).length; // connected voters only
    for (const [id, at] of this.ownerShowsAt) {
      if (this.litOwners.has(id)) continue;
      if (voted >= n - 1) this.ownerShowsAt.set(id, Math.min(at, now + 100 + Math.round(250 * this.rand())));
      else if (voted >= Math.max(1, n - 2) && !this.pulledOwners.has(id)) {
        this.pulledOwners.add(id);
        this.ownerShowsAt.set(id, Math.min(at, now + 250 + Math.round(650 * this.rand())));
      }
    }
  }

  /** Lights the owners whose moment has come. Only `tick` (the server's timer) calls this, so
   *  an owner never lights in the same update as a real vote. Returns true if any lit. */
  lightDueOwners(now: number): boolean {
    if (this.phase !== "guess") return false;
    let any = false;
    for (const [id, at] of this.ownerShowsAt)
      if (!this.litOwners.has(id) && now >= at) ((any = true), this.litOwners.add(id));
    return any;
  }

  /** Who shows as "voted" on the TV: real voters, plus the owners lit so far. */
  votedIds(): string[] {
    return [...this.votes.keys(), ...this.litOwners].sort(); // sorted: arrival order would give owners away too
  }

  /** When the next owner is due to light, or null. */
  nextOwnerLight(): number | null {
    if (this.phase !== "guess") return null;
    const due = [...this.ownerShowsAt].filter(([id]) => !this.litOwners.has(id)).map(([, at]) => at);
    return due.length ? Math.min(...due) : null;
  }

  /** When the server should next call `tick`: the phase deadline or an owner lighting up. */
  nextWake(): number | null {
    const times = [this.deadline, this.nextOwnerLight()].filter((t): t is number => t !== null);
    return times.length ? Math.min(...times) : null;
  }

  /**
   * Like or dislike the current reel ("for the awards at the end"). Open once you've voted,
   * and through the reveal. Not on your own reel. `0` takes it back.
   */
  react(id: string, reaction: number): void {
    const round = this.rounds[this.roundIndex];
    if (!round || !this.players.has(id) || round.ownerIds.includes(id)) return;
    if (!(this.phase === "reveal" || (this.phase === "guess" && this.votes.has(id)))) return;
    if (reaction === 1 || reaction === -1) this.reactions.set(id, reaction);
    else if (reaction === 0) this.reactions.delete(id);
  }

  private creditReactions(): void {
    const round = this.rounds[this.roundIndex];
    if (round) {
      for (const r of this.reactions.values()) {
        for (const id of round.ownerIds) {
          const p = this.players.get(id);
          if (p) r === 1 ? p.likes++ : p.dislikes++;
        }
      }
    }
    const last = this.summary.reels.at(-1);
    if (round && last?.code === round.code)
      for (const [id, r] of this.reactions) (r === 1 ? last.yeahs : last.nahs).push(id);
    this.reactions = new Map();
  }

  /** The end-of-game awards. Ties share an award; an award nobody earned is left out. */
  awards(): Award[] {
    const list = [...this.players.values()];
    const make = (key: Award["key"], title: string, count: (p: Player) => number): Award | null => {
      const best = Math.max(0, ...list.map(count));
      return best > 0 ? { key, title, count: best, playerIds: list.filter((p) => count(p) === best).map((p) => p.id) } : null;
    };
    return [
      make("voted", "most voted for", (p) => p.wrongVotes),
      make("based", "most based fyp", (p) => p.likes),
      make("vile", "most vile fyp", (p) => p.dislikes),
    ].filter((a): a is Award => a !== null);
  }

  private eligibleVoters(): string[] {
    const round = this.rounds[this.roundIndex];
    return [...this.players.values()].filter((p) => p.connected && !round?.ownerIds.includes(p.id)).map((p) => p.id);
  }

  // ---------- clock ----------

  /** Light any owners that are due, and advance if the deadline has passed. Returns true if anything changed. */
  tick(now: number): boolean {
    const lit = this.lightDueOwners(now);
    if (this.deadline === null || now < this.deadline) return lit;
    switch (this.phase) {
      case "reroll":
        this.beginGame(now);
        break;
      case "watch":
        this.phase = "guess";
        this.guessStart = now;
        this.deadline = now + this.settings.guessSeconds * 1000;
        this.pickOwnerDecoys(now);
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
    const { sharedInHandsOnly } = this.settings;
    const players = [...this.players.values()].map((p) => ({ id: p.id, picks: p.picks, library: sharedInHandsOnly ? undefined : p.library }));
    this.rounds = buildRounds(players, this.settings.maxRounds);
    if (this.rounds.length === 0) {
      this.phase = "lobby";
      this.deadline = null;
      this.notice = "Nobody had any reels picked, so the game was cancelled.";
      return;
    }
    for (const p of this.players.values()) p.library = new Map(); // done with; phones send it again for the next game
    this.roundIndex = -1;
    this.nextRound(now);
  }

  private nextRound(now: number): void {
    this.creditReactions();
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
    // Wrong votes count towards the "most voted for" award (named on a reel that wasn't theirs).
    for (const v of this.votes.values()) {
      const t = round.ownerIds.includes(v.target) ? undefined : this.players.get(v.target);
      if (t) t.wrongVotes++;
    }
    // Owners score too: the more people who guessed it was theirs (and the faster), the more they get.
    const ownerPts = ownerPoints([...this.votes.keys()].map((id) => this.gains[id] ?? 0));
    for (const id of round.ownerIds) {
      const p = this.players.get(id);
      if (!p) continue;
      p.score += ownerPts;
      this.gains[id] = ownerPts;
    }
    this.summary.reels.push({
      code: round.code,
      kind: round.kind,
      creator: round.creator,
      ownerVia: round.ownerVia,
      gains: Object.fromEntries(Object.entries(this.gains).filter(([, pts]) => pts > 0)),
      yeahs: [], // people can still react until the next reel, so these are filled in by creditReactions
      nahs: [],
    });
    for (const p of this.players.values()) this.summary.people[p.id] = { name: p.name, avatar: p.avatar };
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
        poolDays: p.poolDays,
        poolVia: p.poolVia,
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
      ...(this.phase === "results" ? { awards: this.awards(), ...(forId === this.hostId ? { summary: this.summary } : {}) } : {}),
      round: inRound
        ? {
            index: this.roundIndex,
            total: this.rounds.length,
            code: round.code,
            kind: round.kind,
            creator: round.creator,
            isYours: round.ownerIds.includes(forId),
            ...(this.phase === "guess" ? { voted: this.votedIds() } : {}),
            myVote: this.votes.get(forId)?.target ?? null,
            myReaction: this.reactions.get(forId) ?? 0,
            ...(this.phase === "reveal"
              ? {
                  ownerIds: round.ownerIds,
                  ownerVia: round.ownerVia,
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
  return typeof n === "string" ? cutName(n.replace(/\s+/g, " ")) : "";
}
