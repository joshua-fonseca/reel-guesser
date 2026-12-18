import { useState } from "react";
import { emitAck } from "../lib/game.ts";
import { screenId } from "../lib/storage.ts";

export function TvHome() {
  const [err, setErr] = useState("");
  return (
    <main className="tv tv-home">
      <header className="hero">
        <h1>reel guesser</h1>
        <div className="divider" aria-hidden="true">
          <span />
        </div>
        <p>put this screen where everyone can see it. players join on their phones.</p>
      </header>
      <button
        className="btn primary"
        onClick={() =>
          emitAck("host", { screenId: screenId() }).catch((e) => setErr(e.message))
        }
      >
        host a game on this screen
      </button>
      {err && <p className="error">{err}</p>}
      <a className="link" href="/">
        joining as a player? go here
      </a>
    </main>
  );
}
