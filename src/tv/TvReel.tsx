import { useEffect, useRef, useState } from "react";
import { ReelEmbed } from "../components/ReelEmbed.tsx";
import type { ReelKind } from "../../shared/types.ts";

/**
 * Plays the reel on the TV. If the server could resolve a direct video URL
 * (yt-dlp installed), it's a real <video> that autoplays with sound. Otherwise
 * it falls back to Instagram's embed, which needs one click on ▶.
 */
export function TvReel({ code, kind }: { code: string; kind: ReelKind }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const [muted, setMuted] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let live = true;
    const ctl = new AbortController();
    const timeout = setTimeout(() => ctl.abort(), 30_000); // longer than the server's yt-dlp timeout
    fetch(`/api/video/${code}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((j) => live && setSrc(j.url ?? null))
      .catch(() => live && setSrc(null))
      .finally(() => clearTimeout(timeout));
    return () => {
      live = false;
      ctl.abort();
    };
  }, [code]);

  useEffect(() => {
    const v = ref.current;
    if (!v || !src) return;
    v.muted = false;
    v.play().catch(() => {
      // Browser blocked sound autoplay (no click on the page yet): play muted instead.
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
    });
  }, [src]);

  if (src === undefined) return <div className="tv-reel loading">loading reel…</div>;
  if (src === null)
    return (
      <div className="tv-reel">
        <ReelEmbed code={code} kind={kind} />
        <p className="hint center">click ▶ on the reel to play</p>
      </div>
    );
  return (
    <div className="tv-reel">
      <video ref={ref} src={src} playsInline loop onError={() => setSrc(null)} />
      {muted && (
        <button
          className="btn small unmute"
          onClick={() => {
            if (ref.current) ref.current.muted = false;
            setMuted(false);
          }}
        >
          🔇 click for sound
        </button>
      )}
    </div>
  );
}
