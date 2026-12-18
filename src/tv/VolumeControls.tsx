import { setVolume, useVolumes, type Volumes } from "../lib/tvAudio.ts";
import { setTheme, useTheme } from "../lib/theme.ts";

/** One labelled volume slider (0–100%), saved on this TV. */
export function VolumeSlider({ which, label }: { which: keyof Volumes; label: string }) {
  const vol = useVolumes();
  const pct = Math.round(vol[which] * 100);
  return (
    <label className="vol">
      <span>{label}</span>
      <input type="range" min={0} max={100} value={pct} onChange={(e) => setVolume(which, Number(e.target.value) / 100)} aria-label={`${which} volume`} />
      <small>{pct}%</small>
    </label>
  );
}

/** Voting-music volume, pinned to the TV's top-right corner. */
export function MusicVolume() {
  return (
    <div className="music-volume">
      <VolumeSlider which="music" label="music" />
    </div>
  );
}

/** light | dark switch for the TV (saved on this screen). */
export function ThemeSwitch() {
  const theme = useTheme();
  return (
    <div className="theme-switch" role="group" aria-label="theme">
      {(["light", "dark"] as const).map((t) => (
        <button key={t} className={t === theme ? "on" : ""} aria-pressed={t === theme} onClick={() => setTheme(t)}>
          {t}
        </button>
      ))}
    </div>
  );
}
