import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { socket } from "../lib/game.ts";
import { estimate } from "../lib/estimate.ts";
import { VolumeControls } from "./VolumeControls.tsx";
import { MAX_PLAYERS, MIN_PLAYERS, SETTING_LIMITS, type LobbyView, type Settings } from "../../shared/types.ts";

/**
 * Where phones should go. "" while loading; null when there's no address phones can
 * reach (the TV is on localhost, there's no tunnel, and WSL's address is private).
 */
function useJoinBase(): string | null {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const [base, setBase] = useState<string | null>(local ? "" : location.origin);
  useEffect(() => {
    if (!local) return;
    fetch("/api/info")
      .then((r) => r.json())
      .then((j) => setBase(j.publicUrl || j.urls?.[0] || null))
      .catch(() => setBase(null));
  }, [local]);
  return base;
}

function Stepper({ k, label, unit, v, step = 1 }: { k: keyof Settings; label: string; unit?: string; v: LobbyView; step?: number }) {
  const val = v.settings[k] as number;
  const [lo, hi] = SETTING_LIMITS[k as keyof typeof SETTING_LIMITS];
  const set = (n: number) => socket.emit("settings", { [k]: Math.min(hi, Math.max(lo, n)) });
  const all = k === "maxRounds" && val === 0;
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="stepper">
        <button onClick={() => set(val - step)} disabled={val <= lo}>−</button>
        <b>{all ? "all" : `${val}${unit ?? ""}`}</b>
        <button onClick={() => set(val + step)} disabled={val >= hi}>+</button>
      </div>
    </div>
  );
}

export function TvLobby({ v }: { v: LobbyView }) {
  const base = useJoinBase();
  const [qr, setQr] = useState("");
  const [err, setErr] = useState("");
  const est = estimate(v);
  const notReady = v.players.filter((p) => p.poolCount === 0);
  const joinUrl = base ? `${base}/?code=${v.code}` : "";
  const unreachable = base === null;

  useEffect(() => {
    if (!joinUrl) return;
    const css = getComputedStyle(document.documentElement);
    QRCode.toDataURL(joinUrl, {
      margin: 1,
      width: 480,
      color: { dark: css.getPropertyValue("--ink").trim() || "#34333e", light: css.getPropertyValue("--bg").trim() || "#f2f6f9" },
    }).then(setQr);
  }, [joinUrl]);

  return (
    <main className="tv tv-lobby">
      <section className="tv-join">
        <small>join on your phone</small>
        {unreachable ? (
          <div className="unreachable">
            <b>phones can't reach this laptop yet</b>
            <p>
              stop the game (Ctrl-C in the terminal), run <code>npm run tunnel</code>, then refresh this page.
              the tunnel's link works for everyone, even in the same room.
            </p>
          </div>
        ) : (
          <>
            {qr && <img className="qr" src={qr} alt="QR code to join" />}
            <div className="join-url">{(base ?? "").replace(/^https?:\/\//, "")}</div>
          </>
        )}
        <small>code</small>
        <div className="code">{v.code}</div>
      </section>

      <section className="tv-side">
        <div className="card">
          <h2>
            players <small>{v.players.length}/{MAX_PLAYERS}</small>
          </h2>
          {v.players.length === 0 ? (
            <p className="hint">waiting for phones to join…</p>
          ) : (
            <ul className="tv-players">
              {v.players.map((p) => (
                <li key={p.id} className={p.connected ? "" : "dim"}>
                  <span className="av">{p.avatar}</span>
                  <span className="nm">{p.name}</span>
                  <span className={`tag ${p.poolCount ? "ok" : "warn"}`}>{p.poolCount ? `${p.poolCount}` : "no reels"}</span>
                  <button className="link kick" onClick={() => socket.emit("kick", p.id)} title={`remove ${p.name}`}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2>settings</h2>
          <Stepper k="reelsPerPlayer" label="reels per player" v={v} step={5} />
          <Stepper k="rerollSeconds" label="reroll time" unit="s" v={v} step={15} />
          <Stepper k="watchSeconds" label="reel plays for" unit="s" v={v} />
          <Stepper k="guessSeconds" label="time to vote" unit="s" v={v} step={5} />
          <Stepper k="maxRounds" label="max rounds" v={v} step={10} />
          <label className="setting check">
            <span>speed bonus (up to +50)</span>
            <input type="checkbox" checked={v.settings.speedBonus} onChange={(e) => socket.emit("settings", { speedBonus: e.target.checked })} />
          </label>
          <p className="hint">
            ≈ {est.rounds} rounds · about {est.minutes} min
          </p>
        </div>

        {v.notice && <p className="notice">{v.notice}</p>}
        <button
          className="btn primary wide"
          disabled={v.players.length < MIN_PLAYERS || notReady.length > 0}
          onClick={() => socket.emit("start", (r) => setErr(r.ok ? "" : r.error))}
        >
          {v.players.length < MIN_PLAYERS
            ? `need ${MIN_PLAYERS}+ players`
            : notReady.length
              ? `waiting on ${notReady.map((p) => p.name).join(", ")} to import`
              : "start → everyone picks their reels"}
        </button>
        {err && <p className="error">{err}</p>}
      </section>
      <VolumeControls />
    </main>
  );
}
