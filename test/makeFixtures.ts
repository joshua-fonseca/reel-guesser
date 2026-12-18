// Generates synthetic liked_posts.json exports (fake shortcodes) for tests and local play-testing.
// Usage: npx tsx test/makeFixtures.ts
import { writeFileSync, mkdirSync } from "node:fs";
import JSZip from "jszip";

const DAY = 86400;
const NOW = 1797533225;

function code(seed: string, i: number) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "Dx";
  let h = 0;
  for (const c of seed + i) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  for (let k = 0; k < 9; k++) { s += a[h % a.length]; h = Math.floor(h / a.length) + k * 7919 + i; }
  return s;
}

export function newFormat(seed: string, n: number, shared: string[] = []) {
  const codes = [...shared, ...Array.from({ length: n }, (_, i) => code(seed, i))];
  return codes.map((c, i) => ({
    timestamp: NOW - i * Math.floor((40 * DAY) / codes.length),
    media: [],
    label_values: [
      { label: "URL", value: `https://www.instagram.com/${i % 4 === 3 ? "p" : "reel"}/${c}/`, href: `https://www.instagram.com/${i % 4 === 3 ? "p" : "reel"}/${c}/` },
      { label: "Caption", value: `caption ${seed} ${i} \u00f0\u009f\u0098\u0082 see https://www.instagram.com/p/NOTALIKE123/` },
      { label: "Title", value: "" },
      { title: "Owner", dict: [{ title: "", dict: [{ label: "Name", value: "Creator" }, { label: "Username", value: `creator_${i % 7}` }] }] },
    ],
  }));
}

export function oldFormat(seed: string, n: number) {
  return {
    likes_media_likes: Array.from({ length: n }, (_, i) => ({
      title: `olduser_${i}`,
      string_list_data: [{ href: `https://www.instagram.com/reel/${code(seed, i)}/`, value: "\ud83d\udc4d", timestamp: NOW - i * DAY }],
    })),
  };
}

if (process.argv[1]?.endsWith("makeFixtures.ts")) {
  mkdirSync("test/fixtures/players", { recursive: true });
  const shared = ["DxSHAREDaaa1", "DxSHAREDbbb2"];
  const names = ["alex", "sam", "jo", "riley"];
  for (const [i, nm] of names.entries()) {
    const json = newFormat(nm, 40 + i * 10, i < 2 ? shared : []);
    writeFileSync(`test/fixtures/players/${nm}.json`, JSON.stringify(json, null, 1));
  }
  writeFileSync("test/fixtures/new-format.json", JSON.stringify(newFormat("fix", 30, shared), null, 1));
  writeFileSync("test/fixtures/old-format.json", JSON.stringify(oldFormat("old", 20), null, 1));
  const zip = new JSZip();
  zip.file("your_instagram_activity/likes/liked_posts.json", JSON.stringify(newFormat("zip", 15)));
  zip.file("your_instagram_activity/likes/liked_comments.json", "[]");
  zip.generateAsync({ type: "nodebuffer" }).then((b) => writeFileSync("test/fixtures/export.zip.bin", b));
  console.log("fixtures written");
}
