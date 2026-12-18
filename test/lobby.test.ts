import { describe, it, expect, beforeEach } from "vitest";
import { Lobby, buildRounds, makeCode, CODE_ALPHABET, GameError, scoreFor } from "../server/lobby.ts";
import { MAX_PLAYERS, type Reel } from "../shared/types.ts";

const reels = (prefix: string, n: number): Reel[] => Array.from({ length: n }, (_, i) => ({ code: `${prefix}code${i}`, kind: "reel" }));
// Tests pin the public id so they can refer to players as "p0", "p1"…; the secret is what a device sends.
const P = (id: string, poolCount = 50) => ({ secret: `device-secret-${id}`, publicId: id, name: id, avatar: "😀", poolCount });
const TV = "tv-screen-id";

let t = 1_000_000;
let lobby: Lobby;

function setup(n = 3) {
  t = 1_000_000;
  lobby = new Lobby("ABCDEF", TV, t);
  for (let i = 0; i < n; i++) lobby.addPlayer(P(`p${i}`), t + i);
}
function advance() {
  t = lobby.deadline!;
  lobby.tick(t);
}
function toGame(picks: Record<string, Reel[]>) {
  lobby.start(TV, t);
  for (const [id, r] of Object.entries(picks)) lobby.setPicks(id, r);
  advance(); // reroll → watch
}

