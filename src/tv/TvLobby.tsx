import { useEffect, useRef, useState, type CSSProperties } from "react";
import QRCode from "qrcode";
import { socket } from "../lib/game.ts";
import { estimate } from "../lib/estimate.ts";
import { MAX_PLAYERS, MAX_SPEED_BONUS, MIN_PLAYERS, SETTING_LIMITS, type LobbyView, type PublicPlayer, type Settings } from "../../shared/types.ts";
import { Avatar } from "../components/Avatar.tsx";
import { useBetterLobby } from "../lib/prefs.ts";
import { BedroomScene, PingPongScene, PoolScene, SCENE_TOTAL } from "./Scenes.tsx";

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

/* ---- the ring of seats around the join code ---- */

// Small deterministic noise, so the ring looks hand-placed but never moves between renders.
const noise = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x); // 0..1
};

// The stage's usual width:height on a TV, for spacing seats evenly on screen.
const STAGE_ASPECT = 1.35;

/** Angles that split an ellipse into equal lengths *on screen* (equal angles would crowd
 *  the seats on the steep left and right sides). Clockwise from the top; or, with a gap,
 *  clockwise from the gap's far edge round to its near edge, leaving that arc empty. */
function evenAngles(n: number, rx: number, ry: number, gap?: { at: number; half: number }): number[] {
  const steps = 2000;
  const start = gap ? gap.at + gap.half : -Math.PI / 2;
  const sweep = gap ? 2 * Math.PI - 2 * gap.half : 2 * Math.PI;
  const angle = (k: number) => start + (k / steps) * sweep;
  const pt = (t: number) => [Math.cos(t) * rx * STAGE_ASPECT, Math.sin(t) * ry];
  const cum = [0];
  for (let k = 1; k <= steps; k++) {
    const [x0, y0] = pt(angle(k - 1));
    const [x1, y1] = pt(angle(k));
    cum.push(cum[k - 1] + Math.hypot(x1 - x0, y1 - y0));
  }
  const total = cum[steps];
  // A full ring starts a seat at the top; an open ring keeps half a step clear of each gap edge.
  return Array.from({ length: n }, (_, i) => {
    const k = cum.findIndex((c) => c >= ((gap ? i + 0.5 : i) / n) * total);
    return angle(k);
  });
}

type SeatPos = {
  left: number;
  top: number;
  dur: number;
  delay: number;
  dir: string;
};

/** n seats on a slightly wobbly ellipse (radii as % of the stage), plus each one's float timing. */
function ring(n: number, rx: number, ry: number, gap?: { at: number; half: number }): SeatPos[] {
  return evenAngles(n, rx, ry, gap).map((base, i) => {
    const a = base + (noise(i, 1) - 0.5) * 0.05;
    const r = 1 + (noise(i, 2) - 0.5) * 0.06;
    return {
      left: 50 + Math.cos(a) * rx * r,
      top: 50 + Math.sin(a) * ry * r,
      dur: 4.5 + noise(i, 3) * 3, // seconds per float cycle
      delay: -noise(i, 4) * 6, // start part-way through, so they don't bob in sync
      dir: noise(i, 5) < 0.5 ? "normal" : "reverse",
    };
  });
}

/* Two layouts, each with exactly MAX_PLAYERS spots. Spots 0..ring-1 are ring seats; in the
   better lobby the rest are scene spots, in SCENE_SPOTS order (pool, ping pong, bedroom). */
const RING_ONLY = {
  key: "ring",
  seats: ring(MAX_PLAYERS, 43, 41),
  firstScene: MAX_PLAYERS, // no scene spots
};
const BETTER = (() => {
  const n = MAX_PLAYERS - SCENE_TOTAL;
  if (n < 0) throw new Error("more scene spots than players");
  return {
    key: "better",
    // The ring opens at the bottom-left, where the bedroom scene sits.
    seats: ring(n, 38, 38, { at: (3 * Math.PI) / 4, half: 0.62 }),
    firstScene: n,
  };
})();

/** A free scene spot is this many times likelier than a free ring seat, so the first few
 *  players to join usually end up playing pool, ping pong or in the bedroom. */
const SCENE_WEIGHT = 4;

/** A random free spot for a new player, scene spots weighted up. */
function pickSpot(free: number[], firstScene: number): number | undefined {
  const w = (s: number) => (s >= firstScene ? SCENE_WEIGHT : 1);
  let r = Math.random() * free.reduce((a, s) => a + w(s), 0);
  for (const s of free) if ((r -= w(s)) < 0) return s;
  return free[free.length - 1];
}

