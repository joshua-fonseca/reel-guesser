import type { LobbyView } from "../../shared/types.ts";

export function estimate(v: LobbyView) {
  const s = v.settings;
  let rounds = v.players.map((p) => Math.min(s.reelsPerPlayer, p.poolCount || s.reelsPerPlayer)).reduce((a, b) => a + b, 0);
  if (s.maxRounds) rounds = Math.min(rounds, s.maxRounds);
  const secs = rounds * (s.watchSeconds + s.guessSeconds * 0.8 + 8) + s.rerollSeconds;
  return { rounds, minutes: Math.round(secs / 60) };
}

export const ranked = (v: LobbyView) => [...v.players].sort((a, b) => b.score - a.score);
