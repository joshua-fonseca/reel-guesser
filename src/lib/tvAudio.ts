import { useSyncExternalStore } from "react";
import { TRACKS, type DrumKey, type TrackName } from "./tvTracks.ts";

// TV sound: two volumes the host can change (saved on this TV), and the TV's music.
//
// Every track is an original loop generated live with the Web Audio API from the little
// pattern descriptions in tvTracks.ts (no audio files): funky clav on the home screen,
// lo-fi lounge in the lobby, a quiz-show countdown while phones vote, and a results tune.

export type Volumes = { reel: number; music: number };
const KEY = "rg.volumes";
const DEFAULTS: Volumes = { reel: 0.5, music: 0.75 };

function load(): Volumes {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const ok = (x: unknown, d: number) => (typeof x === "number" && x >= 0 && x <= 1 ? x : d);
    return { reel: ok(v.reel, DEFAULTS.reel), music: ok(v.music, DEFAULTS.music) };
  } catch {
    return DEFAULTS;
  }
}

let volumes = load();
const listeners = new Set<() => void>();

export function setVolume(which: keyof Volumes, value: number) {
  volumes = { ...volumes, [which]: Math.min(1, Math.max(0, value)) };
  localStorage.setItem(KEY, JSON.stringify(volumes));
  if (which === "music" && master && ctx) master.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.05);
  listeners.forEach((l) => l());
}

export function useVolumes(): Volumes {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => volumes,
  );
}

/* ---------- music ---------- */

let ctx: AudioContext | null = null;
let master: GainNode | null = null; // the music volume
let bus: GainNode | null = null; // the playing track; each track gets its own so the last one can fade out under the next
let timer: ReturnType<typeof setInterval> | null = null;
let playing: TrackName | null = null;
let step = 0;
let nextTime = 0;
let noise: AudioBuffer | null = null;

// Squared so the slider feels even to the ear; scaled down because synth tones are loud.
const musicGain = () => volumes.music ** 2 * 0.6;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = musicGain();
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // Browsers start audio suspended until someone clicks the page; resume on the next click.
  const resume = () => ctx?.state === "suspended" && ctx.resume();
  window.addEventListener("pointerdown", resume);
  window.addEventListener("keydown", resume);
  return ctx;
}

function note(midi: number, at: number, dur: number, type: OscillatorType, peak: number, cutoff?: number) {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.value = hz(midi);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  let out: AudioNode = o;
  if (cutoff) {
    const f = ctx!.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    f.Q.value = 2;
    o.connect(f);
    out = f;
  }
  out.connect(g).connect(bus!);
  o.start(at);
  o.stop(at + dur + 0.03);
}

function hiss(at: number, dur: number, peak: number, type: BiquadFilterType, freq: number, q = 1) {
  const s = ctx!.createBufferSource();
  const f = ctx!.createBiquadFilter();
  const g = ctx!.createGain();
  s.buffer = noise;
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(bus!);
  s.start(at, Math.random() * 0.4);
  s.stop(at + dur + 0.02);
}

function kick(at: number) {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.frequency.setValueAtTime(150, at);
  o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  g.gain.setValueAtTime(0.9, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
  o.connect(g).connect(bus!);
  o.start(at);
  o.stop(at + 0.32);
}

const DRUM: Record<DrumKey, (at: number) => void> = {
  k: kick,
  s: (at) => (hiss(at, 0.16, 0.35, "bandpass", 1800, 0.8), note(50, at, 0.08, "triangle", 0.2)), // snare
  r: (at) => hiss(at, 0.08, 0.14, "bandpass", 2000, 0.8), // soft snare (rolls)
  c: (at) => (hiss(at, 0.12, 0.4, "bandpass", 1200, 1.2), hiss(at + 0.012, 0.1, 0.3, "bandpass", 1300, 1.2)), // clap
  h: (at) => hiss(at, 0.04, 0.12, "highpass", 7500), // closed hat
  o: (at) => hiss(at, 0.22, 0.1, "highpass", 6500), // open hat
  t: (at) => note(96, at, 0.05, "sine", 0.25), // woodblock tick
  z: (at) => hiss(at, 0.07, 0.07, "bandpass", 5000, 0.7), // shaker
};

const BASS_STEP: Record<string, number> = { x: 0, o: 12, f: 7, "-": -12, t: 10, w: 3, s: 5 };

function schedule() {
  if (!ctx || !playing) return;
  const T = TRACKS[playing];
  const S = 60 / T.bpm / 4; // a 16th note
  while (nextTime < ctx.currentTime + 0.12) {
    const bar = Math.floor(step / 16) % T.chords.length;
    const s = step % 16;
    const at = nextTime + (s % 2 ? (T.swing ?? 0) * S : 0);
    const chord = T.chords[bar];
    const root = T.roots[bar];
    const every = T.arpEvery ?? 1;
    if (T.arp && s % every === 0) {
      const i = T.arp[(s / every) % T.arp.length];
      if (i !== null) note(chord[i % chord.length] + 12 * Math.floor(i / chord.length) + (T.arpOct ?? 12), at, S * (T.arpLen ?? 0.9), T.arpWave ?? "triangle", T.arpGain ?? 0.18, T.arpCut);
    }
    if (T.stab?.[s] === "x") for (const m of chord) note(m + (T.stabOct ?? 0), at, S * (T.stabLen ?? 1.5), T.stabWave ?? "sawtooth", T.stabGain ?? 0.07, T.stabCut ?? 2200);
    if (T.pad && s === 0) for (const m of chord) note(m, at, S * 16 * 0.98, "sine", T.pad);
    const b = T.bass[s];
    if (b && b !== ".") note(root + BASS_STEP[b], at, S * (T.bassLen ?? 1.4), T.bassWave ?? "square", T.bassGain ?? 0.11, T.bassCut);
    const lead = T.lead?.[step % T.lead.length];
    if (lead != null) note(lead, at, S * (T.leadLen ?? 1.8), T.leadWave ?? "square", T.leadGain ?? 0.1, T.leadCut);
    for (const [k, pat] of Object.entries(T.drums ?? {}) as [DrumKey, string][]) if (pat[s] && pat[s] !== ".") DRUM[k](at);
    if (T.riser && bar === T.chords.length - 1 && s >= 8) note(84 + (s - 8), at, S * 0.6, "sine", 0.08); // rising tick for tension
    nextTime += S;
    step++;
  }
}

/** Play a track (or nothing, with null). The last one fades out; the same one keeps going. */
export function playMusic(name: TrackName | null) {
  if (name === playing) return;
  if (playing && ctx && bus && timer) {
    clearInterval(timer);
    timer = null;
    const old = bus;
    old.gain.setTargetAtTime(0, ctx.currentTime, 0.08); // quick fade so it doesn't click
    setTimeout(() => old.disconnect(), 1000);
  }
  playing = name;
  if (!name || !ensureCtx()) return;
  if (ctx!.state === "suspended") ctx!.resume().catch(() => {});
  bus = ctx!.createGain();
  bus.connect(master!);
  step = 0;
  nextTime = ctx!.currentTime + 0.05;
  schedule();
  timer = setInterval(schedule, 25);
}