describe("codes", () => {
  it("are 6 unambiguous chars", () => {
    const c = makeCode();
    expect(c).toHaveLength(6);
    expect([...c].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    expect(CODE_ALPHABET).not.toMatch(/[01OI]/);
  });
});

describe("membership", () => {
  beforeEach(() => setup(0));
  it(`the TV isn't a player; caps at ${MAX_PLAYERS} players`, () => {
    expect(lobby.players.size).toBe(0);
    for (let i = 0; i < MAX_PLAYERS; i++) lobby.addPlayer(P(`p${i}`), t);
    expect(lobby.players.size).toBe(20);
    expect(() => lobby.addPlayer(P("extra"), t)).toThrow(GameError);
    expect(lobby.view(TV, t).role).toBe("screen");
    expect(lobby.view("p0", t).role).toBe("player");
  });
  it("the TV's id can't join as a player", () => {
    expect(() => lobby.addPlayer({ secret: TV, name: "sneaky" }, t)).toThrow(/TV/);
  });
  it("rejoin needs the private secret: a public id can't take over a seat", () => {
    const bob = lobby.addPlayer({ secret: "bobs-phone-secret", name: "Bob", avatar: "🐸" }, t);
    // Every client sees `bob` (the public id) in the player list. Try using it as a secret:
    const hijack = lobby.addPlayer({ secret: bob, name: "Mallory" }, t);
    expect(hijack).not.toBe(bob);
    expect(lobby.players.get(bob)!.name).toBe("Bob");
    // Secrets never leave the server
    expect(JSON.stringify(lobby.view(hijack, t))).not.toContain("bobs-phone-secret");
    // The real device gets its seat back
    lobby.setConnected(bob, false);
    expect(lobby.addPlayer({ secret: "bobs-phone-secret", name: "Bob" }, t)).toBe(bob);
    expect(lobby.players.get(bob)!.connected).toBe(true);
  });
  it("rejects short or missing device secrets", () => {
    expect(() => lobby.addPlayer({ secret: "x", name: "Short" }, t)).toThrow(GameError);
    expect(() => lobby.addPlayer({ secret: undefined as any, name: "None" }, t)).toThrow(GameError);
  });
  it("rejects duplicate names and allows rejoin by id", () => {
    lobby.addPlayer(P("p1"), t);
    expect(() => lobby.addPlayer({ ...P("p2"), name: "P1" }, t)).toThrow(/name/);
    lobby.setConnected("p1", false);
    lobby.addPlayer(P("p1"), t);
    expect(lobby.players.get("p1")!.connected).toBe(true);
  });
  it("a phone that's asleep when the host presses start keeps its seat and can rejoin", () => {
    lobby.addPlayer(P("p0"), t);
    lobby.addPlayer(P("p1"), t);
    lobby.addPlayer(P("p2"), t);
    lobby.setConnected("p2", false); // locked phone
    lobby.start(TV, t);
    expect(lobby.players.has("p2")).toBe(true);
    expect(lobby.addPlayer(P("p2"), t)).toBe("p2");
    expect(lobby.players.get("p2")!.connected).toBe(true);
  });
  it("a refreshed phone reporting 0 reels on rejoin doesn't wipe its count", () => {
    lobby.addPlayer(P("p0", 80), t);
    lobby.setConnected("p0", false);
    lobby.addPlayer(P("p0", 0), t);
    expect(lobby.players.get("p0")!.poolCount).toBe(80);
    lobby.setPoolCount("p0", 0); // the explicit event still can
    expect(lobby.players.get("p0")!.poolCount).toBe(0);
  });
  it("blocks new players mid-game but lets existing ones reconnect", () => {
    lobby.addPlayer(P("p0"), t);
    lobby.addPlayer(P("p1"), t);
    lobby.start(TV, t);
    expect(() => lobby.addPlayer(P("late"), t)).toThrow(/progress/);
    lobby.setConnected("p1", false);
    expect(() => lobby.addPlayer(P("p1"), t)).not.toThrow();
  });
});

describe("start + settings", () => {
  beforeEach(() => setup(2));
  it("only the TV can change settings, values are clamped", () => {
    expect(() => lobby.updateSettings("p1", { watchSeconds: 20 })).toThrow(/host/);
    lobby.updateSettings(TV, { reelsPerPlayer: 99, watchSeconds: 1, speedBonus: true });
    expect(lobby.settings.reelsPerPlayer).toBe(50);
    expect(lobby.settings.watchSeconds).toBe(3);
    expect(lobby.settings.speedBonus).toBe(true);
  });
  it("only the TV can start; requires everyone to have imported", () => {
    expect(() => lobby.start("p0", t)).toThrow(/host/);
    lobby.setPoolCount("p1", 0);
    expect(() => lobby.start(TV, t)).toThrow(/p1/);
  });
  it("reroll phase lasts rerollSeconds and caps picks at reelsPerPlayer", () => {
    lobby.start(TV, t);
    expect(lobby.phase).toBe("reroll");
    expect(lobby.deadline).toBe(t + 60_000);
    lobby.setPicks("p0", reels("a", 30));
    expect(lobby.players.get("p0")!.picks).toHaveLength(10);
    expect(lobby.tick(t + 59_000)).toBe(false);
    lobby.setPicks("p1", reels("b", 10));
    advance();
    expect(lobby.phase).toBe("watch");
    expect(lobby.rounds).toHaveLength(20); // all picked reels by default
  });
  it("cancels back to lobby if nobody submitted picks", () => {
    lobby.start(TV, t);
    advance();
    expect(lobby.phase).toBe("lobby");
    expect(lobby.notice).toBeTruthy();
  });
});

describe("rounds", () => {
  beforeEach(() => setup(3));

  it("watch → guess → reveal → (host presses next) → watch", () => {
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1) });
    expect(lobby.phase).toBe("watch");
    expect(lobby.deadline! - t).toBe(10_000);
    const owner = lobby.rounds[0].ownerIds[0];
    const voters = ["p0", "p1", "p2"].filter((p) => p !== owner);
    lobby.vote(voters[0], owner, t);
    expect(lobby.votes.size).toBe(0); // ignored during watch
    advance();
    expect(lobby.phase).toBe("guess");
    lobby.vote(owner, voters[0], t); // owner can't vote
    lobby.vote(TV, owner, t); // the TV can't vote
    expect(lobby.votes.size).toBe(0);
    lobby.vote(voters[0], owner, t + 500);
    lobby.vote(voters[1], voters[0], t + 600); // wrong
    expect(lobby.phase).toBe("reveal"); // everyone eligible voted → early reveal
    expect(lobby.players.get(voters[0])!.score).toBe(100);
    expect(lobby.players.get(voters[1])!.score).toBe(0);
    expect(lobby.players.get(owner)!.score).toBe(0);
    // reveal waits for the host
    expect(lobby.deadline).toBeNull();
    expect(lobby.tick(t + 60_000)).toBe(false);
    expect(() => lobby.next("p0", t)).toThrow(/host/);
    lobby.next(TV, t);
    expect(lobby.phase).toBe("watch");
    expect(lobby.roundIndex).toBe(1);
  });

  it("the TV only gets a vote count, never who has voted (owners never vote)", () => {
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1) });
    advance();
    const owner = lobby.rounds[0].ownerIds[0];
    const voter = ["p0", "p1", "p2"].find((p) => p !== owner)!;
    lobby.vote(voter, owner, t);
    const r = lobby.view(TV, t).round!;
    expect(r.votedCount).toBe(1);
    expect(JSON.stringify(r)).not.toContain(voter);
  });

  it("does not leak the owner before reveal", () => {
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    const other = ["p0", "p1", "p2"].find((p) => p !== owner)!;
    expect(JSON.stringify(lobby.view(other, t))).not.toContain('"ownerIds"');
    expect(JSON.stringify(lobby.view(TV, t))).not.toContain('"ownerIds"');
    expect(lobby.view(other, t).round!.isYours).toBe(false);
    expect(lobby.view(owner, t).round!.isYours).toBe(true);
    advance();
    expect(lobby.view(TV, t).round!.ownerIds).toBeUndefined();
    advance(); // guess timeout → reveal
    expect(lobby.view(other, t).round!.ownerIds).toEqual([owner]);
    expect(lobby.view(TV, t).round!.ownerIds).toEqual([owner]);
  });

  it("merges a reel liked by two players into one round; either owner is correct", () => {
    const shared: Reel = { code: "SHAREDxx", kind: "reel" };
    toGame({ p0: [shared], p1: [shared], p2: [] });
    expect(lobby.rounds).toHaveLength(1);
    expect(lobby.rounds[0].ownerIds.sort()).toEqual(["p0", "p1"]);
    advance();
    lobby.vote("p2", "p1", t);
    expect(lobby.phase).toBe("reveal"); // p2 is the only eligible voter
    expect(lobby.players.get("p2")!.score).toBe(100);
  });

  it("ends in results after the last round, host can return to lobby and replay", () => {
    toGame({ p0: reels("a", 1), p1: [], p2: [] });
    advance(); advance();
    lobby.next(TV, t);
    expect(lobby.phase).toBe("results");
    lobby.backToLobby(TV);
    expect(lobby.phase).toBe("lobby");
    expect(lobby.rounds).toHaveLength(0); // no stale reels to look up
    const g = lobby.gameId;
    lobby.start(TV, t);
    expect(lobby.phase).toBe("reroll");
    expect(lobby.gameId).toBe(g + 1);
  });

  it("host skip moves on without scoring", () => {
    toGame({ p0: reels("a", 2), p1: [], p2: [] });
    lobby.skip(TV, t);
    expect(lobby.roundIndex).toBe(1);
    expect(lobby.phase).toBe("watch");
  });
});

