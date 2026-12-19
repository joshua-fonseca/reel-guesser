import { useEffect, useState } from "react";
import { socket } from "../lib/game.ts";
import type { LikedReel } from "../lib/parseLikes.ts";
import { addDead, getDead, getPickState, setPickState, type PickState } from "../lib/storage.ts";
import { Thumb } from "../components/Thumb.tsx";
import { TimerBar } from "../components/Timer.tsx";
import type { LobbyView } from "../../shared/types.ts";
import { dealHand, replaceInHand, rerollHand, swapOne } from "../lib/hand.ts";

function draw(key: string, pool: LikedReel[], n: number): PickState {
  return { key, ...dealHand(pool, n) };
}

const send = (picks: LikedReel[]) => socket.emit("picks", picks.map((p) => ({ code: p.code, kind: p.kind, creator: p.creator, via: p.via })));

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

  // A thumbnail that won't load almost always means the reel was deleted or is on a private
  // account: swap it for another and never deal it again. If most of the hand fails at once
  // it's more likely Instagram throttling thumbnails, so leave the hand alone then.
  const [failed, setFailed] = useState(0);
  const onFail = (code: string) => {
    setFailed((f) => f + 1);
    if (failed + 1 > Math.max(2, state.picks.length / 2)) return;
    addDead(code);
    setState((s) => ({ ...s, ...replaceInHand(s, code, (c) => getDead().has(c)) }));
  };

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
        {state.picks.map((r) => {
          const thumb = <Thumb key={r.code} code={r.code} kind={r.kind} creator={r.creator} onFail={() => onFail(r.code)} />;
          if (!v.perks?.includes("swapOne")) return thumb;
          // A perk from the server: tap a thumbnail to swap just that reel.
          const tap = () => setState((s) => ({ ...s, ...(swapOne(s, pool, r.code, (c) => getDead().has(c)) ?? {}) }));
          return <div key={r.code} onClick={tap}>{thumb}</div>;
        })}
      </div>
      {canReroll && (
        <button
          className="btn primary wide"
          onClick={() => {
            setState((s) => ({ ...s, ...rerollHand(s, pool, n) }));
            setRolls((x) => x + 1);
            setFailed(0);
          }}
        >
          reroll all {n}
        </button>
      )}
      {rolls > 0 && <p className="hint center">rerolled {rolls}×</p>}
    </main>
  );
}
