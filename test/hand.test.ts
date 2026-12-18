import { describe, it, expect } from "vitest";
import { dealHand, replaceInHand, rerollHand } from "../src/lib/hand.ts";

const pool = (n: number) => Array.from({ length: n }, (_, i) => ({ code: `r${i}` }));
const unique = (a: { code: string }[]) => new Set(a.map((r) => r.code)).size === a.length;

describe("rerollHand", () => {
  it("never shrinks the hand when the pool is less than 2× the hand size", () => {
    const p = pool(15);
    let h = dealHand(p, 10);
    for (let i = 0; i < 20; i++) {
      h = rerollHand(h, p, 10);
      expect(h.picks).toHaveLength(10);
      expect(unique(h.picks)).toBe(true);
    }
  });

  it("deals unseen reels until the pool is used up", () => {
    const p = pool(100);
    let h = dealHand(p, 10);
    const seen = new Set(h.picks.map((r) => r.code));
    for (let i = 0; i < 9; i++) {
      h = rerollHand(h, p, 10);
      for (const r of h.picks) {
        expect(seen.has(r.code)).toBe(false);
        seen.add(r.code);
      }
    }
    expect(seen.size).toBe(100);
    h = rerollHand(h, p, 10); // pool exhausted → reshuffled, still a full hand
    expect(h.picks).toHaveLength(10);
    expect(unique(h.picks)).toBe(true);
  });

  it("a pool smaller than the hand gives a hand of the whole pool", () => {
    const p = pool(6);
    const h = rerollHand(dealHand(p, 10), p, 10);
    expect(h.picks).toHaveLength(6);
    expect(unique(h.picks)).toBe(true);
  });
});

describe("replaceInHand", () => {
  const R = (c: string) => ({ code: c });
  it("swaps a dead reel for the next undealt one, keeping its spot", () => {
    const h = replaceInHand({ picks: [R("a"), R("b"), R("c")], reserve: [R("d"), R("e")] }, "b");
    expect(h.picks.map((r) => r.code)).toEqual(["a", "d", "c"]);
    expect(h.reserve.map((r) => r.code)).toEqual(["e"]);
  });
  it("skips reserve reels already known to be dead", () => {
    const h = replaceInHand({ picks: [R("a"), R("b")], reserve: [R("x"), R("d")] }, "a", (c) => c === "x");
    expect(h.picks.map((r) => r.code)).toEqual(["d", "b"]);
  });
  it("just drops it when there's nothing left to deal", () => {
    const h = replaceInHand({ picks: [R("a"), R("b")], reserve: [] }, "a");
    expect(h.picks.map((r) => r.code)).toEqual(["b"]);
  });
});
