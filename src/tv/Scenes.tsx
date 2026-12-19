import { useId, type CSSProperties, type ReactNode } from "react";
import { socket } from "../lib/game.ts";
import type { PublicPlayer } from "../../shared/types.ts";
import { Avatar } from "../components/Avatar.tsx";

// "better lobby" scenes: hand-drawn, pen-style props where some players hang out instead
// of sitting in the ring. Each scene is an SVG (drawn in the theme's ink, slightly wobbly
// like a pen line) with players' avatars placed on top as heads. Names sit in a row under
// the drawing, so a floating head never touches a name.

/** How many players each scene holds, in spot order. The ring gets the rest of MAX_PLAYERS. */
export const SCENE_SPOTS = { pool: 2, pingpong: 2, bedroom: 3 } as const;
export type SceneName = keyof typeof SCENE_SPOTS;
export const SCENE_TOTAL = Object.values(SCENE_SPOTS).reduce((a, b) => a + b, 0);

/** A head position and size (viewBox units), where its name goes along the bottom, and float timing. */
type Spot = { x: number; y: number; size: number; nameX: number; float: number };
type Players = (PublicPlayer | undefined)[];

const faint = "color-mix(in srgb, currentColor 10%, transparent)";

/** A pen-wobble filter: strokes are nudged by low-frequency noise, like a hand-drawn line. */
export function Pen({ id }: { id: string }) {
  return (
    <filter id={id} x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4" />
      <feDisplacementMap in="SourceGraphic" scale="2.4" />
    </filter>
  );
}

function Scene({ name, vw, vh, spots, players, children }: { name: SceneName; vw: number; vh: number; spots: Spot[]; players: Players; children: ReactNode }) {
  const pen = `pen-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <div className={`scene scene-${name}`} style={{ aspectRatio: `${vw} / ${vh}` }}>
      <svg viewBox={`0 0 ${vw} ${vh}`} aria-hidden="true">
        <defs>
          <Pen id={pen} />
        </defs>
        <g filter={`url(#${pen})`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {children}
        </g>
      </svg>
      {spots.map((s, i) => (
        <SceneSpot key={i} spot={s} nameW={nameWidth(spots, i, vw)} vw={vw} vh={vh} p={players[i]} />
      ))}
    </div>
  );
}

/** Room for a name under the drawing, in % of its width: up to the nearest neighbour's, so long names never overlap. */
function nameWidth(spots: Spot[], i: number, vw: number): number {
  const nearest = Math.min(...spots.filter((_, j) => j !== i).map((s) => Math.abs(s.nameX - spots[i].nameX)));
  return (nearest / vw) * 100 - 2;
}

function SceneSpot({ spot, nameW, vw, vh, p }: { spot: Spot; nameW: number; vw: number; vh: number; p?: PublicPlayer }) {
  const style = {
    "--av": `${(spot.size / vw) * 100}cqw`,
    "--x": `${(spot.x / vw) * 100}%`,
    "--y": `${(spot.y / vh) * 100}%`,
    "--name-x": `${(spot.nameX / vw) * 100}%`,
    "--name-w": `${nameW}%`,
    "--name-fit": `${nameW / 6.7}cqw`, // a wide 10-letter name is about 6.5 times its font size
    "--float-dur": `${5 + spot.float}s`,
    "--float-delay": `${-spot.float * 2}s`,
    "--float-dir": spot.float > 0.5 ? "reverse" : "normal",
  } as CSSProperties;
  return (
    <div className={`scene-spot ${p ? (p.connected ? "" : "dim") : "empty"}`} style={style}>
      <span className="seat-av">{p && <Avatar a={p.avatar} />}</span>
      <span className="scene-name">
        <span className="seat-name">{p?.name}</span>
        {p && p.poolCount === 0 && <span className="tag warn">no reels</span>}
        {p && (
          <button className="link kick" onClick={() => socket.emit("kick", p.id)} title={`remove ${p.name}`}>
            ✕
          </button>
        )}
      </span>
    </div>
  );
}

/* ---------------- pool: a table seen from above at an angle, one player breaking ---------------- */

