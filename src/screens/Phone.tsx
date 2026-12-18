// What players see on their phones while the TV runs the show.
import { leaveLobby, socket } from "../lib/game.ts";
import { ranked } from "../lib/estimate.ts";
import { TimerBar } from "../components/Timer.tsx";
import type { ReactNode } from "react";
import type { LobbyView } from "../../shared/types.ts";
import { Avatar } from "../components/Avatar.tsx";

function Me({ v }: { v: LobbyView }) {
  const me = v.players.find((p) => p.id === v.you);
  if (!me) return null;
  const rank = ranked(v).findIndex((p) => p.id === me.id) + 1;
  return (
    <div className="me-bar">
      <span>
        <Avatar a={me.avatar} /> {me.name}
      </span>
      <span>
        {me.score} pts{v.phase !== "lobby" && rank ? ` · #${rank}` : ""}
      </span>
    </div>
  );
}

export function PhoneLobby({ v }: { v: LobbyView }) {
  const me = v.players.find((p) => p.id === v.you);
  return (
    <main className="page phone-center">
      <Avatar a={me?.avatar} className="huge" />
      <h1>you're in, {me?.name}</h1>
      <p className="hint">
        lobby {v.code} · {v.players.length} player{v.players.length === 1 ? "" : "s"}. watch the TV. the game starts when the host is ready.
      </p>
      {!v.screenConnected && <p className="notice">the TV disconnected. waiting for it to come back…</p>}
      {v.notice && <p className="notice">{v.notice}</p>}
      <ul className="avatar-row small">
        {v.players.map((p) => (
          <li key={p.id} className={p.connected ? "" : "dim"}>
            <Avatar a={p.avatar} />
            <small>{p.name}</small>
          </li>
        ))}
      </ul>
      <button className="link" onClick={leaveLobby}>
        leave lobby
      </button>
    </main>
  );
}

