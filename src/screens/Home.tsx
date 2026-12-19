import { useEffect, useRef, useState } from "react";
import { emitAck } from "../lib/game.ts";
import type { LikedReel } from "../lib/parseLikes.ts";
import { getAvatar, getName, playerId, setAvatar, setName, type ImportOpts } from "../lib/storage.ts";
import { ImportPanel } from "./ImportPanel.tsx";
import { EMOTES } from "../../shared/emotes.ts";
import { MAX_NAME, cutName } from "../../shared/types.ts";
import { Avatar } from "../components/Avatar.tsx";

export function Home({
  likes,
  opts,
  poolCount,
  onImport,
}: {
  likes: LikedReel[];
  opts: ImportOpts;
  poolCount: number;
  onImport: (likes: LikedReel[], opts: ImportOpts) => void;
}) {
  const [name, setN] = useState(() => cutName(getName()));
  const [avatar, setA] = useState(getAvatar());
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("code")?.toUpperCase() ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const grid = useRef<HTMLDivElement>(null);

  // The picker scrolls inside its own box; start it with your saved avatar in view.
  useEffect(() => {
    const box = grid.current;
    const on = box?.querySelector<HTMLElement>(".avatar-pick.on");
    if (box && on)
      box.scrollTop += on.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.clientHeight - on.offsetHeight) / 2;
  }, []);

  const ready = name.trim().length > 0 && poolCount > 0;

  async function go() {
    setError("");
    setName(name.trim());
    setAvatar(avatar);
    setBusy(true);
    try {
      await emitAck("join", { playerId: playerId(), name: name.trim(), avatar, poolCount, code: code.trim().toUpperCase() });
      history.replaceState(null, "", location.pathname);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <header className="hero">
        <h1>reel guesser</h1>
        <div className="divider" aria-hidden="true"><span /></div>
        <p>whose liked reel is this? a party game for up to 20 friends.</p>
      </header>

      <ImportPanel likes={likes} opts={opts} onChange={onImport} />

      <section className="card">
        <h2>2 · name and avatar</h2>
        <input className="big" placeholder={`name (max ${MAX_NAME} letters)`} maxLength={MAX_NAME} value={name} onChange={(e) => setN(e.target.value)} />
        <div className="avatars" ref={grid}>
          {EMOTES.map((e) => (
            <button key={e.id} className={`avatar-pick ${e.id === avatar ? "on" : ""}`} onClick={() => setA(e.id)} title={e.code} aria-label={e.code}>
              <Avatar a={e.id} />
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>3 · join</h2>
        {!ready && <p className="hint">{poolCount === 0 ? "import your reels first." : "enter your name."}</p>}
        <div className="row">
          <input
            className="big code-input"
            placeholder="CODE"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          />
          <button className="btn primary" disabled={!ready || busy || code.length !== 6} onClick={go}>
            join
          </button>
        </div>
        <p className="hint">the code is on the TV.</p>
        {error && <p className="error">{error}</p>}
      </section>
      <a className="link center-block" href="/tv">
        hosting? open this on the TV →
      </a>
      <a className="link debug-link" href="/debug">
        debug
      </a>
    </main>
  );
}
