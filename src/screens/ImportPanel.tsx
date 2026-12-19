import { useRef, useState } from "react";
import { parseLikesFile, type LikedReel } from "../lib/parseLikes.ts";
import { useCheckStatus, usePlayablePool } from "../lib/checkReels.ts";
import { clearLikes, PHOTO_POSTS_ENABLED, setImportOpts, setLikes, type ImportOpts } from "../lib/storage.ts";

export const DAY_OPTIONS = [
  [7, "Last 7 days"],
  [14, "Last 2 weeks"],
  [30, "Last month"],
  [90, "Last 3 months"],
  [0, "Everything"],
] as const;

export function ImportPanel({
  likes,
  opts,
  onChange,
}: {
  likes: LikedReel[];
  opts: ImportOpts;
  onChange: (likes: LikedReel[], opts: ImportOpts) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pool = usePlayablePool(likes, opts);
  const check = useCheckStatus();

  async function handle(file?: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const parsed = await parseLikesFile(file);
      setLikes(parsed);
      onChange(parsed, opts);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const updateOpts = (o: Partial<ImportOpts>) => {
    const next = { ...opts, ...o };
    setImportOpts(next);
    onChange(likes, next);
  };

  // reduce, not Math.max(...): spreading tens of thousands of likes overflows the argument limit on Safari
  const newest = likes.length ? new Date(likes.reduce((m, l) => Math.max(m, l.ts), 0) * 1000) : null;

  return (
    <section className="card">
      <h2>1 · your liked reels</h2>
      <div
        className={`drop ${drag ? "drag" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          handle(e.dataTransfer.files[0]);
        }}
      >
        <input ref={input} type="file" accept=".json,.zip,application/json,application/zip" hidden onChange={(e) => handle(e.target.files?.[0])} />
        {busy ? (
          <b>Reading…</b>
        ) : likes.length ? (
          <>
            <b>{pool.length} reels ready</b>
            {check.running && (
              <small className="hint">
                {" "}· checking for deleted reels… {check.done}/{check.total}
              </small>
            )}
            {!check.running && check.removed > 0 && (
              <small className="hint"> · removed {check.removed} deleted or private</small>
            )}
            <small>
              {likes.length} posts in file{newest ? `, newest ${newest.toLocaleDateString()}` : ""}. Tap to import a newer export.
            </small>
          </>
        ) : (
          <>
            <b>Drop your Instagram export here</b>
            <small>the .zip, or liked_posts.json / saved_posts.json from inside it</small>
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {likes.length > 0 && (
        <div className="row wrap">
          <select value={opts.days} onChange={(e) => updateOpts({ days: Number(e.target.value) })}>
            {DAY_OPTIONS.map(([d, l]) => (
              <option key={d} value={d}>
                {l}
              </option>
            ))}
          </select>
          {PHOTO_POSTS_ENABLED && (
            <label className="check">
              <input type="checkbox" checked={opts.includePosts} onChange={(e) => updateOpts({ includePosts: e.target.checked })} />
              include photo posts
            </label>
          )}
          <button
            className="link"
            onClick={() => {
              clearLikes();
              onChange([], opts);
            }}
          >
            clear
          </button>
        </div>
      )}
      {likes.length > 0 && pool.length < 10 && (
        <p className="hint">Only {pool.length} in this window. Try a longer time range{PHOTO_POSTS_ENABLED && " or include photo posts"}.</p>
      )}
      <details className="howto">
        <summary>How do I get my export?</summary>
        <ol>
          <li>Instagram → your profile picture (bottom right) → ☰ (top right) → <b>Meta Accounts Center</b> → Your information and permissions → <b>Export your information</b> → <b>Create export</b> → choose your profile → <b>Export to device</b>.</li>
          <li>Customize information → untick everything except <b>Likes</b> (or <b>Saved</b> to play with your saved posts, or both).</li>
          <li>Date range: <b>Last month</b> (or whatever you want, as long as it's a date range with at least 10 reels you've liked or saved). Format: <b>JSON</b>. Media quality: Low.</li>
          <li>Start export, wait for the email, download the .zip and drop it here.</li>
        </ol>
        <p className="hint">Your file is read entirely on this device. The game server only gets reel links: the ones in your time range, to skip deleted or private reels, and the ones you end up picking.</p>
      </details>
    </section>
  );
}
