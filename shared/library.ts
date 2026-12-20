import { MAX_LIBRARY, type Library, type Via } from "./types.ts";

/** Codes per message: keeps each one far below the server's 256 KB message limit. */
const CHUNK = 5000;

/** Splits everything someone liked or saved into messages for the server's "library" event. */
export function libraryChunks(likes: { code: string; via?: Via }[]): Library[] {
  const out: Library[] = [];
  const sent = likes.slice(0, MAX_LIBRARY);
  for (let i = 0; i === 0 || i < sent.length; i += CHUNK) {
    const part = sent.slice(i, i + CHUNK);
    out.push({
      first: i === 0,
      liked: part.filter((r) => r.via !== "saved").map((r) => r.code),
      saved: part.filter((r) => r.via === "saved").map((r) => r.code),
    });
  }
  return out;
}
