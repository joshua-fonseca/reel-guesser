import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { parseLikesJson, parseLikesFile, filterLikes, fixMojibake, ImportError } from "../src/lib/parseLikes.ts";

const load = (p: string) => JSON.parse(readFileSync(p, "utf8"));

describe("parseLikesJson", () => {
  it("parses the new label_values format with creators and captions", () => {
    const likes = parseLikesJson(load("test/fixtures/new-format.json"));
    expect(likes).toHaveLength(32); // 30 + 2 shared
    expect(likes.every((l) => l.creator?.startsWith("creator_"))).toBe(true);
    expect(likes.filter((l) => l.kind === "p").length).toBe(8);
    // links inside captions are not counted as likes
    expect(likes.some((l) => l.code === "NOTALIKE123")).toBe(false);
    // mojibake fixed
    expect(likes[0].caption).toContain("😂");
    // newest first
    expect(likes[0].ts).toBeGreaterThanOrEqual(likes[1].ts);
  });

  it("parses the old likes_media_likes format", () => {
    const likes = parseLikesJson(load("test/fixtures/old-format.json"));
    expect(likes).toHaveLength(20);
    expect(likes[0].creator).toBe("olduser_0");
    expect(likes[0].ts).toBe(1797533225);
  });

  it("parses saved_posts.json (saved posts play like likes)", () => {
    const likes = parseLikesJson({
      saved_saved_media: [
        { title: "creator_a", string_map_data: { "Saved on": { href: "https://www.instagram.com/reel/SAVEDREEL01/", timestamp: 1765000000 } } },
        { title: "creator_b", string_map_data: { "Saved on": { href: "https://www.instagram.com/p/SAVEDPOST02/", timestamp: 1765000100 } } },
      ],
    });
    expect(likes.every((l) => l.via === "saved")).toBe(true); // told apart by its top-level key
    expect(likes.map((l) => [l.code, l.kind, l.creator])).toEqual([
      ["SAVEDPOST02", "p", "creator_b"],
      ["SAVEDREEL01", "reel", "creator_a"],
    ]);
  });

  it("dedupes repeated shortcodes", () => {
    const d = [
      { timestamp: 10, label_values: [{ label: "URL", href: "https://www.instagram.com/reel/ABCDEFG/" }] },
      { timestamp: 20, label_values: [{ label: "URL", href: "https://instagram.com/reels/ABCDEFG/?igsh=x" }] },
    ];
    const likes = parseLikesJson(d);
    expect(likes).toHaveLength(1);
    expect(likes[0].ts).toBe(20);
  });

  const real = "test/fixtures/private/liked_posts.real.json";
  it.runIf(existsSync(real))("parses the real export (local only)", () => {
    const likes = parseLikesJson(load(real));
    expect(likes.length).toBeGreaterThan(100);
    expect(likes.every((l) => l.ts > 1.7e9 && l.creator)).toBe(true);
    expect(likes.filter((l) => l.kind === "reel").length).toBeGreaterThan(50);
  });
});

describe("filterLikes", () => {
  it("windows relative to the newest like and can drop photo posts", () => {
    const likes = parseLikesJson(load("test/fixtures/new-format.json")); // spans ~40 days
    const month = filterLikes(likes, { days: 30, includePosts: true });
    expect(month.length).toBeGreaterThan(20);
    expect(month.length).toBeLessThan(32);
    expect(filterLikes(likes, { days: 0, includePosts: true })).toHaveLength(32);
    expect(filterLikes(likes, { days: 0, includePosts: false }).every((l) => l.kind === "reel")).toBe(true);
  });
});

describe("parseLikesFile", () => {
  it("reads liked_posts.json out of a zip export", async () => {
    const buf = readFileSync("test/fixtures/export.zip.bin");
    const likes = await parseLikesFile(new Blob([buf]), "export.zip");
    expect(likes).toHaveLength(15);
  });
  it("reads saved_posts.json out of a zip export, merged with likes", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("your_instagram_activity/saved/saved_posts.json", JSON.stringify({ saved_saved_media: [{ title: "c", string_map_data: { "Saved on": { href: "https://www.instagram.com/reel/SAVEDREEL01/", timestamp: 1 } } }] }));
    zip.file("your_instagram_activity/likes/liked_posts.json", JSON.stringify({ likes_media_likes: [{ title: "d", string_list_data: [{ href: "https://www.instagram.com/reel/LIKEDREEL01/", timestamp: 2 }] }] }));
    const likes = await parseLikesFile(new Blob([await zip.generateAsync({ type: "arraybuffer" })]), "export.zip");
    expect(likes.map((l) => [l.code, l.via]).sort()).toEqual([["LIKEDREEL01", "liked"], ["SAVEDREEL01", "saved"]]);
  });

  it("rejects liked_comments.json with a helpful error", async () => {
    await expect(parseLikesFile(new Blob(["[]"]), "liked_comments.json")).rejects.toBeInstanceOf(ImportError);
  });
  it("rejects non-JSON", async () => {
    await expect(parseLikesFile(new Blob(["<html>"]), "liked_posts.html")).rejects.toThrow(/JSON/);
  });
});

it("fixMojibake leaves normal text alone", () => {
  expect(fixMojibake("héllo")).toBe("héllo");
  expect(fixMojibake("plain")).toBe("plain");
  expect(fixMojibake("\u00e2\u009c\u00a8")).toBe("✨");
});
