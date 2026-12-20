import { useEffect, useRef, useState } from "react";
import { ReelEmbed } from "../components/ReelEmbed.tsx";
import { useVolumes } from "../lib/tvAudio.ts";
import { VolumeSlider } from "./VolumeControls.tsx";
import type { Phase, ReelKind } from "../../shared/types.ts";

/** The round phases the reel is on screen for, or "replay" when it's watched again after the game. */
export type ReelPhase = Extract<Phase, "watch" | "guess" | "reveal"> | "replay";

/**
 * Plays the reel on the TV. If the server could resolve a direct video URL
 * (yt-dlp installed), it's a real <video> that autoplays with sound. Otherwise
 * it falls back to Instagram's embed, which needs one click on ▶.
 *
 * It plays while everyone's watching, pauses when voting opens, and at the reveal goes
 * back to the start (paused). The host can then watch the whole thing, or continue from
 * where voting cut it off.
 * The embed fallback can't be paused from code, so it's taken off the screen while people
 * vote and comes back, stopped, at the reveal.
 */
export function TvReel({ code, kind, phase: serverPhase, deadline, offset }: { code: string; kind: ReelKind; phase: ReelPhase; deadline: number | null; offset: number }) {
  // Stop when our own clock hits zero, so a late or lost message from the server can't leave the reel running.
  const [timeUp, setTimeUp] = useState(false);
  useEffect(() => {
    if (serverPhase !== "watch" || deadline === null) return;
    const t = setTimeout(() => setTimeUp(true), Math.max(0, deadline - (Date.now() + offset)));
    return () => clearTimeout(t);
  }, [serverPhase, deadline, offset]);
  const phase: ReelPhase = serverPhase === "watch" && timeUp ? "guess" : serverPhase;
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const [muted, setMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [resumeAt, setResumeAt] = useState(0); // seconds; where the reel last stopped partway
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

  /** Remembers where the reel stopped, unless it's at the very start or the end. */
  const markSpot = (v: HTMLVideoElement) => {
    if (v.currentTime > 0 && !v.ended) setResumeAt(v.currentTime);
  };

  useEffect(() => {
    const v = ref.current;
    if (!v || !src) return;
    if (phase === "guess" || phase === "reveal") {
      v.pause();
      markSpot(v);
    }
    if (phase === "guess") return;
    if (phase === "reveal") {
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
  }, [src, phase]);

  const playFrom = (seconds: number) => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = seconds;
    v.muted = false;
    setMuted(false);
    v.play().catch(() => {});
  };

  if (src === undefined) return <div className="tv-reel loading">loading reel…</div>;
  if (src === null)
    return (
      <div className="tv-reel">
        {phase === "guess" ? <div className="embed embed-paused">time's up</div> : <ReelEmbed code={code} kind={kind} />}
        <p className="hint center">{phase === "guess" ? "the reel comes back after the vote" : "click ▶ on the reel to play"}</p>
      </div>
    );
  return (
    <div className="tv-reel">
      <video
        ref={ref}
        src={src}
        playsInline
        loop={phase === "watch"}
        onPlay={(e) => {
          if (phase === "guess") e.currentTarget.pause(); // e.g. a keyboard's play key
          else setIsPlaying(true);
        }}
        onPause={(e) => {
          setIsPlaying(false); // also fires when the reel reaches its end
          markSpot(e.currentTarget);
        }}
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
        {(phase === "reveal" || phase === "replay") && (
          <div className="reel-buttons">
            {isPlaying ? (
              <button className="btn small" onClick={() => ref.current?.pause()}>
                ⏸ pause
              </button>
            ) : (
              <>
                <button className="btn small" onClick={() => playFrom(0)}>
                  ▶ watch the whole reel
                </button>
                {resumeAt > 0 && (
                  <button className="btn small" onClick={() => playFrom(resumeAt)}>
                    ▶ continue reel
                  </button>
                )}
              </>
            )}
          </div>
        )}
        <VolumeSlider which="reel" label="reel" />
      </div>
    </div>
  );
}
