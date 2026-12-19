// Parse Instagram's "Likes" or "Saved" data export (liked_posts.json, saved_posts.json, or
// the whole .zip) into a list of reels. Saved posts play exactly like likes. Instagram has shipped several shapes of this file over the
// years, so we walk the JSON generically instead of trusting one schema:
//
//  new (2025+):  [{ timestamp, label_values: [{label:"URL", href}, {title:"Owner", dict:[...Username...]}, ...] }]
//  old:          { likes_media_likes: [{ title: "username", string_list_data: [{ href, timestamp }] }] }
//  saved:        { saved_saved_media: [{ title: "username", string_map_data: { "Saved on": { href, timestamp } } }] }
import JSZip from "jszip";
import type { ReelKind, Via } from "../../shared/types.ts";

export interface LikedReel {
  code: string;
  kind: ReelKind;
  ts: number; // unix seconds when you liked it
  creator?: string;
  caption?: string; // stays on this device, used to help you decide what to reroll
  via?: Via; // from your likes or your saved posts (missing = liked, e.g. imported before saved posts worked)
}

const URL_RE = /instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(reels?|p|tv)\/([A-Za-z0-9_-]{5,64})/;

/** Instagram exports double-encode UTF-8 ("ðŸ˜‚" instead of 😂). Undo that when it applies. */
export function fixMojibake(s: string): string {
  if (!/[\u0080-\u00ff]/.test(s)) return s;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return s;
  try {
    const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return s;
  }
}

interface Ctx {
  ts?: number;
  creator?: string;
  caption?: string;
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Pull "Owner → Username" and "Caption" out of a new-style label_values array. */
function readLabelValues(lv: unknown[]): { creator?: string; caption?: string } {
  const out: { creator?: string; caption?: string } = {};
  for (const item of lv) {
    const o = asObj(item);
    if (!o) continue;
    if (o.label === "Caption" && typeof o.value === "string" && o.value && !out.caption) out.caption = o.value;
    if (o.title === "Owner" && Array.isArray(o.dict)) {
      for (const d of o.dict) {
        const inner = asObj(d)?.dict;
        if (Array.isArray(inner))
          for (const f of inner) {
            const fo = asObj(f);
            if (fo?.label === "Username" && typeof fo.value === "string") out.creator = fo.value;
          }
      }
    }
  }
  return out;
}

export function parseLikesJson(data: unknown, via?: Via): LikedReel[] {
  // A saved-posts file says so in its top-level key, even when it wasn't named saved_posts.json.
  via ??= asObj(data) && "saved_saved_media" in (data as object) ? "saved" : "liked";
  const found = new Map<string, LikedReel>();

  const add = (url: string, ctx: Ctx) => {
    const m = URL_RE.exec(url);
    if (!m) return;
    const kind: ReelKind = m[1] === "p" ? "p" : "reel";
    const code = m[2];
    const prev = found.get(code);
    const ts = ctx.ts ?? 0;
    if (!prev || ts > prev.ts) {
      found.set(code, {
        code,
        kind: prev?.kind === "reel" ? "reel" : kind,
        ts,
        creator: ctx.creator ? fixMojibake(ctx.creator) : prev?.creator,
        caption: ctx.caption ? fixMojibake(ctx.caption) : prev?.caption,
        via,
      });
    }
  };

  const walk = (node: unknown, ctx: Ctx, depth: number) => {
    if (depth > 12) return;
    if (typeof node === "string") return add(node, ctx);
    if (Array.isArray(node)) return node.forEach((n) => walk(n, ctx, depth + 1));
    const o = asObj(node);
    if (!o) return;
    const next: Ctx = { ...ctx };
    if (typeof o.timestamp === "number") next.ts = o.timestamp > 1e12 ? Math.floor(o.timestamp / 1000) : o.timestamp;
    // old likes / saved posts: the post's author is the entry title, the link sits in
    // string_list_data (likes) or string_map_data (saved)
    if (typeof o.title === "string" && o.title && (Array.isArray(o.string_list_data) || asObj(o.string_map_data))) next.creator = o.title;
    if (Array.isArray(o.label_values)) Object.assign(next, readLabelValues(o.label_values));
    for (const [k, v] of Object.entries(o)) {
      if (k === "timestamp") continue;
      // Captions and hashtags can contain links to other posts; don't treat those as likes.
      if (o.label === "Caption" && k === "value") continue;
      walk(v, next, depth + 1);
    }
  };

  walk(data, {}, 0);
  return [...found.values()].sort((a, b) => b.ts - a.ts);
}

export class ImportError extends Error {}

/** Accept liked_posts.json, saved_posts.json, or the full export .zip (likes and saved are merged). */
export async function parseLikesFile(file: File | Blob, name = (file as File).name ?? ""): Promise<LikedReel[]> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4b; // "PK"
  if (isZip || /\.zip$/i.test(name)) {
    const zip = await JSZip.loadAsync(buf);
    const entries = Object.values(zip.files).filter((f) => !f.dir && /(liked_posts|saved_posts)[^/]*\.json$/i.test(f.name));
    if (!entries.length)
      throw new ImportError("Couldn't find liked_posts.json or saved_posts.json in that zip. Make sure the export included \"Likes\" or \"Saved\" in JSON format.");
    const all = await Promise.all(entries.map(async (e) => parseLikesJson(JSON.parse(await e.async("string")), /saved_posts/i.test(e.name) ? "saved" : "liked")));
    return mergeLikes(all.flat());
  }
  if (/liked_comments/i.test(name)) throw new ImportError("That's liked_comments.json. You want liked_posts.json (same folder).");
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new ImportError("That file isn't valid JSON. Did you pick the HTML export instead of JSON?");
  }
  const likes = parseLikesJson(data, /saved_posts/i.test(name) ? "saved" : undefined);
  if (!likes.length) throw new ImportError("No Instagram posts or reels found in that file.");
  return likes;
}

export function mergeLikes(list: LikedReel[]): LikedReel[] {
  const m = new Map<string, LikedReel>();
  for (const r of list) {
    const p = m.get(r.code);
    // Liked and saved: count it as liked.
    if (!p || r.ts > p.ts) m.set(r.code, { ...r, kind: p?.kind === "reel" ? "reel" : r.kind, via: p?.via === "liked" ? "liked" : r.via });
    else if (r.via === "liked") p.via = "liked";
  }
  return [...m.values()].sort((a, b) => b.ts - a.ts);
}

/**
 * Keep likes from the `days` before the newest like in the file. Using the newest
 * like rather than today means an export from last week still works.
 */
export function filterLikes(likes: LikedReel[], opts: { days: number; includePosts: boolean }): LikedReel[] {
  const newest = likes.reduce((m, r) => Math.max(m, r.ts), 0);
  const cutoff = opts.days > 0 && newest ? newest - opts.days * 86400 : -Infinity;
  return likes.filter((r) => r.ts >= cutoff && (opts.includePosts || r.kind === "reel"));
}
