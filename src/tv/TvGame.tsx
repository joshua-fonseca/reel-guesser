import { socket } from "../lib/game.ts";
import { medalFor, playersById, ranked, rankOf } from "../lib/estimate.ts";
import { TimerBar } from "../components/Timer.tsx";
import { TvReel, type ReelPhase } from "./TvReel.tsx";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { MusicVolume, ThemeSwitch } from "./VolumeControls.tsx";
import { MAX_SPEED_BONUS, type Award, type LobbyView, type PublicPlayer } from "../../shared/types.ts";
import { Avatar } from "../components/Avatar.tsx";
import { ReactFigure } from "../components/ReactFigure.tsx";
import { Pen } from "./Scenes.tsx";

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
            <Avatar a={p.avatar} />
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
        .map((p) => (
          <li key={p.id}>
            <span className="rank">{rankOf(v, p)}</span>
            <Avatar a={p.avatar} />
            <span className="nm">
              {p.name} {p.streak >= 3 && <small>🔥{p.streak}</small>}
            </span>
            <b>{p.score}</b>
          </li>
        ))}
    </ol>
  );
}

export function TvRound({ v, offset }: { v: LobbyView; offset: number }) {
  const r = v.round!;

  // N does the same as the "next reel" button (only at the reveal, and once per press).
  useEffect(() => {
    if (v.phase !== "reveal") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "n" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) socket.emit("next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [v.phase]);

  const byId = new Map(v.players.map((p) => [p.id, p]));
  const owners = playersById(v, r.ownerIds);
  // "liked by" / "saved by", or both when a shared reel was liked by one and saved by another.
  const vias = new Set(owners.map((o) => r.ownerVia?.[o.id] ?? "liked"));
  const byLabel = vias.size > 1 ? "liked / saved by" : vias.has("saved") ? "saved by" : "liked by";
  const voters = v.players.filter((p) => !(r.ownerIds ?? []).includes(p.id));
  // Reveal: who got it (and for how much), then the wrong guesses grouped by who they named, most votes first.
  const right = voters.filter((p) => (r.gains?.[p.id] ?? 0) > 0);
  const gains = [...new Set(right.map((p) => r.gains![p.id]))].sort((a, b) => a - b);
  const ptsLabel = gains.length > 1 ? `+${gains[0]}–${gains[gains.length - 1]}` : `+${gains[0] ?? 0}`;
  const wrongBy = new Map<string, PublicPlayer[]>();
  for (const p of voters) {
    const g = r.votes?.[p.id];
    if (g && !right.includes(p)) wrongBy.set(g, [...(wrongBy.get(g) ?? []), p]);
  }
  const alsoVoted = [...wrongBy]
    .flatMap(([id, by]) => (byId.get(id) ? [[byId.get(id)!, by] as const] : []))
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 3); // only the top 3, so big lobbies stay short

  return (
    <main className="tv tv-round">
      <section className="tv-stage">
        <TvReel key={r.code} code={r.code} kind={r.kind} phase={v.phase as ReelPhase /* a round is only shown in these */} deadline={v.deadline} offset={offset} />
      </section>

      <section className="tv-side">
        <div className="round-head">
          <span>
            reel {r.index + 1} of {r.total}
          </span>
          <span className="round-head-right">
            <ThemeSwitch />
            <MusicVolume />
            <span className="code-small">{v.code}</span>
          </span>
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
            <VotedGrid v={v} />
          </>
        )}

        {v.phase === "guess" && (
          <>
            <h1>vote now!</h1>
            <TimerBar deadline={v.deadline} offset={offset} label="on your phones" />
            <VotedGrid v={v} />
          </>
        )}

        {v.phase === "reveal" && (
          <>
            <div className="liked-by">
              <span className="liked-by-label">{byLabel}</span>
              <PlayerList
                players={owners}
                className="liked-by-owner"
                item={(o) => (
                  <>
                    <Avatar a={o.avatar} />
                    <b>{o.name}</b>
                    {(r.gains?.[o.id] ?? 0) > 0 && <small className="owner-pts">+{r.gains![o.id]}</small>}
                  </>
                )}
              />
            </div>
            {owners.length > 1 && <small>{vias.size > 1 ? "shared reel!" : vias.has("saved") ? "shared save!" : "shared like!"} either name counted.</small>}
            <div className={`got-it${right.length > 5 ? " many" : ""}`}>
              {right.length ? (
                <>
                  <b className="pts">{ptsLabel}</b>
                  <PlayerList players={right} />
                </>
              ) : (
                <span className="nobody">nobody got it</span>
              )}
            </div>
            <div className="reveal-body" style={{ "--rows": alsoVoted.length } as CSSProperties}>
              {alsoVoted.length > 0 && (
                <div className="reveal-votes">
                  <h2>players also voted for:</h2>
                  <ul className="also-voted">
                    {alsoVoted.map(([target, by]) => (
                      <li key={target.id}>
                        <span className="target">
                          <Avatar a={target.avatar} />
                          {target.name}
                        </span>
                        <span className="by-label">received {by.length} {by.length === 1 ? "vote" : "votes"} from:</span>
                        <span className="by"><PlayerList players={by} /></span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="reveal-board">
                <h2>leaderboard</h2>
                <Leaderboard v={v} />
              </div>
            </div>
            <div className="reveal-actions">
              <button className="btn primary" title="or press N" onClick={() => socket.emit("next")}>
                {r.index + 1 < r.total ? "next reel →" : "final results →"}
              </button>
              <EndGame />
            </div>
          </>
        )}

        {v.phase !== "reveal" && (
          <div className="hostbar">
            <button className="btn small ghost" onClick={() => socket.emit("skip")}>
              skip reel
            </button>
            <EndGame />
          </div>
        )}
      </section>
    </main>
  );
}

export function TvResults({ v }: { v: LobbyView }) {
  const list = ranked(v);
  const cols = list.length > 15 ? 4 : list.length > 10 ? 3 : list.length > 5 ? 2 : 1;
  const winners = list.filter((p) => p.score > 0 && rankOf(v, p) === 1);
  return (
    <main className="tv tv-center tv-results">
      <FunCards v={v} />
      <h1>game over</h1>
      <div className="divider" aria-hidden="true">
        <span />
      </div>
      {winners.length === 1 && (
        <p className="winner">
          <Avatar a={winners[0].avatar} className="big" />
          <b>{winners[0].name}</b> knows you all too well.
        </p>
      )}
      {winners.length > 1 && (
        <p className="winner tied">
          <PlayerList players={winners} max={4} /> tied for first. they know you all too well.
        </p>
      )}
      <Awards v={v} />
      <div className="breath" />
      <ol className={`board final${cols > 1 ? " cols" : ""}${cols === 4 ? " four" : ""}`} style={{ "--cols": cols, "--half": Math.ceil(list.length / cols) } as CSSProperties}>
        {list.map((p) => (
          <li key={p.id}>
            <span className="rank">{medalFor(v, p) ?? rankOf(v, p)}</span>
            <Avatar a={p.avatar} />
            <span className="nm">{p.name}</span>
            <b>{p.score}</b>
          </li>
        ))}
      </ol>
      <div className="breath" />
      <button className="btn primary" onClick={() => socket.emit("backToLobby")}>
        back to lobby
      </button>
      <HowCalculated v={v} />
    </main>
  );
}

/** A tiny corner link that opens the rules behind every number on the results screen. Keep in step with server/lobby.ts. */
function HowCalculated({ v }: { v: LobbyView }) {
  const box = useRef<HTMLDialogElement>(null);
  const fun = funWinners(v);
  const maths = (players: PublicPlayer[]) =>
    players.slice(0, 3).map((p) => `${p.name}: ${p.poolCount} ÷ ${p.poolDays} days = ${perDay(p)} per day`).join(", ");
  return (
    <>
      <button className="link debug-link calc-link" onClick={() => box.current?.showModal()}>
        awards calculation
      </button>
      {/* a click on the dialog itself (not its contents) is a click on the backdrop */}
      <dialog ref={box} className="calc" aria-labelledby="calc-title" onClick={(e) => e.target === box.current && box.current.close()}>
        <div className="calc-body">
          <h2 id="calc-title">how it's calculated</h2>
          <dl>
            <dt>points</dt>
            <dd>
              Guess right: 100{v.settings.speedBonus && `, plus up to ${MAX_SPEED_BONUS} for being fast`}. Guess wrong: 0. If it's your reel, you get 100 × the share of votes that named you, so 3 out of 6 votes is 50. If a reel belongs to several people, a vote for any of them counts for all of them.
            </dd>
            <dt>most voted for</dt>
            <dd>Most votes received on reels that weren't theirs. It doesn't change anyone's points.</dd>
            <dt>most based fyp / most vile fyp</dt>
            <dd>Most Yeah!s and most Nah!s in total on their reels. You can't react to your own. If a reel belongs to several people, they all get the count.</dd>
            {fun && (
              <>
                <dt>doomscroller final boss / most employed</dt>
                <dd>
                  Most and fewest reels per day: reels in the time range they picked, divided by the days those cover (at least 7).
                  <small>{maths(fun.most)}</small>
                  <small>{maths(fun.least)}</small>
                </dd>
              </>
            )}
            <dt>ties</dt>
            <dd>Tied players share the award, or the same place and medal on the scoreboard.</dd>
          </dl>
          <button className="btn small" onClick={() => box.current?.close()}>
            close
          </button>
        </div>
      </dialog>
    </>
  );
}

const AWARD_COUNT: Record<Award["key"], (n: number) => ReactNode> = {
  voted: (n) => `people voted for them on others' reels ${n} ${n === 1 ? "time" : "times"}`,
  based: (n) => <YeahNah up n={n} />,
  vile: (n) => <YeahNah up={false} n={n} />,
};

/** "7 [figure] Yeah! 's": the count with the same little figure as the phone's buttons. */
function YeahNah({ up, n }: { up: boolean; n: number }) {
  return (
    <>
      {n} <ReactFigure up={up} className="award-fig" /> {up ? "Yeah!" : "Nah!"}{n === 1 ? "" : " 's"}
    </>
  );
}

const WINDOW_LABEL: Record<number, string> = { 7: "the last 7 days", 14: "the last 2 weeks", 30: "the last month", 90: "the last 3 months" };

/**
 * Two just-for-fun cards beside the results: who scrolls the most ("doomscroller final boss")
 * and the least ("most employed"). Players can pick different time windows, so they're ranked
 * by reels per day, and each shows their own count and window.
 */
function FunCards({ v }: { v: LobbyView }) {
  const fun = funWinners(v);
  if (!fun) return null;
  return (
    <>
      <FunCard side="left" title="doomscroller final boss" players={fun.most} />
      <FunCard side="right" title="most employed" players={fun.least} />
    </>
  );
}

const reelsPerDay = (p: PublicPlayer) => p.poolCount / p.poolDays;
const perDay = (p: PublicPlayer) => reelsPerDay(p).toFixed(1);

/** Who has the most and fewest reels per day, or null when there's nobody to compare. */
function funWinners(v: LobbyView): { most: PublicPlayer[]; least: PublicPlayer[] } | null {
  const counted = v.players.filter((p) => p.poolCount > 0 && p.poolDays > 0);
  const rates = counted.map(reelsPerDay);
  const hi = Math.max(...rates);
  const lo = Math.min(...rates);
  if (counted.length < 2 || hi === lo) return null;
  return { most: counted.filter((p) => reelsPerDay(p) === hi), least: counted.filter((p) => reelsPerDay(p) === lo) };
}

function FunCard({ side, title, players }: { side: "left" | "right"; title: string; players: PublicPlayer[] }) {
  const pen = `fun-pen-${side}`;
  return (
    <aside className={`fun-card ${side}`}>
      <svg width="0" height="0" aria-hidden="true">
        <Pen id={pen} />
      </svg>
      <h3>{title}</h3>
      {players.slice(0, 3).map((p) => (
        <div key={p.id} className="fun-who">
          <span className="fun-frame">
            {/* a wobbly hand-drawn box around the emote, and a squiggle under it */}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path filter={`url(#${pen})`} d="M8 10 Q50 5 93 9 Q96 50 91 92 Q50 96 7 90 Q4 50 8 10 Z" />
            </svg>
            <Avatar a={p.avatar} />
          </span>
          <svg className="fun-squiggle" viewBox="0 0 100 14" aria-hidden="true">
            <path filter={`url(#${pen})`} d="M4 9 Q16 1 28 8 T52 8 T76 8 T96 6" />
          </svg>
          <b>{p.name}</b>
          <small>
            {p.poolCount} {p.poolCount === 1 ? "reel" : "reels"} {p.poolVia === "both" ? "liked or saved" : p.poolVia} in {WINDOW_LABEL[p.poolDays] ?? `the last ${p.poolDays} days`}{" "}
            <span className="rate">({perDay(p)} per day)</span>
          </small>
        </div>
      ))}
    </aside>
  );
}

/** The end-of-game awards: most voted for (wrongly), most liked and most disliked reels. */
function Awards({ v }: { v: LobbyView }) {
  if (!v.awards?.length) return null;
  return (
    <ul className="awards">
      {v.awards.map((a) => {
        return (
          <li key={a.key}>
            <small>🏆 {a.title}</small>
            <span className="award-who">
              <PlayerList players={playersById(v, a.playerIds)} max={3} />
            </span>
            <small className={a.key === "voted" ? "" : "award-count"}>{AWARD_COUNT[a.key](a.count)}</small>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Everyone in the lobby as a tile, greyed out until they vote. The owner never votes; the
 * server lights them up on their own at a random moment, so the grid can't give them away.
 */
function VotedGrid({ v }: { v: LobbyView }) {
  const voted = new Set(v.round?.voted ?? []);
  return (
    <section className="who-voted">
      <h2>players that voted</h2>
      <ul className="voted-grid">
        {v.players.map((p) => (
          <li key={p.id} className={voted.has(p.id) ? "lit" : ""}>
            <Avatar a={p.avatar} />
            <span className="nm">{p.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EndGame() {
  return (
    <button className="btn small ghost" onClick={() => confirm("End the game now?") && socket.emit("endGame")}>
      end game
    </button>
  );
}

/** Players in a row, comma separated, "+N more" past `max`. Each is an emote and name unless `item` draws it. */
function PlayerList({ players: all, max = all.length, className = "who", item }: { players: PublicPlayer[]; max?: number; className?: string; item?: (p: PublicPlayer) => ReactNode }) {
  const players = all.slice(0, max);
  return (
    <>
      {players.map((p, i) => (
        <span key={p.id} className={className}>
          {item ? item(p) : (
            <>
              <Avatar a={p.avatar} />
              {p.name}
            </>
          )}
          {i < players.length - 1 && <span className="comma">,</span>}
        </span>
      ))}
      {all.length > max && <span className={className}>+{all.length - max} more</span>}
    </>
  );
}
