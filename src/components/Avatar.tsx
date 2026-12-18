import { emoteUrl, isEmoteId } from "../../shared/emotes.ts";

/** A player's avatar: a BTTV emote image, or plain text (older emoji avatars, medals). */
export function Avatar({ a, className = "" }: { a?: string; className?: string }) {
  return (
    <span className={`av ${className}`.trim()}>
      {isEmoteId(a) ? <img src={emoteUrl(a)} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} /> : a}
    </span>
  );
}
