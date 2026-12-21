import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Avatar } from "../components/Avatar.tsx";
import { ReactFigure } from "../components/ReactFigure.tsx";
import { Thumb } from "../components/Thumb.tsx";
import { playMusic } from "../lib/tvAudio.ts";
import type { GameSummary, PlayedReel } from "../../shared/types.ts";
import { TvReel } from "./TvReel.tsx";

/** "liked by", "saved by", or both when a shared reel was liked by one and saved by another. */
export function viaLabel(vias: Iterable<string>): "liked by" | "saved by" | "liked / saved by" {
  const s = new Set(vias);
  return s.size > 1 ? "liked / saved by" : s.has("saved") ? "saved by" : "liked by";
}

/** "+100", or "+120–180" when the speed bonus gave people different amounts. */
export function ptsLabel(points: number[]): string {
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  return lo === hi ? `+${lo}` : `+${lo}–${hi}`;
}

/** Laid out like the reveal: whose reel it was, who got points for it, and who gave it a Yeah! or a Nah!. */
function Facts({ reel, people, max = Infinity }: { reel: PlayedReel; people: GameSummary["people"]; max?: number }) {
  const owners = Object.keys(reel.ownerVia);
  const right = Object.keys(reel.gains)
    .filter((id) => !owners.includes(id))
    .sort((a, b) => reel.gains[b] - reel.gains[a]);
  /** Names with commas: everyone, or the first `max` and "+N more". */
  const names = (ids: string[], after?: (id: string) => ReactNode) => (
    <>
      {ids.slice(0, max).map((id, i, shown) => (
        <span key={id} className="who">
          <Avatar a={people[id]?.avatar} />
          <span className="nm">{people[id]?.name}</span>
          {after?.(id)}
          {i < shown.length - 1 && <span className="comma">,</span>}
        </span>
      ))}
      {ids.length > max && <span className="summary-more">+{ids.length - max} more</span>}
    </>
  );
  return (
    <span className="summary-facts">
      <span className="summary-row row-owners">
        <span className="summary-label">{viaLabel(Object.values(reel.ownerVia))}</span>
        {names(owners, (id) => reel.gains[id] > 0 && <small className="pts">+{reel.gains[id]}</small>)}
      </span>
      <span className="summary-row row-right">
        {right.length ? (
          <>
            <b className="pts">{ptsLabel(right.map((id) => reel.gains[id]))}</b>
            {names(right)}
          </>
        ) : (
          <span className="summary-more">nobody got it</span>
        )}
      </span>
      {[true, false].map((up) => {
        const ids = up ? reel.yeahs : reel.nahs;
        return (
          ids.length > 0 && (
            <span key={String(up)} className={`summary-row row-${up ? "yeahs" : "nahs"}`}>
              <span className="summary-label">
                <ReactFigure up={up} className="award-fig" /> {up ? "Yeah!" : "Nah!"}
              </span>
              {names(ids)}
            </span>
          )
        );
      })}
    </span>
  );
}

/** The small link under "back to lobby": every reel from this game and how it went, with a click to watch it again. */
export function ReelSummary({ summary: { reels, people } }: { summary: GameSummary }) {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false); // thumbnails only load once it's opened
  const [watching, setWatching] = useState<number | null>(null);
  const reel = watching === null ? undefined : reels[watching];

  // The dialog is what scrolls, and it jumps to the top while the list is hidden: go back to where it was.
  const place = useRef(0);
  useLayoutEffect(() => {
    if (open && watching === null && box.current) box.current.scrollTop = place.current;
  }, [open, watching]);

  // The results music makes room for the reel's own sound.
  const quiet = !!reel;
  useEffect(() => {
    if (!quiet) return;
    playMusic(null);
    return () => playMusic("results");
  }, [quiet]);

  if (!reels.length) return null;
  return (
    <>
      <button
        className="link debug-link summary-link"
        onClick={() => {
          place.current = 0;
          setOpen(true);
          box.current?.showModal();
        }}
      >
        reel summary
      </button>
      {/* a click on the dialog itself (not its contents) is a click on the backdrop */}
      <dialog
        ref={box}
        className="calc summary"
        aria-labelledby="summary-title"
        onClick={(e) => e.target === box.current && box.current.close()}
        onClose={() => {
          setOpen(false);
          setWatching(null);
        }}
      >
        {open && (
          <div className="calc-body">
            <div className="summary-head">
              <h2 id="summary-title">{reel ? `reel ${watching! + 1} of ${reels.length}` : "reel summary"}</h2>
              {reel && (
                <button className="btn small" onClick={() => setWatching(null)}>
                  ← all reels
                </button>
              )}
              <button className="btn small" onClick={() => box.current?.close()}>
                close
              </button>
            </div>
            {reel && (
              <div className="summary-watch">
                <TvReel key={reel.code} code={reel.code} kind={reel.kind} phase="replay" deadline={null} offset={0} />
                <Facts reel={reel} people={people} />
              </div>
            )}
            {/* hidden rather than removed while watching, so the thumbnails don't load again */}
            <ul className="summary-list" hidden={!!reel}>
              {reels.map((r, i) => (
                <li key={r.code}>
                  <button className="summary-reel" title="watch it again" onClick={() => {
                      place.current = box.current?.scrollTop ?? 0;
                      setWatching(i);
                    }}>
                    <span className="summary-thumb">
                      <Thumb code={r.code} kind={r.kind} creator={r.creator} />
                      <span className="summary-play">▶ {i + 1}</span>
                    </span>
                    <Facts reel={r} people={people} max={3} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </dialog>
    </>
  );
}
