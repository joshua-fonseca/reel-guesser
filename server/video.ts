// Optional: turn a reel shortcode into a direct .mp4 URL so the TV can autoplay it
// in a plain <video>. Instagram's embed widget can't be autoplayed or timed from code.
//
// Uses yt-dlp if it's installed on this machine (or YTDLP points at it). Without it,
// every lookup returns null and the TV falls back to the Instagram embed (click to play).
import { execFile } from "node:child_process";

const BIN = process.env.YTDLP || "yt-dlp";
const TTL_MS = 60 * 60_000; // CDN links expire; re-resolve after an hour
const CODE_RE = /^[A-Za-z0-9_-]{5,64}$/;

let available: boolean | null = null; // unknown until first try
const cache = new Map<string, { url: string | null; at: number }>();
const inflight = new Map<string, Promise<string | null>>();

export function videoResolverAvailable(): boolean | null {
  return available;
}

function run(code: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      BIN,
      ["-g", "-f", "best[ext=mp4][vcodec!=none][acodec!=none]/best[ext=mp4]/best", "--no-warnings", "--no-playlist", `https://www.instagram.com/reel/${code}/`],
      { timeout: 25_000 },
      (err, stdout) => {
        if (err && (err as NodeJS.ErrnoException).code === "ENOENT") {
          available = false;
          return resolve(null);
        }
        available = true;
        const url = stdout?.split("\n").find((l) => l.startsWith("http")) ?? null;
        resolve(err ? null : url);
      },
    );
  });
}

export async function resolveVideo(code: string): Promise<string | null> {
  if (!CODE_RE.test(code) || available === false) return null;
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.url;
  let p = inflight.get(code);
  if (!p) {
    p = run(code).finally(() => inflight.delete(code));
    inflight.set(code, p);
  }
  const url = await p;
  cache.set(code, { url, at: Date.now() });
  return url;
}

/** Warm the cache for upcoming rounds so the TV doesn't wait. */
export function prefetch(codes: string[]): void {
  for (const c of codes) if (!cache.has(c) && !inflight.has(c)) resolveVideo(c).catch(() => {});
}