describe("waiting for the video before the watch clock starts", () => {
  beforeEach(() => setup(3));
  it("holds round 1 until startWatch, ignores stale round indexes", () => {
    lobby.holdForVideo = true;
    toGame({ p0: reels("a", 2), p1: [], p2: [] });
    expect(lobby.phase).toBe("watch");
    expect(lobby.deadline).toBeNull();
    expect(lobby.tick(t + 60_000)).toBe(false);
    expect(lobby.startWatch(5, t)).toBe(false);
    expect(lobby.startWatch(0, t)).toBe(true);
    expect(lobby.deadline).toBe(t + 10_000);
    expect(lobby.startWatch(0, t)).toBe(false); // only once
  });
  it("skipping while waiting moves to the next round, which waits too", () => {
    lobby.holdForVideo = true;
    toGame({ p0: reels("a", 2), p1: [], p2: [] });
    lobby.skip(TV, t);
    expect(lobby.roundIndex).toBe(1);
    expect(lobby.waitingForVideo).toBe(true);
    expect(lobby.startWatch(0, t)).toBe(false);
  });
  it("a deleted reel is dropped before anyone sees it and the next one waits its turn", () => {
    lobby.holdForVideo = true;
    toGame({ p0: reels("a", 3), p1: [], p2: [] });
    const gone = lobby.rounds[0].code;
    expect(lobby.dropUnavailable(5, t)).toBe(false); // stale index
    expect(lobby.dropUnavailable(0, t)).toBe(true);
    expect(lobby.rounds).toHaveLength(2);
    expect(lobby.rounds.some((r) => r.code === gone)).toBe(false);
    expect(lobby.roundIndex).toBe(0);
    expect(lobby.phase).toBe("watch");
    expect(lobby.waitingForVideo).toBe(true);
    expect(lobby.view(TV, t).round!.total).toBe(2);
  });
  it("dropping the last reel ends the game", () => {
    lobby.holdForVideo = true;
    toGame({ p0: reels("a", 1), p1: [], p2: [] });
    expect(lobby.dropUnavailable(0, t)).toBe(true);
    expect(lobby.phase).toBe("results");
  });
});

describe("buildRounds cap", () => {
  it("draws evenly across players when capped", () => {
    const players = [
      { id: "a", picks: reels("a", 50) },
      { id: "b", picks: reels("b", 50) },
      { id: "c", picks: reels("c", 50) },
    ];
    const r = buildRounds(players, 30);
    expect(r).toHaveLength(30);
    for (const id of ["a", "b", "c"]) expect(r.filter((x) => x.ownerIds[0] === id)).toHaveLength(10);
  });
});

it("speed bonus", () => {
  expect(scoreFor(true, 0, 0, 10_000, false)).toBe(100);
  expect(scoreFor(true, 0, 0, 10_000, true)).toBe(150);
  expect(scoreFor(true, 10_000, 0, 10_000, true)).toBe(100);
  expect(scoreFor(false, 0, 0, 10_000, true)).toBe(0);
});
