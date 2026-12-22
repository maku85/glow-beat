// Globals shared by the classic <script> files, in index.html load order.
// `declare var` also makes them window properties, which is how the scripts publish them.

// core.js
declare var Core: {
  barSec(bpm: number): number; TRACKS: number; BARS: number;
  overlapping(clips: any[], c: any, lenOf: (c: any) => number): any[];
  songBars(clips: any[], lenOf: (c: any) => number): number;
  barsFor(sec: number, bpm: number, keepAll?: boolean): number;
  bpmFromName(name: string): number | null;
  noteHz(midi: number): number;
  encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer;
};
declare var module: { exports: any } | undefined; // core.js runs in node too

// sounds.js
declare var SOUNDS: any[];
declare var INSTRUMENTS: string[];
declare function addSampled(name: string, notes: Record<string, AudioBuffer>): void;
declare function setHarmony(key: number, prog: number): void;
declare function fitNotes<T extends { step: number; midi: number }>(notes: T[], from: number, to: number): T[];
declare var PROGRESSIONS: number[][];
declare function chordName(degree: number, key: number): string;
declare function spell(pitchClass: number, key: number): string;
declare var CHORDS: number[][];
declare var CHORD_NAMES: string[];
declare var DEMO_MELODIES: any[];
declare var DEMO_SONG: any;
declare var DEMO_FX: { rev?: number; del?: number; sc?: boolean; robot?: number; cut?: number[][] }[];
declare var DEMO_TRACKS: { fx: { rev?: number; del?: number; sc?: boolean; robot?: number; cut?: number[][] }[]; names?: string[] };
declare function playNote(...args: any[]): void;
declare function renderMelody(m: any, sampleRate: number, bpm: number, withChords?: boolean): Promise<AudioBuffer>;
declare function renderSounds(sampleRate: number, bpm: number): Promise<Record<string, AudioBuffer>>;

// vocals.js, packs/*.js
declare var VOCALS: { name: string; data: string }[] | undefined;
declare var PACK: Record<string, any[]>;
declare var PACKS: { file: string; pack: string; bpm: number | null; credit?: string; ids: string[] }[] | undefined;
declare var SAMPLED: Record<string, Record<string, string>> | undefined;
declare var SAMPLED_HITS: Record<string, string> | undefined;
declare function addHit(name: string, buffer: AudioBuffer): void;
declare function addSurgeLoops(): any[];
declare function addStudioLoops(): any[];
declare var RENAMED: Record<string, string>;
declare var DEMOS: { title: string; bpm: number; song: any[]; tracks: { fx: any[]; names?: string[]; vol?: number[] } }[];
declare var GENERATOR_STYLES: string[];
declare function generateSong(seed: number, style: string, barsOf: (id: string) => number | undefined): { title: string; bpm: number; song: any[]; tracks: any; melodies: any[]; sections: { kind: string; start: number; bars: number; recipe: string; transition: string }[] };

declare var SongStructure: { create(r: () => number, style: string): { kind: string; start: number; bars: number }[] };
