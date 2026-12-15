// node test.js
const assert = require('assert');
const { overlapping, songBars, barsFor, bpmFromName, encodeWav } = require('./core.js');

const len = c => c.len;
const clips = [{ id: 1, track: 0, bar: 0, len: 4 }, { id: 2, track: 0, bar: 4, len: 1 }, { id: 3, track: 1, bar: 0, len: 4 }];
assert.deepStrictEqual(overlapping(clips, { id: 9, track: 0, bar: 3, len: 2 }, len).map(c => c.id), [1, 2]);
assert.deepStrictEqual(overlapping(clips, { id: 9, track: 0, bar: 5, len: 1 }, len), []); // touching edges is fine
assert.deepStrictEqual(overlapping(clips, { ...clips[0] }, len), []); // a clip never overlaps itself
assert.strictEqual(songBars(clips, len), 5);
assert.strictEqual(songBars([], len), 0);
assert.deepStrictEqual([0.3, 2.9, 3.1, 7.9].map(s => barsFor(s, 120)), [1, 1, 2, 4]); // 2 s per bar, minimum 1
assert.deepStrictEqual([1.7, 3.42, 3.44].map(s => barsFor(s, 140, true)), [1, 2, 3]); // keepAll never cuts (bar = 1.714 s)
assert.deepStrictEqual(['FHC_BeatA_120-01', 'Lead 138bpm A', 'bass_140.wav', 'Kick 01', 'pad_909', 'beat-1999'].map(bpmFromName), [120, 138, 140, null, null, null]);

const v = new DataView(encodeWav([new Float32Array([0, 1, -1, 2])], 44100));
assert.strictEqual(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), 'RIFF');
assert.strictEqual(v.byteLength, 44 + 8);
assert.deepStrictEqual([0, 1, 2, 3].map(i => v.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767]); // 2 is clamped
console.log('ok');
