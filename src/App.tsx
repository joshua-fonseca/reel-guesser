import { useEffect, useMemo, useState } from "react";
import { clearKicked, registerPoolCount, socket, useGame } from "./lib/game.ts";
import { activeDays, type LikedReel } from "./lib/parseLikes.ts";
import { getImportOpts, getLikes, isDebugPath, isTvPath, type ImportOpts } from "./lib/storage.ts";
import { checkReels, usePlayablePool } from "./lib/checkReels.ts";
import { Debug } from "./screens/Debug.tsx";
import { Home } from "./screens/Home.tsx";
import { Reroll } from "./screens/Reroll.tsx";
import { PhoneLobby, PhoneResults, PhoneRound } from "./screens/Phone.tsx";
import { TvHome } from "./tv/TvHome.tsx";
import { TvLobby } from "./tv/TvLobby.tsx";
import { TvReroll, TvResults, TvRound } from "./tv/TvGame.tsx";
import { MusicVolume, ThemeSwitch } from "./tv/VolumeControls.tsx";
import { libraryChunks } from "../shared/library.ts";
import { playMusic } from "./lib/tvAudio.ts";
import type { TrackName } from "./lib/tvTracks.ts";

export function App() {
  const { view, offset, connected, synced, kicked } = useGame();
  const [likes, setLikesState] = useState<LikedReel[]>(getLikes);
  const [opts, setOpts] = useState<ImportOpts>(getImportOpts);
  const pool = usePlayablePool(likes, opts);
  // Check newly imported reels for deleted / private ones in the background.
  useEffect(() => {
    if (!isTvPath()) checkReels(pool.map((r) => r.code));
  }, [pool]);
  const tv = !isDebugPath() && (isTvPath() || view?.role === "screen");

  // The TV's music follows the screen; nothing plays while a reel is on.
  const track: TrackName | null = !tv
    ? null
    : !view
      ? "home"
      : view.phase === "lobby" || view.phase === "reroll"
        ? "lobby"
        : view.phase === "guess"
          ? "vote"
          : view.phase === "results"
            ? "results"
            : null;
  useEffect(() => playMusic(track), [track]);

  useEffect(() => {
    document.documentElement.classList.toggle("tv-mode", tv);
  }, [tv]);

  registerPoolCount(() => pool.length); // current before the socket's auto-rejoin can read it
  // Re-send whenever the import changes or we (re)join a lobby, so a refresh never leaves the server at 0.
  // The days those reels span (for the "doomscroller" / "most employed" cards at the end):
  // the chosen window, or less if the export doesn't go back that far.
  const poolDays = useMemo(() => activeDays(likes, opts.days), [likes, opts.days]);
  const saved = pool.filter((r) => r.via === "saved").length;
  const poolVia = saved === 0 ? "liked" : saved === pool.length ? "saved" : "both";
  useEffect(() => {
    if (view?.role === "player") socket.emit("poolCount", pool.length, poolDays, poolVia);
  }, [pool.length, poolDays, poolVia, view?.code, view?.role]);

  // Send every reel we liked or saved (not just the time range), so a reel someone else was dealt
  // counts as ours too. Again after a reconnect, in case the connection dropped partway, but never
  // during rounds: the server doesn't need it then, and it could hold up a vote on a slow phone.
  const wantsLibrary = synced && view?.role === "player" && ["lobby", "reroll", "results"].includes(view.phase);
  useEffect(() => {
    if (wantsLibrary) for (const part of libraryChunks(likes)) socket.emit("library", part);
  }, [likes, wantsLibrary, view?.code]);

  const onImport = (l: LikedReel[], o: ImportOpts) => {
    setLikesState(l);
    setOpts(o);
  };

  let screen;
  if (isDebugPath()) screen = <Debug />;
  else if (tv) {
    if (!view) screen = <TvHome />;
    else if (view.phase === "lobby") screen = <TvLobby v={view} />;
    else if (view.phase === "reroll") screen = <TvReroll v={view} offset={offset} />;
    else if (view.phase === "results") screen = <TvResults v={view} />;
    else screen = <TvRound v={view} offset={offset} />;
    // The light/dark switch and music slider are always in the TV's top-right corner.
    // During a round they sit in the round header instead.
    const inRound = view && (view.phase === "watch" || view.phase === "guess" || view.phase === "reveal");
    if (!inRound)
      screen = (
        <>
          <div className="tv-corner">
            <ThemeSwitch />
            <MusicVolume />
          </div>
          {screen}
        </>
      );
  } else {
    if (!view) screen = <Home likes={likes} opts={opts} poolCount={pool.length} onImport={onImport} />;
    else if (view.phase === "lobby") screen = <PhoneLobby v={view} />;
    else if (view.phase === "reroll") screen = <Reroll key={view.deadline} v={view} offset={offset} pool={pool} />;
    else if (view.phase === "results") screen = <PhoneResults v={view} />;
    else screen = <PhoneRound key={view.round?.index} v={view} offset={offset} />;
  }

  return (
    <>
      {!connected && <div className="banner">connecting to game server…</div>}
      {kicked && (
        <div className="banner" onClick={clearKicked}>
          you were removed from the lobby. tap to dismiss.
        </div>
      )}
      {screen}
    </>
  );
}
