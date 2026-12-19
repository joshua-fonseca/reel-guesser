// Dealing and rerolling a player's hand of reels during the reroll phase.

export interface Hand<T extends { code: string }> {
  picks: T[]; // what goes into the game
  reserve: T[]; // reels not dealt yet in this cycle, in deal order
}

export function shuffle<T>(a: T[], rand = Math.random): T[] {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export function dealHand<T extends { code: string }>(pool: T[], n: number, rand = Math.random): Hand<T> {
  const s = shuffle(pool, rand);
  return { picks: s.slice(0, n), reserve: s.slice(n) };
}

/**
 * Swap the whole hand for reels you haven't been dealt yet. Once the pool runs out,
 * everything except the current hand is reshuffled back in. The new hand is always
 * min(n, pool size) reels, with no duplicates, so rerolling never shrinks it.
 */
export function rerollHand<T extends { code: string }>(hand: Hand<T>, pool: T[], n: number, rand = Math.random): Hand<T> {
  const size = Math.min(n, pool.length);
  const reserve = hand.reserve.slice();
  if (reserve.length < size) {
    const seen = new Set([...reserve, ...hand.picks].map((r) => r.code));
    reserve.push(...shuffle(pool.filter((r) => !seen.has(r.code)), rand));
  }
  const picks = reserve.splice(0, size);
  if (picks.length < size) {
    // Small pool: not enough unseen reels, so top up with some of the old hand.
    const taken = new Set(picks.map((r) => r.code));
    picks.push(...shuffle(hand.picks.filter((r) => !taken.has(r.code)), rand).slice(0, size - picks.length));
  }
  return { picks, reserve };
}

/**
 * Take one reel out of the hand (it turned out to be deleted or private) and fill its
 * spot with the next undealt reel, if there is one. Order of the rest is kept.
 */
export function replaceInHand<T extends { code: string }>(hand: Hand<T>, code: string, isDead: (code: string) => boolean = () => false): Hand<T> {
  const i = hand.picks.findIndex((r) => r.code === code);
  if (i < 0) return hand;
  const reserve = hand.reserve.filter((r) => r.code !== code && !isDead(r.code));
  const picks = hand.picks.slice();
  const next = reserve.shift();
  if (next) picks[i] = next;
  else picks.splice(i, 1);
  return { picks, reserve };
}

/**
 * Swap one reel in the hand for the next undealt one (reshuffling the rest of the pool once
 * those run out). The swapped-out reel goes back in the deck. Null if there's nothing to swap in.
 */
export function swapOne<T extends { code: string }>(hand: Hand<T>, pool: T[], code: string, isDead: (code: string) => boolean = () => false, rand = Math.random): Hand<T> | null {
  const i = hand.picks.findIndex((r) => r.code === code);
  if (i < 0) return null;
  const inHand = new Set(hand.picks.map((r) => r.code));
  const ok = (r: T) => !inHand.has(r.code) && !isDead(r.code); // never deal a deleted / private reel again
  let next = hand.reserve.filter(ok);
  if (!next.length) next = shuffle(pool.filter(ok), rand);
  if (!next.length) return null;
  const [swap, ...rest] = next;
  const picks = hand.picks.slice();
  picks[i] = swap;
  return { picks, reserve: [...rest, hand.picks[i]] };
}
