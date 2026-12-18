import { socket } from "../lib/game.ts";
import { ranked } from "../lib/estimate.ts";
import { TimerBar } from "../components/Timer.tsx";
import { TvReel } from "./TvReel.tsx";
import { useEffect } from "react";
import { setVolume, startMusic, stopMusic, useVolumes } from "../lib/tvAudio.ts";
import type { LobbyView, PublicPlayer } from "../../shared/types.ts";

export function TvReroll({ v, offset }: { v: LobbyView; offset: number }) {
  const done = v.players.filter((p) => p.pickedCount > 0).length;
  return (
    <main className="tv tv-center">
      <h1>everyone's picking their reels</h1>
      <p className="hint">check your phone. reroll your hand if anything's too embarrassing.</p>
      <div className="tv-timer">
        <TimerBar deadline={v.deadline} offset={offset} />
      </div>
      <ul className="avatar-row">
        {v.players.map((p) => (
          <li key={p.id} className={p.pickedCount ? "" : "dim"}>
            <span className="av">{p.avatar}</span>
            <small>{p.name}</small>
          </li>
        ))}
      </ul>
      <small>
        {done}/{v.players.length} ready
      </small>
    </main>
  );
}

function Leaderboard({ v, limit = 5 }: { v: LobbyView; limit?: number }) {
  return (
    <ol className="board">
      {ranked(v)
        .slice(0, limit)
        .map((p, i) => (
          <li key={p.id}>
            <span className="rank">{i + 1}</span>
            <span className="av">{p.avatar}</span>
            <span className="nm">
              {p.name} {p.streak >= 3 && <small>🔥{p.streak}</small>}
            </span>
            <b>{p.score}</b>
          </li>
        ))}
    </ol>
  );
}

function VolumeControls() {
  const vol = useVolumes();
  const slider = (which: "reel" | "music", label: string) => (
    <label className="vol">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(vol[which] * 100)}
        onChange={(e) => setVolume(which, Number(e.target.value) / 100)}
        aria-label={`${label} volume`}
      />
      <small>{Math.round(vol[which] * 100)}%</small>
    </label>
  );
  return (
    <div className="volumes">
      {slider("reel", "reel")}
      {slider("music", "music")}
    </div>
  );
}

export function TvRound({ v, offset }: { v: LobbyView; offset: number }) {
  const r = v.round!;
  const voting = v.phase === "guess";

  // Voting music plays only while phones are voting.
  useEffect(() => {
    if (voting) startMusic();
    else stopMusic();
  }, [voting]);
  useEffect(() => stopMusic, []);
  const byId = new Map(v.players.map((p) => [p.id, p]));
  const owners = (r.ownerIds ?? []).map((id) => byId.get(id)).filter(Boolean) as PublicPlayer[];
  const voters = v.players.filter((p) => !(r.ownerIds ?? []).includes(p.id));

  return (
    <main className="tv tv-round">
      <section className="tv-stage">
        <TvReel key={r.code} code={r.code} kind={r.kind} playing={v.phase === "watch"} />
      </section>

      <section className="tv-side">
        <div className="round-head">
          <span>
            reel {r.index + 1} of {r.total}
          </span>
          <span className="code-small">{v.code}</span>
        </div>

        {v.phase === "watch" && (
          <>
            <h1>who liked this?</h1>
            {v.deadline === null ? (
              <p className="hint">getting the reel ready…</p>
            ) : (
              <TimerBar deadline={v.deadline} offset={offset} label="watch closely" />
            )}
            <p className="hint">voting opens on your phones when the timer runs out.</p>
          </>
        )}

        {v.phase === "guess" && (
          <>
            <h1>vote now!</h1>
            <TimerBar deadline={v.deadline} offset={offset} label="on your phones" />
            {/* Just a count: showing WHO hasn't voted would point at the owner, who never votes. */}
            <div className="vote-count">
              <b>{r.votedCount}</b> <small>voted</small>
            </div>
          </>
        )}

        {v.phase === "reveal" && (
          <>
            <small>liked by</small>
            <div className="owners">
              {owners.map((o) => (
                <div key={o.id} className="owner">
                  <span className="av big">{o.avatar}</span>
                  <b>{o.name}</b>
                </div>
              ))}
            </div>
            {owners.length > 1 && <small>shared like! either name counted.</small>}
            <ul className="votes">
              {voters.map((p) => {
                const g = r.votes?.[p.id];
                const gain = r.gains?.[p.id] ?? 0;
                return (
                  <li key={p.id} className={gain > 0 ? "right" : "wrong"}>
                    <span className="av">{p.avatar}</span>
                    <span className="nm">{p.name}</span>
                    <span className="arrow">{g ? `→ ${byId.get(g)?.avatar ?? "?"} ${byId.get(g)?.name ?? "?"}` : "no vote"}</span>
                    <b>{gain > 0 ? `+${gain}` : "0"}</b>
                  </li>
                );
              })}
            </ul>
            <h2>leaderboard</h2>
            <Leaderboard v={v} />
            <button className="btn primary wide" onClick={() => socket.emit("next")}>
              {r.index + 1 < r.total ? "next reel →" : "final results →"}
            </button>
          </>
        )}

        <VolumeControls />

        <div className="hostbar">
          {v.phase !== "reveal" && (
            <button className="btn small ghost" onClick={() => socket.emit("skip")}>
              skip reel
            </button>
          )}
          <button className="btn small ghost" onClick={() => confirm("End the game now?") && socket.emit("endGame")}>
            end game
          </button>
        </div>
      </section>
    </main>
  );
}

export function TvResults({ v }: { v: LobbyView }) {
  const list = ranked(v);
  const medals = ["🥇", "🥈", "🥉"];
  return (
    <main className="tv tv-center">
      <h1>game over</h1>
      <div className="divider" aria-hidden="true">
        <span />
      </div>
      {list[0] && (
        <p className="winner">
          <span className="av big">{list[0].avatar}</span>
          <b>{list[0].name}</b> knows you all too well.
        </p>
      )}
      <ol className="board final">
        {list.map((p, i) => (
          <li key={p.id}>
            <span className="rank">{medals[i] ?? i + 1}</span>
            <span className="av">{p.avatar}</span>
            <span className="nm">{p.name}</span>
            <b>{p.score}</b>
          </li>
        ))}
      </ol>
      <button className="btn primary" onClick={() => socket.emit("backToLobby")}>
        back to lobby
      </button>
    </main>
  );
}