export function PhoneRound({ v, offset }: { v: LobbyView; offset: number }) {
  const r = v.round!;
  const byId = new Map(v.players.map((p) => [p.id, p]));

  if (v.phase === "watch")
    // Same screen for everyone (a peek at the owner's phone gives nothing away); the owner
    // just gets the "shhh." reminder at the bottom.
    return (
      <main className={`page phone-center${r.isYours ? " owner-watch" : ""}`}>
        <Me v={v} />
        <span className="av huge">📺</span>
        <h1>watch the reel on the TV</h1>
        {v.deadline === null ? <p className="hint">the reel's loading…</p> : <TimerBar deadline={v.deadline} offset={offset} label="voting opens in" />}
        {r.isYours && <Shhh />}
      </main>
    );

  if (v.phase === "guess") {
    // Your own reel: the same screen as everyone else's (so a glance at your phone gives
    // nothing away), with every name greyed out and a reminder at the bottom.
    if (r.isYours)
      return (
        <main className="page owner-vote">
          <Me v={v} />
          <TimerBar deadline={v.deadline} offset={offset} label="who liked it?" />
          <VoteGrid v={v} disabled />
          <Shhh />
        </main>
      );
    if (r.myVote) {
      // Voted: the screen splits into Yeah! (top) and Nah! (bottom) for the end-of-game awards.
      const p = byId.get(r.myVote);
      return (
        <ReactSplit v={v}>
          <small>
            locked in: <Avatar a={p?.avatar} /> {p?.name}
          </small>
          <TimerBar deadline={v.deadline} offset={offset} />
        </ReactSplit>
      );
    }
    return (
      <main className="page">
        <Me v={v} />
        <TimerBar deadline={v.deadline} offset={offset} label="who liked it?" />
        <VoteGrid v={v} />
      </main>
    );
  }

  // reveal: Kahoot-style full-screen result
  const owners = (r.ownerIds ?? []).map((id) => byId.get(id)?.name).filter(Boolean).join(" & ");
  const gain = r.gains?.[v.you] ?? 0;
  if (r.isYours) {
    const fooled = Object.values(r.votes ?? {}).filter((g) => !(r.ownerIds ?? []).includes(g)).length;
    const total = Object.keys(r.votes ?? {}).length;
    return (
      <main className="result neutral">
        <div className="result-big">{gain > 0 ? `+${gain}` : "😳"}</div>
        <h1>that was yours</h1>
        <p>
          {total - fooled} of {total} guessed you
        </p>
        <Me v={v} />
      </main>
    );
  }
  // The Yeah!/Nah! split stays up through the reveal (so there's time to react); the middle
  // turns into your result, Kahoot colours and all. It goes when the next reel starts.
  const right = gain > 0;
  return (
    <ReactSplit v={v} className={`result-mid ${right ? "right" : "wrong"}`}>
      <div className="result-big">{right ? `+${gain}` : r.myVote ? "✕" : "⏱"}</div>
      <b>{right ? "correct!" : r.myVote ? "nope" : "too slow"}</b>
      <small>it was {owners}</small>
    </ReactSplit>
  );
}

/** The owner's reminder, pinned to the bottom of an otherwise ordinary-looking screen. */
function Shhh() {
  return (
    <div className="shhh">
      <b>shhh.</b>
      <p>it's your reel. don't leak your screen</p>
    </div>
  );
}

/** Everyone but you, as buttons to vote for. Disabled (all greyed out) on your own reel. */
function VoteGrid({ v, disabled = false }: { v: LobbyView; disabled?: boolean }) {
  return (
    <div className={`vote-grid${disabled ? " off" : ""}`}>
      {v.players
        .filter((p) => p.id !== v.you)
        .map((p) => (
          <button key={p.id} className="vote" disabled={disabled} onClick={() => socket.emit("vote", p.id)}>
            <Avatar a={p.avatar} />
            <span>{p.name}</span>
          </button>
        ))}
    </div>
  );
}

/** Yeah! fills the top half of the screen, Nah! the bottom half, with `children` in a strip between. */
function ReactSplit({ v, className = "", children }: { v: LobbyView; className?: string; children: ReactNode }) {
  return (
    <main className="react-split">
      <ReactButton v={v} value={1} />
      <div className={`react-mid ${className}`}>
        {children}
        <p className="react-hint">do you like this reel? (for awards at the end)</p>
      </div>
      <ReactButton v={v} value={-1} />
    </main>
  );
}

/** Yeah! or Nah! on the current reel; pressing the one you already picked takes it back. */
function ReactButton({ v, value }: { v: LobbyView; value: 1 | -1 }) {
  const on = v.round?.myReaction === value;
  return (
    <button
      className={`react ${value === 1 ? "up" : "down"}${on ? " on" : ""}`}
      aria-pressed={on}
      aria-label={value === 1 ? "like this reel" : "dislike this reel"}
      onClick={() => socket.emit("react", on ? 0 : value)}
    >
      <ReactFigure up={value === 1} />
      <span className="react-word">{value === 1 ? "Yeah!" : "Nah!"}</span>
    </button>
  );
}

/** A little round-headed figure with a + beside it (happy, yeah) or a − (glum, nah). */
function ReactFigure({ up }: { up: boolean }) {
  const id = up ? "react-yeah" : "react-nah";
  const [light, dark] = up ? ["#8fd14f", "#3c9a1e"] : ["#f04545", "#a8121c"];
  return (
    <svg className="react-fig" viewBox="0 0 100 120" aria-hidden="true">
      <defs>
        {/* in figure units, so the flat − (zero height) still gets painted */}
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="116">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`} stroke={`url(#${id})`}>
        {/* body: narrow at the neck, flaring to the base */}
        <path d="M33 50 Q42 56 51 50 L64 110 Q42 117 20 110 Z" stroke="none" />
        {/* a + (yeah) or − (nah) beside the figure */}
        <path d={up ? "M62 90 H94 M78 74 V106" : "M62 90 H94"} strokeWidth="11" fill="none" />
        {/* head */}
        <circle cx="42" cy="29" r="23" stroke="none" />
      </g>
      <g fill="#fff" stroke="#fff">
        <rect x="31" y="17" width="6" height="12" rx="3" stroke="none" />
        <rect x="47" y="17" width="6" height="12" rx="3" stroke="none" />
        <path d={up ? "M31 36 Q42 46 53 36" : "M31 43 Q42 33 53 43"} strokeWidth="4.5" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}

export function PhoneResults({ v }: { v: LobbyView }) {
  const list = ranked(v);
  const rank = list.findIndex((p) => p.id === v.you) + 1;
  const me = list[rank - 1];
  return (
    <main className="page phone-center">
      <Avatar a={["🥇", "🥈", "🥉"][rank - 1] ?? me?.avatar} className="huge" />
      <h1>you finished #{rank}</h1>
      <p className="hint">
        {me?.score} points · results are on the TV
      </p>
      {(v.awards ?? [])
        .filter((a) => a.playerIds.includes(v.you))
        .map((a) => (
          <p key={a.key} className="my-award">
            🏆 {a.title}
          </p>
        ))}
      <button className="link" onClick={leaveLobby}>
        leave
      </button>
    </main>
  );
}
