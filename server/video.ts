// Optional: turn a reel shortcode into a direct .mp4 URL so the TV can autoplay it
// in a plain <video>. Instagram's embed widget can't be autoplayed or timed from code.
//
// Uses yt-dlp if it's installed on this machine (or YTDLP points at it). Without it,
// every lookup returns null and the TV falls back to the Instagram embed (click to play).
import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** YTDLP env var, else the install from "how to run.txt", else whatever is on PATH. */
const BIN =
  process.env.YTDLP ||
  [join(homedir(), ".local/bin/yt-dlp"), join(homedir(), ".venvs/yt-dlp/bin/yt-dlp")].find((p) => existsSync(p)) ||
  "yt-dlp";
const TTL_MS = 60 * 60_000; // CDN links expire; re-resolve after an hour
const FAIL_TTL_MS = 30_000; // a failed lookup (timeout, rate limit) is retried soon, not an hour later
const MAX_CONCURRENT = 2; // yt-dlp runs at once
const MAX_CACHE = 500;
const CODE_RE = /^[A-Za-z0-9_-]{5,64}$/;

let available: boolean | null = null; // unknown until checkVideoResolver() or the first try

/** Check once at startup so the terminal says whether reels will autoplay. Returns yt-dlp's version, or null. */
export function checkVideoResolver(): string | null {
  try {
    const v = execFileSync(BIN, ["--version"], { timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    available = true;
    return v;
  } catch {
    available = false;
    return null;
  }
}
const cache = new Map<string, { url: string | null; at: number }>();
const inflight = new Map<string, Promise<string | null>>();

export function videoResolverAvailable(): boolean | null {
  return available;
}

let running = 0;
const queue: (() => void)[] = [];

async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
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

const gone = new Map<string, Promise<boolean>>();

// At most 4 checks hit Instagram at once, however many phones import at the same time.
let checking = 0;
const checkQueue: (() => void)[] = [];
async function checkSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (checking >= 4) await new Promise<void>((r) => checkQueue.push(r));
  checking++;
  try {
    return await fn();
  } finally {
    checking--;
    checkQueue.shift()?.();
  }
}

/**
 * True if the post was deleted or is on a private account: Instagram's public thumbnail
 * link answers 404 for those. Any other answer, or a network error, counts as "still
 * there" so a flaky connection never throws away a good reel.
 */
export function isUnavailable(code: string): Promise<boolean> {
  if (process.env.SKIP_REEL_CHECK) return Promise.resolve(false); // test servers with made-up reel codes
  if (!CODE_RE.test(code)) return Promise.resolve(true);
  let p = gone.get(code);
  if (!p) {
    p = checkSlot(() => fetch(`https://www.instagram.com/p/${code}/media/?size=t`, { redirect: "manual", signal: AbortSignal.timeout(8000) })
      .then((r) => r.status === 404)
      .catch(() => false));
    gone.set(code, p);
    if (gone.size > MAX_CACHE) gone.delete(gone.keys().next().value!);
  }
  return p;
}

export async function resolveVideo(code: string): Promise<string | null> {
  if (!CODE_RE.test(code) || available === false) return null;
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < (hit.url ? TTL_MS : FAIL_TTL_MS)) return hit.url;
  let p = inflight.get(code);
  if (!p) {
    p = limited(() => run(code)).finally(() => inflight.delete(code));
    inflight.set(code, p);
  }
  const url = await p;
  cache.delete(code); // re-insert so Map order = age, oldest first
  cache.set(code, { url, at: Date.now() });
  while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return url;
}

/** Warm the cache for upcoming rounds so the TV doesn't wait. */
export function prefetch(codes: string[]): void {
  for (const c of codes) if (!inflight.has(c)) resolveVideo(c).catch(() => {});
}
