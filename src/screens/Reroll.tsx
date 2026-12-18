import { useEffect, useMemo, useState } from "react";
import { socket } from "../lib/game.ts";
import type { LikedReel } from "../lib/parseLikes.ts";
import { getPickState, setPickState, type PickState } from "../lib/storage.ts";
import { Thumb } from "../components/Thumb.tsx";
import { TimerBar } from "../components/Timer.tsx";
import type { LobbyView } from "../../shared/types.ts";

function shuffle<T>(a: T[]): T[] {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function draw(key: string, pool: LikedReel[], n: number): PickState {
  const s = shuffle(pool);
  return { key, picks: s.slice(0, n), reserve: s.slice(n) };
}

/**
 * Swap the whole hand for the next n unseen reels. Once the pool is used up,
 * everything except the current hand is reshuffled back in, so rerolls never run out.
 */
function rerollAll(s: PickState, pool: LikedReel[], n: number): PickState {
  let reserve = s.reserve;
  if (reserve.length < n) {
    const current = new Set(s.picks.map((p) => p.code));
    const unseen = new Set(reserve.map((p) => p.code));
    reserve = [...reserve, ...shuffle(pool.filter((p) => !current.has(p.code) && !unseen.has(p.code)))];
  }
  const picks = reserve.slice(0, n);
  return { ...s, picks, reserve: [...reserve.slice(n)] };
}

const send = (picks: LikedReel[]) => socket.emit("picks", picks.map((p) => ({ code: p.code, kind: p.kind, creator: p.creator })));

export function Reroll({ v, offset, pool }: { v: LobbyView; offset: number; pool: LikedReel[] }) {
  const key = `${v.code}:${v.deadline}`;
  const n = v.settings.reelsPerPlayer;
  const [state, setState] = useState<PickState>(() => getPickState(key) ?? draw(key, pool, n));
  const [rolls, setRolls] = useState(0);
  const me = v.players.find((p) => p.id === v.you);
  const canReroll = pool.length > n;

  // Persist + push to the server immediately (and again if the server lost them, e.g. after a reconnect).
  useEffect(() => {
    setPickState(state);
    send(state.picks);
  }, [state]);
  useEffect(() => {
    if (me && me.pickedCount !== state.picks.length) send(state.picks);
  }, [me?.pickedCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = useMemo(() => v.players.filter((p) => p.pickedCount > 0).length, [v.players]);

  return (
    <main className="page">
      <div className="sticky">
        <TimerBar deadline={v.deadline} offset={offset} label="your reels" />
      </div>
      <p className="hint">
        These {state.picks.length} go into the game. Don't like the hand? Reroll all of them. The game starts when the timer ends.
        {!canReroll && ` You only have ${pool.length} reels in range, so they're all in.`}
      </p>
      <div className="thumb-grid" key={rolls}>
        {state.picks.map((r) => (
          <Thumb key={r.code} code={r.code} kind={r.kind} creator={r.creator} />
        ))}
      </div>
      {canReroll && (
        <button
          className="btn primary wide"
          onClick={() => {
            setState((s) => rerollAll(s, pool, n));
            setRolls((x) => x + 1);
          }}
        >
          🎲 reroll all {n}
        </button>
      )}
      <p className="hint center">
        {ready}/{v.players.length} players have picks in
        {rolls > 0 && ` · rerolled ${rolls}×`}
      </p>
    </main>
  );
}
