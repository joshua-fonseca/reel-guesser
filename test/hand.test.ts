import { describe, it, expect } from "vitest";
import { dealHand, replaceInHand, rerollHand, swapOne } from "../src/lib/hand.ts";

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

describe("swapOne", () => {
  it("swaps just the tapped reel, keeps the rest in place, and puts the old one back in the deck", () => {
    const p = pool(15);
    const h = dealHand(p, 10);
    const tapped = h.picks[3].code;
    const s = swapOne(h, p, tapped)!;
    expect(s.picks.map((r, i) => r.code === h.picks[i].code)).toEqual([true, true, true, false, true, true, true, true, true, true]);
    expect(unique(s.picks)).toBe(true);
    expect(s.reserve.some((r) => r.code === tapped)).toBe(true);
  });

  it("reshuffles the rest of the pool when the undealt reels run out, and does nothing with no other reels", () => {
    const p = pool(12);
    const h = { picks: p.slice(0, 10), reserve: [] };
    const s = swapOne(h, p, "r0")!;
    expect(["r10", "r11"]).toContain(s.picks[0].code);
    expect(swapOne({ picks: p.slice(0, 10), reserve: [] }, p.slice(0, 10), "r0")).toBeNull();
    expect(swapOne(h, p, "r0", (c) => c === "r10")!.picks[0].code).toBe("r11"); // skips dead reels
  });
});
