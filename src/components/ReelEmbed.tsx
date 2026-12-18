import { useState } from "react";
import type { ReelKind } from "../../shared/types.ts";

export function reelUrl(code: string, kind: ReelKind) {
  return `https://www.instagram.com/${kind === "p" ? "p" : "reel"}/${code}/`;
}

/**
 * Instagram's official embed iframe. It can't be autoplayed or paused from code,
 * so players tap play themselves; we just control how long it's visible.
 */
export function ReelEmbed({ code, kind, compact = false }: { code: string; kind: ReelKind; compact?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`embed ${compact ? "compact" : ""}`}>
      {!loaded && <div className="embed-loading">Loading reel…</div>}
      <iframe
        key={code}
        src={`${reelUrl(code, kind)}embed/`}
        title="Instagram reel"
        allow="autoplay; encrypted-media; picture-in-picture; clipboard-write"
        allowFullScreen
        scrolling="no"
        onLoad={() => setLoaded(true)}
      />
      <a className="embed-open" href={reelUrl(code, kind)} target="_blank" rel="noreferrer">
        Open in Instagram ↗
      </a>
    </div>
  );
}