// The rack: a triangle pointing at the cue ball, and where each ball flies on the break.
const RACK_AT = [[0, 0], [7, -4], [7, 4], [14, -8], [14, 0], [14, 8], [21, -12], [21, -4], [21, 4], [21, 12]];
const RACK_TO = [[-22, -24], [30, -30], [24, 22], [-6, -34], [38, 2], [8, 30], [34, -18], [44, -8], [40, 14], [20, 34]];
// The felt is a trapezoid (far end narrower): keep every ball's landing spot inside it,
// a ball's width clear of the cushions, so nothing flies off the table.
const FELT = { top: 45, bottom: 123, farL: 70, farR: 230, nearL: 44, nearR: 256 };
function onFelt(x: number, y: number, pad = 7): [number, number] {
  const cy = Math.min(FELT.bottom - pad, Math.max(FELT.top + pad, y));
  const t = (cy - FELT.top) / (FELT.bottom - FELT.top);
  const left = FELT.farL + (FELT.nearL - FELT.farL) * t + pad;
  const right = FELT.farR + (FELT.nearR - FELT.farR) * t - pad;
  return [Math.min(right, Math.max(left, x)), cy];
}
const RACK = RACK_AT.map(([dx, dy], i) => {
  const x = 184 + dx, y = 84 + dy;
  const [tx, ty] = onFelt(x + RACK_TO[i][0], y + RACK_TO[i][1]);
  return { x, y, to: [tx - x, ty - y] };
});

export function PoolScene({ players }: { players: Players }) {
  const [a, b] = players;
  return (
    <Scene
      name="pool"
      vw={300}
      vh={150}
      players={players}
      spots={[
        { x: 24, y: 66, size: 32, nameX: 26, float: 0.2 },
        { x: 262, y: 22, size: 26, nameX: 262, float: 0.7 },
      ]}
    >
      {/* rail and felt, foreshortened: the far end is narrower */}
      <path d="M30 132 L270 132 L238 36 L62 36 Z" fill={faint} />
      <path d="M44 123 L256 123 L230 45 L70 45 Z" />
      <path d="M36 132 L36 146 M264 132 L264 146" />
      {/* pockets: corners and the middle of each long side */}
      {[[47, 121], [253, 121], [72, 47], [228, 47], [57, 84], [243, 84]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5" fill="currentColor" stroke="none" opacity=".75" />
      ))}
      <path d="M96 52 L84 116" strokeWidth="1" opacity=".5" strokeDasharray="2 4" />
      <g className={a ? "breaking" : ""}>
        {RACK.map((ball, i) => (
          <circle
            key={i}
            className="rack-ball"
            cx={ball.x}
            cy={ball.y}
            r="3.6"
            fill={i % 3 ? faint : "currentColor"}
            style={{ "--dx": `${ball.to[0]}px`, "--dy": `${ball.to[1]}px` } as CSSProperties}
          />
        ))}
        <circle className="cue-ball" cx="112" cy="84" r="3.8" fill="var(--bg)" />
      </g>
      {a ? (
        <>
          {/* the breaker, leaning over the end of the table with the cue lined up */}
          <path d="M24 84 L30 104 M24 84 L12 104" />
          <g className="pool-cue">
            <path d="M2 90 L106 84" strokeWidth="2.8" />
            <path d="M22 84 L40 88 L58 87 M24 86 L10 90" />
          </g>
        </>
      ) : (
        <path d="M84 104 L214 62" strokeWidth="2.8" opacity=".7" />
      )}
      {b ? (
        <>
          {/* waiting at the far corner, leaning on an upright cue */}
          <path d="M262 36 L262 60 L256 78 M262 60 L268 78 M262 42 L274 50" />
          <path d="M276 80 L282 8" strokeWidth="2.8" />
        </>
      ) : (
        <path d="M272 120 L290 40" strokeWidth="2.8" opacity=".7" />
      )}
    </Scene>
  );
}

/* ---------------- ping pong: from behind the near player, the table running away from us ---------------- */

