import { describe, it, expect } from "vitest";
import { medalFor, rankOf } from "../src/lib/estimate.ts";
import type { LobbyView } from "../shared/types.ts";

const view = (...scores: number[]) => ({ players: scores.map((score, i) => ({ id: `p${i}`, score })) }) as LobbyView;
const places = (v: LobbyView) => v.players.map((p) => rankOf(v, p));
const medals = (v: LobbyView) => v.players.map((p) => medalFor(v, p));

describe("ranks and medals", () => {
  it("equal scores share a place and a medal, whatever order they joined in", () => {
    const v = view(100, 200, 200, 50);
    expect(places(v)).toEqual([3, 1, 1, 4]);
    expect(medals(v)).toEqual(["🥉", "🥇", "🥇", null]);
  });
  it("gives no medals for zero points", () => {
    expect(medals(view(0, 0))).toEqual([null, null]);
  });
});
