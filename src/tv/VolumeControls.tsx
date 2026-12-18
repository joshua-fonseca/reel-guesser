import { setVolume, useVolumes } from "../lib/tvAudio.ts";

/** Reel + music volume, pinned to the TV's bottom-right corner so it's always in reach. */
export function VolumeControls() {
  const vol = useVolumes();
  const slider = (which: "reel" | "music", label: string) => (
    <label className="vol">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(vol[which] * 100)}
        onChange={(e) => setVolume(which, Number(e.target.value) / 100)}
        aria-label={`${which} volume`}
      />
      <small>{Math.round(vol[which] * 100)}%</small>
    </label>
  );
  return (
    <div className="volumes">
      {slider("reel", "🎬 reel")}
      {slider("music", "🎵 music")}
    </div>
  );
}
