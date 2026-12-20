import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/Avatar.tsx";
import { Thumb } from "../components/Thumb.tsx";
import { playMusic } from "../lib/tvAudio.ts";
import type { PlayedReel } from "../../shared/types.ts";
import { TvReel } from "./TvReel.tsx";

/** "liked by", "saved by", or both when a shared reel was liked by one and saved by another. */
export function viaLabel(vias: Iterable<string>): "liked by" | "saved by" | "liked / saved by" {
  const s = new Set(vias);
  return s.size > 1 ? "liked / saved by" : s.has("saved") ? "saved by" : "liked by";
}

function Owners({ reel }: { reel: PlayedReel }) {
  return (
    <div className="summary-owners">
      <small>{viaLabel(reel.owners.map((o) => o.via))}</small>
      {reel.owners.map((o) => (
        <span key={o.id} className="who">
          <Avatar a={o.avatar} />
          {o.name}
        </span>
      ))}
    </div>
  );
}

/** The small link under "back to lobby": every reel from this game, whose it was, and a click to watch it again. */
export function ReelSummary({ reels }: { reels: PlayedReel[] }) {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false); // thumbnails only load once it's opened
  const [watching, setWatching] = useState<number | null>(null);
  const reel = watching === null ? undefined : reels[watching];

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
                <Owners reel={reel} />
              </div>
            )}
            {/* hidden rather than removed while watching, so going back keeps your place */}
            <ul className="summary-grid" hidden={!!reel}>
              {reels.map((r, i) => (
                <li key={r.code}>
                  <button className="summary-reel" aria-label={`watch reel ${i + 1} again`} onClick={() => setWatching(i)}>
                    <Thumb code={r.code} kind={r.kind} creator={r.creator} />
                    <span className="summary-play" aria-hidden="true">▶ {i + 1}</span>
                  </button>
                  <Owners reel={r} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </dialog>
    </>
  );
}
