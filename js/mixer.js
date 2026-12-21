// Classic script loaded before app.js. Shared bindings are initialized before use.
// --- mixer: built the same way live and for the WAV export, so what you hear is what you export ---
// per track: source -> vol -> duck (sidechain) -> out, and duck -> reverb / delay sends -> shared buses -> out
function impulse(ac, sec = 2.5) { // synthetic hall: stereo noise with an exponential tail
  const len = Math.round(sec * ac.sampleRate), b = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4; }
  return b;
}
function makeMixer(ac, out) {
  const reverb = ac.createConvolver(), revOut = ac.createGain();
  reverb.buffer = impulse(ac); revOut.gain.value = 0.6;
  reverb.connect(revOut).connect(out);
  const delay = ac.createDelay(2), feedback = ac.createGain(), tone = ac.createBiquadFilter();
  feedback.gain.value = 0.35; tone.type = 'lowpass'; tone.frequency.value = 3500; // each echo a bit darker
  delay.connect(tone).connect(feedback).connect(delay); tone.connect(out);
  // Robot: ring modulation, the track multiplied by a sine on the key's root (55 Hz = A): metallic, synthetic.
  const carrier = ac.createOscillator();
  carrier.frequency.value = rootHz(); carrier.start();
  const m = { ac, out, reverb, delay, carrier, tracks: [] };
  setDelayTime(m);
  buildTracks(m);
  return m;
}
function buildTracks(m) {
  m.tracks.forEach(t => { t.vol.disconnect(); t.duck.disconnect(); });
  m.carrier.disconnect();
  m.tracks = state.fx.map(() => {
    const [vol, dry, ring, wet, duck, rev, del] = Array.from({ length: 7 }, () => m.ac.createGain());
    const filt = m.ac.createBiquadFilter();
    filt.type = 'lowpass'; filt.Q.value = 4; filt.frequency.value = cutHz(m.ac, 1); // a little resonance: the trance sweep
    ring.gain.value = 0; m.carrier.connect(ring.gain); // output = input x carrier
    vol.connect(filt); filt.connect(dry).connect(duck); filt.connect(ring).connect(wet).connect(duck);
    duck.connect(m.out); duck.connect(rev).connect(m.reverb); duck.connect(del).connect(m.delay);
    return { vol, filt, dry, wet, duck, rev, del };
  });
  state.fx.forEach((_, i) => applyTrack(m, i));
}
const setDelayTime = m => { m.delay.delayTime.value = 0.75 * 60 / state.bpm; }; // dotted 8th, the classic trance echo
const soloed = new Set(); // not saved: a listening aid, not part of the song
function applyTrack(m, i) {
  const t = m.tracks[i], f = state.fx[i];
  t.vol.gain.value = state.mute[i] || (soloed.size && !soloed.has(i)) ? 0 : state.vol[i];
  t.rev.gain.value = f.rev; t.del.gain.value = f.del * 0.6;
  t.dry.gain.value = 1 - f.robot; t.wet.gain.value = f.robot * 1.5; // ring modulation halves the level
}
// Filter curve: value at a bar (straight lines between points, flat before the first and after the last),
// and the cutoff for a value: 150 Hz closed to fully open (half the sample rate), even steps to the ear.
function cutAt(pts, bar) {
  if (!pts.length) return 1;
  const k = pts.findIndex(p => p[0] > bar);
  if (k === 0) return pts[0][1];
  if (k === -1) return pts.at(-1)[1];
  const [[b0, v0], [b1, v1]] = [pts[k - 1], pts[k]];
  return v0 + (v1 - v0) * (bar - b0) / (b1 - b0);
}
const cutHz = (ac, v) => 150 * (ac.sampleRate / 2 / 150) ** v;
function scheduleFilter(m, from, to, when, bs) {
  m.tracks.forEach((t, i) => {
    const pts = state.fx[i].cut, f = t.filt.frequency;
    f.cancelScheduledValues(when);
    f.setValueAtTime(cutHz(m.ac, cutAt(pts, from)), when);
    for (const [bar, v] of pts) if (bar > from && bar <= to) f.exponentialRampToValueAtTime(cutHz(m.ac, v), when + (bar - from) * bs);
  });
}
// Sidechain: tracks with sc dip on every beat (where the 4/4 kick hits) and swell back.
function scheduleDuck(m, from, to, when, bs) {
  const beat = bs / 4;
  m.tracks.forEach((t, i) => {
    if (!state.fx[i].sc) return;
    for (let k = Math.ceil(from * 4); k < to * 4; k++) {
      const at = when + (k / 4 - from) * bs;
      t.duck.gain.setValueAtTime(0.25, at);
      t.duck.gain.linearRampToValueAtTime(1, at + beat * 0.75);
    }
  });
}