/** Gives each player a random spot that stays theirs while they're in the lobby. */
function useSeats(players: PublicPlayer[], layout: typeof RING_ONLY): (PublicPlayer | undefined)[] {
  const seatOf = useRef(new Map<string, number>());
  const layoutKey = useRef(layout.key);
  if (layoutKey.current !== layout.key) ((seatOf.current = new Map()), (layoutKey.current = layout.key));
  const ids = new Set(players.map((p) => p.id));
  for (const id of seatOf.current.keys()) if (!ids.has(id)) seatOf.current.delete(id);
  const taken = new Set(seatOf.current.values());
  const free = Array.from({ length: MAX_PLAYERS }, (_, s) => s).filter((s) => !taken.has(s));
  for (const p of players) {
    if (seatOf.current.has(p.id)) continue;
    const spot = pickSpot(free, layout.firstScene);
    if (spot === undefined) break;
    seatOf.current.set(p.id, spot);
    free.splice(free.indexOf(spot), 1);
  }
  const spots: (PublicPlayer | undefined)[] = Array(MAX_PLAYERS).fill(undefined);
  for (const p of players) {
    const s = seatOf.current.get(p.id);
    if (s !== undefined) spots[s] = p;
  }
  return spots;
}

function Seat({ s, p }: { s: SeatPos; p?: PublicPlayer }) {
  const style = {
    left: `${s.left}%`,
    top: `${s.top}%`,
    "--float-dur": `${s.dur}s`,
    "--float-delay": `${s.delay}s`,
    "--float-dir": s.dir,
  } as CSSProperties;
  if (!p)
    return (
      <div className="seat empty" style={style} aria-hidden="true">
        <span className="seat-av" />
        <span className="seat-name" />
      </div>
    );
  return (
    <div className={`seat ${p.connected ? "" : "dim"}`} style={style}>
      <span className="seat-av">
        <Avatar a={p.avatar} />
      </span>
      <span className="seat-name">{p.name}</span>
      {p.poolCount === 0 && <span className="tag warn">no reels</span>}
      <button className="link kick" onClick={() => socket.emit("kick", p.id)} title={`remove ${p.name}`}>
        ✕
      </button>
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
      color: {
        dark: css.getPropertyValue("--ink").trim() || "#34333e",
        light: css.getPropertyValue("--bg").trim() || "#f2f6f9",
      },
    }).then(setQr);
  }, [joinUrl]);

  const better = useBetterLobby();
  const layout = better ? BETTER : RING_ONLY;
  const spots = useSeats(v.players, layout);
  const ringN = layout.seats.length;
  // scene spots, in SCENE_SPOTS order: pool 2, ping pong 2, bedroom 3 (two in bed, one in the chair)
  const scene = (from: number, n: number) => spots.slice(ringN + from, ringN + from + n);

  return (
    <main className="tv tv-lobby">
      <section className="lobby-stage">
        {layout.seats.map((pos, i) => (
          <Seat key={`${layout.key}-${i}`} s={pos} p={spots[i]} />
        ))}
        {better && (
          <div className="stage-scene corner-bl">
            <BedroomScene players={scene(4, 3)} />
          </div>
        )}
        <div className="tv-join">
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
        </div>
      </section>

      <section className={`lobby-side ${better ? "with-scenes" : ""}`}>
        {better && <PingPongScene players={scene(2, 2)} />}
        <div className="lobby-settings">
          <h2>
            settings{" "}
            <small>
              {v.players.length}/{MAX_PLAYERS} players
            </small>
          </h2>
          <Stepper k="reelsPerPlayer" label="reels per player" v={v} step={5} />
          <Stepper k="rerollSeconds" label="reroll time" unit="s" v={v} step={15} />
          <Stepper k="watchSeconds" label="reel plays for" unit="s" v={v} />
          <Stepper k="guessSeconds" label="time to vote" unit="s" v={v} step={5} />
          <Stepper k="maxRounds" label="max rounds" v={v} step={10} />
          <label className="setting check">
            <span>speed bonus (up to +{MAX_SPEED_BONUS})</span>
            <input type="checkbox" checked={v.settings.speedBonus} onChange={(e) => socket.emit("settings", { speedBonus: e.target.checked })} />
          </label>
          <label className="setting check" title="off: a reel counts for everyone who has it in their export. on: only for players who were dealt it.">
            <span>shared likes from hands only</span>
            <input type="checkbox" checked={v.settings.sharedInHandsOnly} onChange={(e) => socket.emit("settings", { sharedInHandsOnly: e.target.checked })} />
          </label>
          <p className="hint">
            ≈ {est.rounds} rounds · about {est.minutes} min
          </p>

          {v.notice && <p className="notice">{v.notice}</p>}
          <button
            className="btn primary wide"
            disabled={v.players.length < MIN_PLAYERS || notReady.length > 0}
            onClick={() => socket.emit("start", (r) => setErr(r.ok ? "" : r.error))}
          >
            {v.players.length < MIN_PLAYERS
              ? `need ${MIN_PLAYERS}+ players`
              : notReady.length
                ? `waiting on ${notReady.length === 1 ? notReady[0].name : `${notReady.length} players`} to import`
                : "start → everyone picks their reels"}
          </button>
          {err && <p className="error">{err}</p>}
        </div>
        {better && <PoolScene players={scene(0, 2)} />}
      </section>
    </main>
  );
}
