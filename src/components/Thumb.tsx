import { useState } from "react";
import type { ReelKind } from "../../shared/types.ts";

/**
 * Thumbnail via Instagram's public /media/ redirect (→ CDN jpeg). No API key needed.
 * If Instagram refuses (rate limit, deleted reel), fall back to the creator's name.
 */
export function Thumb({ code, creator, onFail }: { code: string; kind: ReelKind; creator?: string; onFail?: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="thumb">
      {failed ? (
        <div className="thumb-fallback">{creator ? `@${creator}` : "reel"}</div>
      ) : (
        <img
          src={`https://www.instagram.com/p/${code}/media/?size=m`}
          alt={creator ? `reel by @${creator}` : "reel"}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => {
            setFailed(true);
            onFail?.();
          }}
        />
      )}
    </div>
  );
}
