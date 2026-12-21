import { describe, it, expect, beforeEach } from "vitest";
import { Lobby, buildRounds, makeCode, CODE_ALPHABET, GameError, scoreFor, ownerPoints, spreadOut, MAX_RUN } from "../server/lobby.ts";
import { libraryChunks } from "../shared/library.ts";
import { MAX_LIBRARY, MAX_NAME, MAX_PLAYERS, type Reel } from "../shared/types.ts";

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
  it("cuts names to MAX_NAME characters", () => {
    lobby.addPlayer({ ...P("long"), name: "  Sebastian   Longname " }, t);
    const name = lobby.view("long", t).players.find((p) => p.id === "long")!.name;
    expect(name).toBe("Sebastian");
    expect(name.length).toBeLessThanOrEqual(MAX_NAME);
    lobby.addPlayer({ ...P("emoji"), name: "Christina😀" }, t); // the emoji straddles the cut
    expect(lobby.view("emoji", t).players.find((p) => p.id === "emoji")!.name).toBe("Christina");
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
    expect(lobby.deadline).toBe(t + 30_000);
    lobby.setPicks("p0", reels("a", 30));
    expect(lobby.players.get("p0")!.picks).toHaveLength(10);
    expect(lobby.tick(t + 29_000)).toBe(false);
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
    expect(lobby.players.get(owner)!.score).toBe(50); // 1 of 2 voters named the owner
    expect(lobby.gains[owner]).toBe(50);
    // reveal waits for the host
    expect(lobby.deadline).toBeNull();
    expect(lobby.tick(t + 60_000)).toBe(false);
    expect(() => lobby.next("p0", t)).toThrow(/host/);
    lobby.next(TV, t);
    expect(lobby.phase).toBe("watch");
    expect(lobby.roundIndex).toBe(1);
  });

  it("who has voted: the owner (who never votes) lights up on its own, at a random moment", () => {
    setup(5);
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1), p3: reels("d", 1), p4: reels("e", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    const [v1] = ["p0", "p1", "p2", "p3", "p4"].filter((p) => p !== owner);
    expect(lobby.view(TV, t).round!.voted).toBeUndefined(); // watch: nothing yet
    lobby.rand = () => 0.5;
    advance(); // → guess
    const at = lobby.ownerShowsAt.get(owner)!;
    const span = lobby.settings.guessSeconds * 1000;
    expect(at - t).toBe(Math.round(span * (0.15 + 0.45 * 0.5)));
    expect(lobby.nextOwnerLight()).toBe(at); // the server sets its timer for that moment
    expect(lobby.view(TV, t).round!.voted).toEqual([]);
    lobby.vote(v1, owner, at + 5); // a vote just after the moment, before the timer fires:
    expect(lobby.view(TV, at + 5).round!.voted).toEqual([v1]); // still only the voter
    expect(lobby.nextWake()).toBe(at); // the server's one timer wakes for it…
    expect(lobby.tick(at + 6)).toBe(true); // …and the owner lights on its own
    expect(lobby.view(TV, at + 6).round!.voted).toEqual([v1, owner].sort());
    expect(lobby.nextOwnerLight()).toBeNull();
    expect(lobby.view(TV, t).round!).not.toHaveProperty("votedCount"); // the true count would give it away
  });

  it("…is pulled forward when two voters are left, so the last voter is never alone with it", () => {
    setup(4);
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1), p3: reels("d", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    const [v1, v2, v3] = ["p0", "p1", "p2", "p3"].filter((p) => p !== owner);
    lobby.rand = () => 0.99; // late
    advance();
    const late = lobby.ownerShowsAt.get(owner)!;
    lobby.vote(v1, owner, t + 100); // two voters left → the owner is due within a second
    const soon = lobby.ownerShowsAt.get(owner)!;
    expect(soon).toBeLessThan(late);
    expect(soon - (t + 100)).toBeLessThanOrEqual(900);
    expect(lobby.view(v3, t + 100).round!.voted).toEqual([v1]); // not lit with v1's vote
    lobby.tick(soon);
    expect(lobby.view(v3, soon).round!.voted).toEqual([v1, owner].sort()); // on its own
    lobby.vote(v2, owner, soon + 10);
    expect(lobby.view(v3, soon + 10).round!.voted).toEqual([v1, v2, owner].sort());
  });

  it("…lights soon after the second-to-last vote, but never in the same update (no two tiles at once)", () => {
    setup(4);
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1), p3: reels("d", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    const [v1, v2, v3] = ["p0", "p1", "p2", "p3"].filter((p) => p !== owner);
    lobby.rand = () => 0.99;
    advance();
    lobby.vote(v1, owner, t);
    lobby.vote(v2, owner, t + 1); // before the pulled-forward moment
    expect(lobby.view(v3, t + 1).round!.voted).toEqual([v1, v2].sort()); // not with v2's vote…
    const at = lobby.nextWake()!;
    expect(at - (t + 1)).toBeLessThanOrEqual(350); // …but within a moment, on its own update
    lobby.tick(at);
    expect(lobby.view(v3, at).round!.voted).toEqual([v1, v2, owner].sort());
  });

  it("…isn't pulled forward before anyone votes, even with only two voters (3-player game)", () => {
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    lobby.rand = () => 0.99;
    advance();
    expect(lobby.ownerShowsAt.get(owner)! - lobby.guessStart).toBeGreaterThan(1000); // its random moment
  });

  it("…counts only voters still here: votes from people who left don't light the owner early", () => {
    setup(6);
    toGame({ p0: reels("a", 1), p1: reels("b", 1), p2: reels("c", 1), p3: reels("d", 1), p4: reels("e", 1), p5: reels("f", 1) });
    const owner = lobby.rounds[0].ownerIds[0];
    const [v1, v2] = ["p0", "p1", "p2", "p3", "p4", "p5"].filter((p) => p !== owner);
    lobby.rand = () => 0.99;
    advance();
    const late = lobby.ownerShowsAt.get(owner)!;
    lobby.vote(v1, owner, t);
    lobby.vote(v2, owner, t);
    lobby.setConnected(v1, false, t);
    lobby.setConnected(v2, false, t); // 3 voters still here, none of them has voted
    expect(lobby.litOwners.size).toBe(0);
    expect(lobby.ownerShowsAt.get(owner)).toBe(late); // not even pulled forward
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
    // both owners were "guessed" (either name counts), so both get the full owner points
    expect(lobby.players.get("p0")!.score).toBe(100);
    expect(lobby.players.get("p1")!.score).toBe(100);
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

describe("reels several people liked", () => {
  it("counts everyone who liked it, even if only one was dealt it", () => {
    setup(4);
    lobby.addLibrary("p1", { first: true, liked: ["acode0", "other1"], saved: [] });
    lobby.addLibrary("p2", { first: true, liked: [], saved: ["other2"] });
    lobby.addLibrary("p2", { first: false, liked: [], saved: ["acode0"] }); // second part adds to the first
    toGame({ p0: reels("a", 1) });
    expect(lobby.rounds).toHaveLength(1); // liking a reel doesn't put it in the game
    expect(lobby.rounds[0].ownerIds).toEqual(["p0", "p1", "p2"]);
    expect(lobby.rounds[0].ownerVia).toEqual({ p0: "liked", p1: "liked", p2: "saved" });
    expect(lobby.view("p1", t).round!.isYours).toBe(true);
    advance(); // voting
    lobby.vote("p3", "p2", t); // the only voter; naming any owner is right
    expect(lobby.gains.p3).toBe(100);
  });
  it("with 'shared likes from hands only', counts just the players who were dealt it", () => {
    setup(3);
    expect(lobby.settings.sharedInHandsOnly).toBe(false);
    lobby.updateSettings(TV, { sharedInHandsOnly: true });
    lobby.addLibrary("p1", { first: true, liked: ["acode0"] });
    toGame({ p0: reels("a", 1), p2: reels("a", 1) });
    expect(lobby.rounds[0].ownerIds).toEqual(["p0", "p2"]);
  });
  it("leaves out a reel everyone has, unless there's nothing else", () => {
    setup(2);
    lobby.addLibrary("p1", { first: true, liked: ["acode0"] });
    toGame({ p0: reels("a", 2) });
    expect(lobby.rounds.map((r) => r.code)).toEqual(["acode1"]);
    const only = buildRounds([{ id: "a", picks: reels("x", 1) }, { id: "b", picks: reels("x", 1) }], 0);
    expect(only).toHaveLength(1);
    // With a round cap, a left-out reel doesn't use up a round.
    const p = ["a", "b"].map((id) => ({ id, picks: [...reels("x", 5), ...reels(id, 5)] }));
    for (let i = 0; i < 50; i++) expect(buildRounds(p, 6)).toHaveLength(6);
  });
  it("keeps the lists only until the rounds are made", () => {
    setup(2);
    lobby.addLibrary("p1", { first: true, liked: ["other1"] });
    expect(lobby.librarySize).toBe(1);
    toGame({ p0: reels("a", 1) });
    expect(lobby.librarySize).toBe(0);
    lobby.addLibrary("p1", { first: true, liked: ["other1"] }); // mid-round: ignored
    expect(lobby.librarySize).toBe(0);
    lobby.endGame(TV);
    lobby.addLibrary("p1", { first: true, liked: ["other1"] });
    expect(lobby.librarySize).toBe(1);
  });
  it("caps how much one player can store", () => {
    setup(1);
    const many = Array.from({ length: MAX_LIBRARY + 5000 }, (_, i) => `code${i}`);
    lobby.addLibrary("p0", { first: true, liked: ["x".repeat(40), ...many] });
    expect(lobby.librarySize).toBe(MAX_LIBRARY);
  });
  it("a new import replaces the old list, and junk is ignored", () => {
    setup(2);
    lobby.addLibrary("p1", { first: true, liked: ["acode0"] });
    lobby.addLibrary("p1", { first: true, liked: ["bcode0", 5, "bad code!"], saved: "x" });
    expect([...lobby.players.get("p1")!.library]).toEqual([["bcode0", "liked"]]);
  });
  it("splits a big export into parts that add up to the whole", () => {
    setup(1);
    const likes = Array.from({ length: 12_000 }, (_, i) => ({ code: `code${i}`, via: i % 2 ? ("saved" as const) : undefined }));
    const parts = libraryChunks(likes);
    for (const part of parts) {
      expect(JSON.stringify(part).length).toBeLessThan(200_000);
      lobby.addLibrary("p0", part);
    }
    expect(lobby.players.get("p0")!.library.size).toBe(12_000);
    expect(libraryChunks([])).toEqual([{ first: true, liked: [], saved: [] }]); // clears the list
  });
});

describe("reel summary", () => {
  it("lists the revealed reels with owners, points and reactions, for the TV only", () => {
    setup(4);
    toGame({ p0: reels("a", 3) });
    advance(); // voting on the first reel
    lobby.vote("p1", "p0", t); // right
    lobby.react("p1", 1);
    lobby.vote("p2", "p1", t); // wrong
    lobby.react("p2", -1);
    lobby.vote("p3", "p1", t); // wrong; that was everyone, so it's the reveal
    lobby.react("p3", -1);
    lobby.react("p2", 1); // changes their mind during the reveal
    const first = lobby.rounds[0].code;
    expect(lobby.view(TV, t).summary).toBeUndefined(); // not before the end
    lobby.next(TV, t);
    advance(); // voting on the second reel
    lobby.vote("p1", "p0", t);
    lobby.react("p1", -1);
    lobby.endGame(TV); // it never got to its reveal
    lobby.removePlayer("p0", t); // leaving doesn't erase whose reel it was
    const { reels: played, people } = lobby.view(TV, t).summary!;
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ code: first, ownerVia: { p0: "liked" }, gains: { p0: 33, p1: 100 }, yeahs: ["p1", "p2"], nahs: ["p3"] });
    expect(Object.keys(played[0].gains)).toHaveLength(2); // nobody with zero
    expect(people.p0.name).toBe("p0");
    expect(lobby.view("p1", t).summary).toBeUndefined();
    lobby.backToLobby(TV);
    expect(lobby.summary.reels).toEqual([]);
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

describe("reactions and awards", () => {
  beforeEach(() => setup(4));
  const playRound = (votes: Record<string, string>, reacts: Record<string, number>) => {
    const owner = lobby.rounds[lobby.roundIndex].ownerIds[0];
    lobby.tick(lobby.deadline!); // watch → guess
    for (const [k, v] of Object.entries(votes)) lobby.vote(k, v === "OWNER" ? owner : v, t);
    for (const [k, r] of Object.entries(reacts)) lobby.react(k, r);
    return owner;
  };

  it("react: only after voting (or in the reveal), never on your own reel, can be changed or taken back", () => {
    lobby.start(TV, t);
    for (const i of [0, 1, 2, 3]) lobby.setPicks(`p${i}`, [{ code: `c${i}xxxxxx`, kind: "reel" }]);
    lobby.tick(lobby.deadline!); // reroll → watch
    const owner = lobby.rounds[0].ownerIds[0];
    const [a, b, c] = ["p0", "p1", "p2", "p3"].filter((p) => p !== owner);
    lobby.react(a, 1); // watch: not yet
    expect(lobby.reactions.size).toBe(0);
    lobby.tick(lobby.deadline!); // guess
    lobby.react(a, 1); // hasn't voted yet
    expect(lobby.reactions.size).toBe(0);
    lobby.vote(a, owner, t);
    lobby.react(a, 1);
    lobby.react(owner, -1); // own reel: ignored
    expect([...lobby.reactions]).toEqual([[a, 1]]);
    expect(lobby.view(a, t).round!.myReaction).toBe(1);
    expect(lobby.view(b, t).round!.myReaction).toBe(0);
    lobby.react(a, -1); // changed mind
    lobby.vote(b, a, t);
    lobby.vote(c, a, t); // → reveal
    expect(lobby.phase).toBe("reveal");
    lobby.react(c, -1); // still open in the reveal
    lobby.react(b, 5); // nonsense: ignored
    lobby.react(a, 0); // taken back
    expect([...lobby.reactions]).toEqual([[c, -1]]);
    lobby.next(TV, t); // credited to the owner
    expect(lobby.reactions.size).toBe(0);
    expect(lobby.players.get(owner)!.dislikes).toBe(1);
    expect(lobby.players.get(owner)!.likes).toBe(0);
    expect(lobby.players.get(a)!.wrongVotes).toBe(2); // b and c named a, wrongly
  });

  it("awards go to the most wrongly-named, most liked and most disliked; ties share; zero means no award", () => {
    lobby.start(TV, t);
    for (const i of [0, 1, 2, 3]) lobby.setPicks(`p${i}`, [{ code: `c${i}xxxxxx`, kind: "reel" }]);
    lobby.tick(lobby.deadline!);
    const o1 = playRound({}, {}); // nobody votes: times out
    lobby.tick(lobby.deadline!);
    const others = ["p0", "p1", "p2", "p3"].filter((p) => p !== o1);
    lobby.react(others[0], 1);
    lobby.react(others[1], 1);
    lobby.endGame(TV); // credits the reveal's reactions
    expect(lobby.phase).toBe("results");
    const awards = lobby.view(TV, t).awards!;
    expect(awards.map((a) => a.key)).toEqual(["based"]); // no wrong votes, no dislikes → no award
    expect(awards[0]).toMatchObject({ title: "most based fyp", playerIds: [o1], count: 2 });
    // a new game starts everyone from zero
    lobby.backToLobby(TV);
    lobby.start(TV, t);
    expect(lobby.players.get(o1)!.likes).toBe(0);
  });

  it("ties share an award", () => {
    lobby.players.get("p1")!.dislikes = 3;
    lobby.players.get("p2")!.dislikes = 3;
    lobby.players.get("p3")!.dislikes = 1;
    expect(lobby.awards()).toEqual([{ key: "vile", title: "most vile fyp", count: 3, playerIds: ["p1", "p2"] }]);
  });
});

it("owner points: the average of what the voters got", () => {
  expect(ownerPoints([0, 0, 0, 0])).toBe(0);
  expect(ownerPoints([100, 0, 0, 0])).toBe(25);
  expect(ownerPoints([100, 100, 100, 100])).toBe(100);
  expect(ownerPoints([100, 0, 0])).toBe(33);
  expect(ownerPoints([])).toBe(0); // nobody voted
});

it("owners share in the speed bonus", () => {
  setup(4);
  lobby.updateSettings(TV, { speedBonus: true, guessSeconds: 5 });
  toGame({ p0: reels("a", 1) });
  advance(); // voting
  lobby.vote("p1", "p0", t); // instantly: 200
  lobby.vote("p2", "p0", t + 1000); // 172
  lobby.vote("p3", "p1", t + 1000); // wrong: 0
  expect(lobby.gains).toEqual({ p0: 124, p1: 200, p2: 172, p3: 0 });
});

describe("no long runs", () => {
  const longestRun = (rounds: { ownerIds: string[] }[]) => {
    let best = 0;
    const run = new Map<string, number>();
    for (const r of rounds) {
      for (const id of [...run.keys()]) if (!r.ownerIds.includes(id)) run.delete(id);
      for (const o of r.ownerIds) { run.set(o, (run.get(o) ?? 0) + 1); best = Math.max(best, run.get(o)!); }
    }
    return best;
  };
  it(`never more than ${MAX_RUN} of one player's reels in a row (2 players, 10 each, 500 games)`, () => {
    const players = [{ id: "a", picks: reels("a", 10) }, { id: "b", picks: reels("b", 10) }];
    for (let g = 0; g < 500; g++) {
      const r = buildRounds(players, 0);
      expect(r).toHaveLength(20);
      expect(longestRun(r)).toBeLessThanOrEqual(MAX_RUN);
    }
  });
  it("also holds with a round cap and with shared likes", () => {
    const shared: Reel = { code: "SHAREDxx", kind: "reel" };
    const players = ["a", "b", "c"].map((id) => ({ id, picks: [...reels(id, 15), shared] }));
    for (let g = 0; g < 200; g++) {
      expect(longestRun(buildRounds(players, 0))).toBeLessThanOrEqual(MAX_RUN);
      expect(longestRun(buildRounds(players, 12))).toBeLessThanOrEqual(MAX_RUN);
    }
  });
  it("remembers whether each owner liked or saved a reel", () => {
    const rounds = buildRounds([
      { id: "a", picks: [{ code: "SHAREDxx", kind: "reel" }] },
      { id: "b", picks: [{ code: "SHAREDxx", kind: "reel", via: "saved" }] },
    ], 0);
    expect(rounds[0].ownerVia).toEqual({ a: "liked", b: "saved" });
  });
  it("keeps every reel, and does its best when it can't be done", () => {
    const lopsided = [...reels("a", 10).map((r) => ({ ...r, ownerIds: ["a"], ownerVia: {} })), ...reels("b", 1).map((r) => ({ ...r, ownerIds: ["b"], ownerVia: {} }))];
    const out = spreadOut(lopsided);
    expect(out).toHaveLength(11);
    expect(new Set(out.map((r) => r.code)).size).toBe(11);
  });
});

it("speed bonus", () => {
  expect(scoreFor(true, 0, 0, 10_000, false)).toBe(100);
  expect(scoreFor(true, 0, 0, 10_000, true)).toBe(200);
  expect(scoreFor(true, 1_000, 0, 5_000, true)).toBe(172); // a second into a 5s vote
  expect(scoreFor(true, 2_500, 0, 5_000, true)).toBe(135);
  expect(scoreFor(true, 10_000, 0, 10_000, true)).toBe(100);
  expect(scoreFor(false, 0, 0, 10_000, true)).toBe(0);
});
