// Types shared by the server and the browser client.

export const MAX_PLAYERS = 20;
export const MAX_NAME = 10; // characters; keeps 20 names readable on the phones and the TV
/** Trims a name to MAX_NAME, dropping an emoji the cut would split in half. */
export const cutName = (name: string) => name.trim().slice(0, MAX_NAME).replace(/[\uD800-\uDBFF]$/, "").trim();
export const MIN_PLAYERS = 2;

export type ReelKind = "reel" | "p";

/** A liked reel/post as it travels to the server (no captions: those stay on-device). */
/** Where a reel came from in someone's export: their likes or their saved posts. */
export type Via = "liked" | "saved";

export interface Reel {
  code: string; // Instagram shortcode, e.g. "DhDmrJnBrEY"
  kind: ReelKind;
  creator?: string; // @username of whoever posted it, if the export had it
  via?: Via; // missing = liked
}

/** The most reels remembered per player; the newest are sent first. */
export const MAX_LIBRARY = 20_000;

/**
 * Reel codes someone liked or saved, so the server can tell when a reel in the game is also
 * theirs even though it wasn't in their hand. Big lists are split; `first` starts a new list.
 */
export interface Library {
  first: boolean;
  liked: string[];
  saved: string[];
}

/** Most extra points for an instant correct vote, when the speed bonus is on. */
export const MAX_SPEED_BONUS = 100;

export interface Settings {
  reelsPerPlayer: number; // 10–50
  rerollSeconds: number; // 15–180
  watchSeconds: number; // 3–60: how long the reel plays on the TV before voting opens
  guessSeconds: number; // 5–60
  maxRounds: number; // 0 = play every picked reel
  speedBonus: boolean; // up to +MAX_SPEED_BONUS for fast correct answers
  sharedInHandsOnly: boolean; // on = a reel is shared only by players who were dealt it; off = by everyone with it in their export
}

export const DEFAULT_SETTINGS: Settings = {
  reelsPerPlayer: 10,
  rerollSeconds: 30,
  watchSeconds: 10,
  guessSeconds: 5,
  maxRounds: 0,
  speedBonus: false,
  sharedInHandsOnly: false,
};

export const SETTING_LIMITS: Record<Exclude<keyof Settings, "speedBonus" | "sharedInHandsOnly">, [number, number]> = {
  reelsPerPlayer: [10, 50],
  rerollSeconds: [15, 180],
  watchSeconds: [3, 60],
  guessSeconds: [5, 60],
  maxRounds: [0, 1000],
};

export type Phase = "lobby" | "reroll" | "watch" | "guess" | "reveal" | "results";

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  connected: boolean;
  poolCount: number; // how many reels they have imported (0 = not ready)
  poolDays: number; // how many days those reels span: their chosen time window, or for "Everything" the span of their likes
  poolVia: Via | "both"; // whether their reels are likes, saved posts, or a mix
  pickedCount: number; // how many picks the server holds during reroll
  score: number;
  streak: number;
}

export interface RoundView {
  index: number; // 0-based
  total: number;
  code: string;
  kind: ReelKind;
  creator?: string;
  isYours: boolean; // you are (one of) the owners → you sit this one out
  myVote: string | null;
  myReaction: 1 | -1 | 0; // your 👍 / 👎 on this reel (for the awards)
  voted?: string[]; // during "guess": who shows as voted. Owners appear on their own at a random moment (and before the last voter), so it can't give them away
  // Only filled in during "reveal" so nobody can peek at the answer over the network:
  ownerIds?: string[];
  ownerVia?: Record<string, Via>; // ownerId → whether they liked or saved it
  votes?: Record<string, string>; // voterId → guessed playerId
  gains?: Record<string, number>; // playerId → points earned this round
}

/** A reel that got as far as its reveal, for the summary at the end. */
export interface PlayedReel {
  code: string;
  kind: ReelKind;
  creator?: string;
  ownerVia: Record<string, Via>; // ownerId → liked or saved
  gains: Record<string, number>; // playerId → points, for everyone who got any
  yeahs: string[]; // who gave it a Yeah!
  nahs: string[]; // who gave it a Nah!
}

/** The whole game, reel by reel. Names are kept here too, in case someone has left since. */
export interface GameSummary {
  reels: PlayedReel[];
  people: Record<string, { name: string; avatar: string }>;
}

export type Role = "screen" | "player";

/** An end-of-game award. Ties share it (several playerIds). */
export interface Award {
  key: "voted" | "based" | "vile";
  title: string;
  playerIds: string[];
  count: number; // wrong votes / likes / dislikes it was won with
}

export interface LobbyView {
  code: string;
  /** Extra abilities for this player only, from the server's optional local config (e.g. "swapOne"). */
  perks?: string[];
  phase: Phase;
  you: string;
  role: Role; // "screen" = the TV that hosts and shows the reels; "player" = a phone
  screenConnected: boolean;
  settings: Settings;
  players: PublicPlayer[];
  deadline: number | null; // server epoch ms
  serverNow: number; // for clock-offset correction
  round: RoundView | null;
  notice?: string;
  awards?: Award[]; // only in "results"
  summary?: GameSummary; // only in "results", and only for the TV
}

// ---- socket protocol ----

export type Ack<T = {}> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface ClientToServer {
  /** The TV creates the room. */
  host: (p: { screenId: string }, ack: Ack<{ code: string }>) => void;
  /** A phone joins (or rejoins) as a player; the TV rejoins with role "screen". */
  join: (p: { code: string; playerId: string; name?: string; avatar?: string; poolCount?: number; role?: Role }, ack: Ack<{ code: string }>) => void;
  leave: () => void;
  poolCount: (n: number, days?: number, via?: Via | "both") => void;
  /** Everything this player liked or saved, whatever time range they play with. Never sent on to other players. */
  library: (l: Library) => void;
  settings: (s: Partial<Settings>) => void;
  start: (ack: Ack) => void;
  picks: (reels: Reel[]) => void;
  vote: (targetId: string) => void;
  /** 👍 (1) / 👎 (-1) / take it back (0) on the current reel, for the end-of-game awards. */
  react: (reaction: number) => void;
  skip: () => void;
  /** Host (TV) moves on from the reveal once everyone's ready. */
  next: () => void;
  endGame: () => void;
  backToLobby: () => void;
  kick: (playerId: string) => void;
}

export interface ServerToClient {
  state: (s: LobbyView) => void;
  kicked: () => void;
}
