// Pure logic shared by the browser app and the node tests (test.js).
(function (root) {
  const barSec = bpm => 240 / bpm; // 4/4: 4 beats per bar
  const TRACKS = 8;
  const BARS = 64;

  // Clips on the same track that collide with clip c (c itself excluded).
  function overlapping(clips, c, lenOf) {
    return clips.filter(o => o.id !== c.id && o.track === c.track &&
      o.bar < c.bar + lenOf(c) && c.bar < o.bar + lenOf(o));
  }

  // Song length in bars = end of the last clip.
  function songBars(clips, lenOf) {
    return clips.reduce((m, c) => Math.max(m, c.bar + lenOf(c)), 0);
  }

  // Whole bars an audio file occupies at bpm; padded/cut, never time-stretched.
  // keepAll (tempo-free samples like vocals) rounds up so nothing is cut.
  const barsFor = (sec, bpm, keepAll) => Math.max(1, keepAll ? Math.ceil(sec / barSec(bpm) - 1e-6) : Math.round(sec / barSec(bpm)));

  // Tempo written in a file name ("Beat_138-01", "lead 140bpm"), or null.
  function bpmFromName(name) {
    const m = name.match(/(\d{2,3})\s*bpm/i) || name.match(/(?:^|[_\s-])(\d{3})(?=[_\s.-]|$)/);
    const n = m && +m[1];
    return n >= 60 && n <= 200 ? n : null;
  }

  const noteHz = midi => 440 * Math.pow(2, (midi - 69) / 12);

  // 16-bit PCM WAV from one Float32Array per channel.
  function encodeWav(channels, sampleRate) {
    const n = channels[0].length, ch = channels.length, bytes = n * ch * 2;
    const v = new DataView(new ArrayBuffer(44 + bytes));
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true);
    v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, bytes, true);
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, o += 2) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return v.buffer;
  }

  const api = { barSec, TRACKS, BARS, overlapping, songBars, barsFor, bpmFromName, noteHz, encodeWav };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
