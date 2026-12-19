// The TV's music, as little pattern descriptions that tvAudio.ts plays live. All original.
// Picked in music_interview/ (index.html for round 1, round2.html for the results tune).
//
// Pattern strings have one character per 16th note (16 per bar). Bass: x root, o octave up,
// f fifth, s fourth, w minor third, t flat seventh, - octave down, . rest.
// Drums: k kick, s snare, r soft snare, c clap, h closed hat, o open hat, t woodblock, z shaker.

export type TrackName = "home" | "lobby" | "vote" | "results";
export type DrumKey = "k" | "s" | "r" | "c" | "h" | "o" | "t" | "z";

export interface Track {
  bpm: number;
  swing?: number; // 0–0.3: how late the off-beat 16ths land
  chords: number[][]; // MIDI notes, one chord per bar
  roots: number[]; // bass root per bar
  arp?: (number | null)[]; // which chord tone each step plays (indices past the chord go up an octave)
  arpEvery?: number;
  arpOct?: number;
  arpLen?: number;
  arpWave?: OscillatorType;
  arpGain?: number;
  arpCut?: number;
  stab?: string; // "x" plays the whole chord
  stabOct?: number;
  stabLen?: number;
  stabWave?: OscillatorType;
  stabGain?: number;
  stabCut?: number;
  pad?: number; // gain of a held sine chord each bar
  bass: string;
  bassLen?: number;
  bassWave?: OscillatorType;
  bassGain?: number;
  bassCut?: number;
  lead?: (number | null)[]; // a melody, one MIDI note (or rest) per 16th, looping
  leadLen?: number;
  leadWave?: OscillatorType;
  leadGain?: number;
  leadCut?: number;
  drums?: Partial<Record<DrumKey, string>>;
  riser?: boolean; // a rising tick through the last half of the loop
}

export const TRACKS: Record<TrackName, Track> = {
  // TV home screen: "funky clav" (round 1, #9)
  home: {
    bpm: 106,
    swing: 0.12,
    chords: [[52, 55, 59, 62], [52, 55, 59, 62], [57, 60, 64, 67], [54, 57, 61, 64]],
    roots: [40, 40, 45, 42],
    stab: "x..x..x...x.x...", stabWave: "square", stabGain: 0.045, stabCut: 2500, stabLen: 0.7, stabOct: 12,
    bass: "x..x.ox...xw.x.o", bassWave: "sawtooth", bassCut: 700, bassGain: 0.16, bassLen: 0.9,
    drums: { k: "x.....x...x.....", c: "....x.......x...", h: "x.xxx.xxx.xxx.xx" },
  },
  // Lobby and reel picking: "lo-fi lounge" (round 1, #7)
  lobby: {
    bpm: 88,
    swing: 0.25,
    chords: [[58, 62, 65, 69], [55, 58, 62, 65], [51, 55, 58, 62], [53, 57, 60, 63]],
    roots: [46, 43, 39, 41],
    pad: 0.04,
    arp: [0, 2, 3, 1, 2, null, 3, null], arpEvery: 2, arpWave: "sine", arpGain: 0.15, arpLen: 1.6,
    bass: "x.....x...f.....", bassWave: "sine", bassGain: 0.3, bassLen: 3,
    drums: { k: "x.........x.....", s: "....x.......x...", h: "x.x.x.x.x.x.x.x." },
  },
  // While phones vote: the original quiz-show countdown (Am – F – C – G)
  vote: {
    bpm: 132,
    chords: [[57, 60, 64, 69], [53, 57, 60, 65], [55, 60, 64, 67], [55, 59, 62, 67]],
    roots: [45, 41, 48, 43],
    arp: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 3, 2, 1, 2], arpGain: 0.22,
    bass: "x.o.x.o.x.o.x.o.", bassLen: 1.6, bassGain: 0.1,
    drums: { h: ".x.x.x.x.x.x.x.x" },
  },
  // Game over: "credits roll" (round 2, #2)
  results: {
    bpm: 92,
    chords: [[53, 57, 60, 64], [50, 53, 57, 60], [55, 58, 62, 65], [48, 52, 55, 58]],
    roots: [41, 38, 43, 36],
    pad: 0.05,
    arp: [0, 1, 2, 3, 4, 3, 2, 1], arpEvery: 2, arpWave: "sine", arpGain: 0.14, arpLen: 1.8,
    bass: "x.......f.......", bassWave: "sine", bassGain: 0.28, bassLen: 6,
    drums: { k: "x.......x.......", z: "..x...x...x...x." },
  },
};
