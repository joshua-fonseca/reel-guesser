// What players see on their phones while the TV runs the show.
import { leaveLobby, socket } from "../lib/game.ts";
import { ranked } from "../lib/estimate.ts";
import { TimerBar } from "../components/Timer.tsx";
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
    return (
      <main className="page phone-center">
        <Me v={v} />
        <span className="av huge">📺</span>
        <h1>watch the reel on the TV</h1>
        {r.isYours && <p className="notice">🤫 this one's yours. keep a straight face.</p>}
        {v.deadline === null ? <p className="hint">the reel's loading…</p> : <TimerBar deadline={v.deadline} offset={offset} label="voting opens in" />}
      </main>
    );

  if (v.phase === "guess") {
    if (r.isYours)
      return (
        <main className="page phone-center">
          <Me v={v} />
          <span className="av huge">🤫</span>
          <h1>it's yours. sit tight</h1>
          <TimerBar deadline={v.deadline} offset={offset} />
        </main>
      );
    if (r.myVote) {
      const p = byId.get(r.myVote);
      return (
        <main className="page phone-center">
          <Me v={v} />
          <small>locked in</small>
          <Avatar a={p?.avatar} className="huge" />
          <h1>{p?.name}</h1>
          <TimerBar deadline={v.deadline} offset={offset} />
        </main>
      );
    }
    return (
      <main className="page">
        <Me v={v} />
        <TimerBar deadline={v.deadline} offset={offset} label="who liked it?" />
        <div className="vote-grid">
          {v.players
            .filter((p) => p.id !== v.you)
            .map((p) => (
              <button key={p.id} className="vote" onClick={() => socket.emit("vote", p.id)}>
                <Avatar a={p.avatar} />
                <span>{p.name}</span>
              </button>
            ))}
        </div>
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
        <div className="result-big">😳</div>
        <h1>that was yours</h1>
        <p>
          {total - fooled} of {total} guessed you
        </p>
        <Me v={v} />
      </main>
    );
  }
  const right = gain > 0;
  return (
    <main className={`result ${right ? "right" : "wrong"}`}>
      <div className="result-big">{right ? `+${gain}` : r.myVote ? "✕" : "⏱"}</div>
      <h1>{right ? "correct!" : r.myVote ? "nope" : "too slow"}</h1>
      <p>it was {owners}</p>
      <Me v={v} />
    </main>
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
      <button className="link" onClick={leaveLobby}>
        leave
      </button>
    </main>
  );
}
