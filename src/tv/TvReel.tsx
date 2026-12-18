import { useEffect, useRef, useState } from "react";
import { ReelEmbed } from "../components/ReelEmbed.tsx";
import { useVolumes } from "../lib/tvAudio.ts";
import { VolumeSlider } from "./VolumeControls.tsx";

/** watch: autoplay on loop · vote: paused · reveal: back to the start, paused, host can replay it */
export type ReelMode = "watch" | "vote" | "reveal";
import type { ReelKind } from "../../shared/types.ts";

/**
 * Plays the reel on the TV. If the server could resolve a direct video URL
 * (yt-dlp installed), it's a real <video> that autoplays with sound. Otherwise
 * it falls back to Instagram's embed, which needs one click on ▶.
 *
 * It plays while everyone's watching, pauses when voting opens, and at the reveal goes
 * back to the start (paused) so the host can watch the whole thing if they want.
 * The embed fallback can't be controlled from code, so none of that applies to it.
 */
export function TvReel({ code, kind, mode }: { code: string; kind: ReelKind; mode: ReelMode }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const { reel: volume } = useVolumes();

  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume, src]);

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
    if (mode === "vote") return void v.pause();
    if (mode === "reveal") {
      v.pause();
      v.currentTime = 0;
      return;
    }
    v.muted = false;
    let current = true; // false once the mode changes, so a late rejection can't restart the reel
    v.play().catch((err: unknown) => {
      // Only a blocked-autoplay error means "no sound allowed yet": play muted instead.
      // Anything else (e.g. AbortError because voting opened and we paused it) is ignored.
      if (!current || (err as { name?: string })?.name !== "NotAllowedError") return;
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
    });
    return () => {
      current = false;
    };
  }, [src, mode]);

  const togglePlay = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      if (v.ended) v.currentTime = 0;
      v.muted = false;
      setMuted(false);
      v.play().catch(() => {});
    } else v.pause();
  };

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
      <video
        ref={ref}
        src={src}
        playsInline
        loop={mode === "watch"}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setSrc(null)}
      />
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
      <div className="reel-controls">
        {mode === "reveal" && (
          <button className="btn small" onClick={togglePlay}>
            {isPlaying ? "⏸ pause" : "▶ watch the whole reel"}
          </button>
        )}
        <VolumeSlider which="reel" label="🎬 reel" />
      </div>
    </div>
  );
}
