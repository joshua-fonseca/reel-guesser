import { useMemo, useState, useSyncExternalStore } from "react";
import { Thumb } from "../components/Thumb.tsx";
import { DAY_OPTIONS, filterLikes, fitDays, parseLikesFile, type LikedReel } from "../lib/parseLikes.ts";
import { getDead, getImportOpts, getLikes, subscribeDead } from "../lib/storage.ts";

/**
 * /debug: every reel thumbnail in an export, for a chosen time range. Starts with what's already
 * imported on this device. A file opened here is only looked at, never saved, so the game's own
 * import and time range stay as they are.
 */
export function Debug() {
  const [likes, setLikes] = useState<LikedReel[]>(getLikes);
  const [days, setDays] = useState(() => getImportOpts().days);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dead = useSyncExternalStore(subscribeDead, getDead);
  const reels = useMemo(() => filterLikes(likes, { days, includePosts: false }), [likes, days]);
  // The same two rules the game uses to leave a reel out (see usePlayablePool).
  const isGone = (r: LikedReel) => dead.has(r.code) || r.code.length > 20;
  const gone = reels.filter(isGone).length;

  async function open(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const parsed = await parseLikesFile(file);
      setLikes(parsed);
      setDays(fitDays(parsed));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      input.value = "";
    }
  }

  return (
    <main className="page debug-page">
      <h1>debug</h1>
      <label className="drop">
        <input type="file" accept=".json,.zip,application/json,application/zip" hidden disabled={busy} onChange={(e) => open(e.target)} />
        <b>{busy ? "Reading…" : "Choose an Instagram export"}</b>
        <small>only for looking: it doesn't change your reels in the game</small>
      </label>
      {error && <p className="error">{error}</p>}
      {likes.length > 0 && (
        <>
          <div className="row wrap">
            <select aria-label="time range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {DAY_OPTIONS.map(([d, l]) => (
                <option key={d} value={d}>
                  {l}
                </option>
              ))}
            </select>
            <span className="hint">
              {reels.length} reels{gone > 0 && `, ${gone} known to be deleted or private`}
            </span>
          </div>
          <div className="thumb-grid">
            {reels.map((r) => (
              <a key={r.code} className={`debug-reel${isGone(r) ? " gone" : ""}`} href={`https://www.instagram.com/reel/${r.code}/`} target="_blank" rel="noreferrer">
                <Thumb code={r.code} kind={r.kind} creator={r.creator} />
                {isGone(r) && <small>not in game</small>}
              </a>
            ))}
          </div>
        </>
      )}
      <a className="link center-block" href="/">
        ← back
      </a>
    </main>
  );
}