export function PingPongScene({ players }: { players: Players }) {
  const [a, b] = players;
  return (
    <Scene
      name="pingpong"
      vw={300}
      vh={170}
      players={players}
      spots={[
        { x: 44, y: 94, size: 36, nameX: 44, float: 0.4 },
        { x: 160, y: 24, size: 20, nameX: 172, float: 0.9 },
      ]}
    >
      {/* table top in perspective, its front edge, legs, centre line */}
      <path d="M70 120 L250 120 L202 62 L118 62 Z" fill={faint} />
      <path d="M70 120 L70 127 L250 127 L250 120" />
      <path d="M78 127 L80 160 M242 127 L240 160 M122 64 L122 92 M198 64 L198 92" />
      <path d="M160 120 L160 62" strokeWidth="1.2" opacity=".6" />
      {/* the net, nearer the far end because of the perspective */}
      <path d="M99 85 L221 85 M99 76 L221 76 M99 76 L99 87 M221 76 L221 87" strokeWidth="1.4" />
      <path d="M114 76 L114 85 M129 76 L129 85 M144 76 L144 85 M160 76 L160 85 M176 76 L176 85 M191 76 L191 85 M206 76 L206 85" strokeWidth=".8" opacity=".6" />
      {b ? (
        <>
          {/* far player, small, behind the far end */}
          <path d="M160 32 L160 62 M160 40 L150 52" />
          <g className="paddle paddle-far">
            <path d="M160 40 L170 43" />
            <path d="M172 44 L175 41" strokeWidth="2.6" />
            <ellipse cx="179" cy="37" rx="4" ry="4.6" fill="currentColor" stroke="none" opacity=".8" />
          </g>
        </>
      ) : (
        <circle cx="186" cy="66" r="3.5" fill={faint} />
      )}
      {a ? (
        <>
          {/* near player: a stick man from behind, bigger and bolder than the far one because
              he's closer. Spine and legs, left arm hanging, right arm up with the paddle. */}
          <path d="M44 112 L44 144 L32 170 M44 144 L57 170" strokeWidth="3" />
          <path d="M44 121 L31 133 L27 147" strokeWidth="3" />
          <g className="paddle paddle-near">
            <path d="M44 121 L60 131 L74 117" strokeWidth="3" />
            <path d="M74 117 L79 111" strokeWidth="4.5" />
            <ellipse cx="85" cy="102" rx="8.5" ry="10" transform="rotate(32 85 102)" fill="currentColor" stroke="none" opacity=".85" />
          </g>
        </>
      ) : (
        <circle cx="96" cy="112" r="6" fill={faint} />
      )}
      {a && b ? (
        <circle r="3" fill="currentColor" stroke="none">
          <animateMotion dur="1.8s" repeatCount="indefinite" path="M87 102 Q140 50 176 74 Q179 52 179 38 Q160 70 130 104 Q104 92 87 102" />
          <animate attributeName="r" dur="1.8s" repeatCount="indefinite" values="3.6;2.2;1.6;2.4;3.6" />
        </circle>
      ) : (
        <circle cx="150" cy="100" r="2.6" fill="currentColor" stroke="none" />
      )}
    </Scene>
  );
}

/* ---------------- bedroom: two in bed (from above), one in an armchair watching them ---------------- */

export function BedroomScene({ players }: { players: Players }) {
  const [a, b, c] = players;
  return (
    <Scene
      name="bedroom"
      vw={330}
      vh={160}
      players={players}
      spots={[
        { x: 55, y: 40, size: 34, nameX: 22, float: 0.1 },
        { x: 115, y: 40, size: 34, nameX: 142, float: 0.6 },
        { x: 262, y: 48, size: 34, nameX: 262, float: 0.3 },
      ]}
    >
      {/* bed: headboard, frame, pillows, blanket with lumps where people are */}
      <path d="M14 10 Q85 4 156 10 L156 20 L14 20 Z" fill={faint} />
      <path d="M18 20 L18 146 Q85 150 152 146 L152 20" />
      <path d="M32 30 Q55 24 78 30 Q82 42 78 54 Q55 58 32 54 Q28 42 32 30 Z" />
      <path d="M92 30 Q115 24 138 30 Q142 42 138 54 Q115 58 92 54 Q88 42 92 30 Z" />
      <path d={`M18 64 Q85 ${a || b ? 56 : 62} 152 64 L152 144 Q85 148 18 144 Z`} fill={faint} />
      <path d="M18 72 Q85 66 152 72" strokeWidth="1.4" />
      {a && <path d="M38 84 Q55 74 72 84 Q76 112 68 134" strokeWidth="1.4" />}
      {b && <path d="M98 84 Q115 74 132 84 Q136 112 128 134" strokeWidth="1.4" />}
      {(a || b) && (
        <g className="zzz" stroke="none" fill="currentColor" fontSize="13">
          <text x="150" y="34">z</text>
          <text x="158" y="22" fontSize="10">z</text>
          <text x="164" y="12" fontSize="8">z</text>
        </g>
      )}
      {/* armchair facing the bed: back on the right, seat and arm towards the left */}
      <path d="M180 150 Q255 147 328 149" strokeWidth="1.2" opacity=".5" />
      <path d="M290 50 Q302 56 298 84 L292 122" />
      <path d="M290 50 Q278 44 272 58 L274 106" />
      <path d="M292 122 L194 122 Q186 114 192 106 L274 106" fill={faint} />
      <path d="M272 92 Q232 88 198 94 Q190 100 194 106" />
      <path d="M288 122 L290 146 M198 122 L196 146" />
      {c ? (
        <>
          {/* sitting, knees towards the bed, popcorn on the lap */}
          <path d="M262 64 L256 104 L218 104 L212 142 M256 104 L228 106 L222 142" />
          <path d="M260 72 L240 86 M260 74 L236 80" />
          <path d="M222 80 L244 80 L240 98 L226 98 Z" fill={faint} />
          <path d="M229 80 L230 98 M236 80 L235 98" strokeWidth="1" />
          <circle cx="228" cy="76" r="3" />
          <circle cx="235" cy="75" r="3" />
          <circle cx="241" cy="77" r="3" />
        </>
      ) : (
        <path d="M200 104 L262 104 L258 92 L206 92 Z" opacity=".6" />
      )}
    </Scene>
  );
}
