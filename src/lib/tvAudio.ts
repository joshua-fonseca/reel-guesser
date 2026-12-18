import { useSyncExternalStore } from "react";

// TV sound: two volumes the host can change (saved on this TV), and the voting music.
//
// The voting music is an original loop generated live with the Web Audio API: an upbeat
// minor-key arpeggio over a bouncing bass and a hi-hat tick, in the spirit of a quiz-show
// countdown. No audio files.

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

/* ---------- voting music ---------- */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let step = 0;
let nextTime = 0;

const BPM = 132;
const STEP = 60 / BPM / 4; // 16th notes
// Squared so the slider feels even to the ear; scaled down because synth tones are loud.
const musicGain = () => volumes.music ** 2 * 0.6;

// A-minor progression, 4 bars of 16 steps: Am – F – C – G.
const BASS = [45, 41, 48, 43]; // MIDI roots
const CHORDS = [
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [55, 60, 64, 67],
  [55, 59, 62, 67],
];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 3, 2, 1, 2]; // which chord tone on each 16th
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = musicGain();
  master.connect(ctx.destination);
  // Browsers start audio suspended until someone clicks the page; resume on the next click.
  const resume = () => ctx?.state === "suspended" && ctx.resume();
  window.addEventListener("pointerdown", resume);
  window.addEventListener("keydown", resume);
  return ctx;
}

function note(freq: number, at: number, dur: number, type: OscillatorType, peak: number) {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master!);
  o.start(at);
  o.stop(at + dur + 0.02);
}

let noise: AudioBuffer | null = null;
function tick(at: number, peak: number) {
  if (!noise) {
    noise = ctx!.createBuffer(1, ctx!.sampleRate * 0.05, ctx!.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx!.createBufferSource();
  const hp = ctx!.createBiquadFilter();
  const g = ctx!.createGain();
  s.buffer = noise;
  hp.type = "highpass";
  hp.frequency.value = 7000;
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
  s.connect(hp).connect(g).connect(master!);
  s.start(at);
}

function schedule() {
  if (!ctx) return;
  while (nextTime < ctx.currentTime + 0.12) {
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;
    const chord = CHORDS[bar];
    note(hz(chord[ARP[s]] + 12), nextTime, STEP * 0.9, "triangle", 0.22);
    if (s % 4 === 0) note(hz(BASS[bar]), nextTime, STEP * 1.8, "square", 0.12);
    if (s % 4 === 2) note(hz(BASS[bar] + 12), nextTime, STEP * 1.2, "square", 0.08);
    if (s % 2 === 1) tick(nextTime, s % 4 === 3 ? 0.12 : 0.06);
    nextTime += STEP;
    step++;
  }
}

export function startMusic() {
  if (timer || !ensureCtx()) return;
  if (ctx!.state === "suspended") ctx!.resume().catch(() => {});
  master!.gain.cancelScheduledValues(ctx!.currentTime);
  master!.gain.setValueAtTime(musicGain(), ctx!.currentTime);
  step = 0;
  nextTime = ctx!.currentTime + 0.05;
  schedule();
  timer = setInterval(schedule, 25);
}

export function stopMusic() {
  if (!timer || !ctx || !master) return;
  clearInterval(timer);
  timer = null;
  // Quick fade so it doesn't click; notes already scheduled die out under it.
  master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
}
