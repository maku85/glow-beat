// Built-in loops, synthesised at startup so the app needs no sample files.
// Every loop is written in A minor over Am-F-C-G (one chord per bar): any combination fits together.
// Rendered at the project tempo, key and progression: renderSounds sets BAR/STEP and setHarmony the rest
// before the play functions run.
(function () {
  let BAR, STEP, KEY = 0; // KEY: semitones from A minor, applied to every synthesised note
  const hz = m => Core.noteHz(m + KEY);
  const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]]; // Am F C G: changed in place by setHarmony
  const ROOTS = [45, 41, 48, 43];
  const CHORD_NAMES = ['Am', 'F', 'C', 'G'];

  // Harmony: progressions as scale degrees of A minor (0 = Am, 5 = F...), one chord per bar.
  const OFFS = [0, 2, 3, 5, 7, 8, 10]; // A natural minor, semitones from A
  const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const FLAT_KEYS = [5, -2, 3, -4, 1, 6]; // D, G, C, F, Bb, Eb minor: written with flats
  window.spell = (p, key) => (FLAT_KEYS.includes(key) ? FLATS : SHARPS)[(p % 12 + 12) % 12];
  const QUALITY = ['m', 'dim', '', 'm', 'm', '', ''];
  const PROGRESSIONS = [[0, 5, 2, 6], [0, 6, 5, 6], [0, 3, 5, 6], [5, 6, 0, 0]];
  let PROG = 0; // index in PROGRESSIONS
  const pc = d => (9 + OFFS[(d % 7 + 7) % 7]) % 12;
  const above = (p, lo) => lo + ((p - lo) % 12 + 12) % 12; // the note of pitch class p in [lo, lo + 12)
  window.PROGRESSIONS = PROGRESSIONS;
  window.chordName = (d, key) => spell(pc(d) + key, key) + QUALITY[d];
  window.setHarmony = (key, prog) => {
    KEY = key; PROG = PROGRESSIONS[prog] ? prog : 0;
    PROGRESSIONS[PROG].forEach((d, b) => {
      CHORDS[b] = [0, 2, 4].map(i => above(pc(d + i), 53)).sort((x, y) => x - y); // voiced in F3..E4, like the originals
      ROOTS[b] = above(pc(d), 41);
      CHORD_NAMES[b] = chordName(d, key);
    });
  };
  // Move a note of A minor by d scale steps; a note out of the scale moves with the scale note below it.
  const degShift = (m, d) => { if (!OFFS.includes(((m - 9) % 12 + 12) % 12)) return degShift(m - 1, d) + 1; const o = Math.floor((m - 9) / 12), n = 7 * o + OFFS.indexOf(m - 9 - 12 * o) + d; return 9 + 12 * Math.floor(n / 7) + OFFS[(n % 7 + 7) % 7]; };

  const noiseCache = new WeakMap();
  function noiseBuf(ctx) {
    if (!noiseCache.has(ctx)) {
      const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noiseCache.set(ctx, b);
    }
    return noiseCache.get(ctx);
  }

  // Gain envelope: linear attack, then exponential decay (or hold + short fade).
  function env(ctx, t, peak, dur, attack = 0.003, hold = false) {
    const g = ctx.createGain(), p = g.gain, rel = Math.min(0.05, dur / 3);
    attack = Math.min(attack, dur / 3); // short notes: keep attack/release inside the note
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + attack);
    if (hold) { p.setValueAtTime(peak, t + dur - rel); p.linearRampToValueAtTime(0, t + dur); }
    else p.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  function noise(ctx, out, t, dur, type, freq, vol, hold) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf(ctx); s.loop = true;
    f.type = type; f.frequency.value = freq;
    s.connect(f).connect(env(ctx, t, vol, dur, 0.003, hold)).connect(out);
    s.start(t); s.stop(t + dur);
    return f;
  }

  /** @param {BaseAudioContext} ctx @param {AudioNode} out @param {number} t @param {number} dur @param {number} midi
   *  @param {{ type?: OscillatorType, vol?: number, cutoff?: number, attack?: number, hold?: boolean, detune?: number }} [opts] */
  function tone(ctx, out, t, dur, midi, { type = 'sawtooth', vol = 0.2, cutoff = 2000, attack, hold, detune = 0 } = {}) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = hz(midi); o.detune.value = detune;
    f.type = 'lowpass'; f.frequency.value = cutoff;
    o.connect(f).connect(env(ctx, t, vol, dur, attack, hold)).connect(out);
    o.start(t); o.stop(t + dur);
  }

  function sweep(ctx, out, t, dur, from, to, vol) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
    o.connect(env(ctx, t, vol, dur)).connect(out);
    o.start(t); o.stop(t + dur);
  }

  // --- drum voices ---
  const kick = (ctx, out, t) => sweep(ctx, out, t, 0.4, 150, 40, 0.9);
  const snare = (ctx, out, t) => { noise(ctx, out, t, 0.18, 'highpass', 1800, 0.5); sweep(ctx, out, t, 0.08, 220, 160, 0.3); };
  const hat = (ctx, out, t, acc) => noise(ctx, out, t, 0.05, 'highpass', 8000, acc ? 0.35 : 0.15);
  const openHat = (ctx, out, t) => noise(ctx, out, t, 0.25, 'highpass', 7000, 0.22);
  const clap = (ctx, out, t) => { for (const k of [0, 0.012, 0.024]) noise(ctx, out, t + k, 0.03, 'bandpass', 1500, 0.5); noise(ctx, out, t + 0.036, 0.18, 'bandpass', 1500, 0.5); };

  // Step pattern over 16ths, repeated per bar; 'X' = accent.
  const hits = (str, fn) => (ctx, out) => [...str].forEach((c, i) => c !== '.' && fn(ctx, out, i * STEP, c === 'X'));
  const layer = (...fns) => (ctx, out) => fns.forEach(f => f(ctx, out));
  // Run fn once per bar of the 4-chord progression.
  const perBar = fn => (ctx, out) => CHORDS.forEach((ch, b) => fn(ctx, out, b * BAR, ch, ROOTS[b]));

  // Supersaw: 5 detuned saws per note, the classic trance lead and chord sound.
  const saw5 = (ctx, out, t, dur, midi, o) => [-24, -12, 0, 12, 24].forEach(d => tone(ctx, out, t, dur, midi, { ...o, detune: d, vol: o.vol / 3 }));

  // --- synths added for the piano roll and the library ---
  // Oscillator with pitch glide from `from` (midi) and an optional lowpass envelope; returns the filter.
  function osc(ctx, out, t, dur, midi, { type = 'sawtooth', vol = 0.2, detune = 0, from = midi, glide = 0, cutoff = 20000, q = 0, attack = 0.003, hold = true } = {}) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(hz(from), t);
    if (glide) o.frequency.exponentialRampToValueAtTime(hz(midi), t + glide); else o.frequency.setValueAtTime(hz(midi), t);
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = q;
    o.connect(f).connect(env(ctx, t, vol, dur, attack, hold)).connect(out);
    o.start(t); o.stop(t + dur);
    return f;
  }
  // Acid 303: resonant lowpass snapping shut on every note; `prev` (a tied note before) makes it slide.
  const acid = (c, o, t, d, m, prev) => {
    const f = osc(c, o, t, d, m, { vol: 0.16, q: 14, cutoff: 2600, from: prev ?? m, glide: prev ? 0.06 : 0 });
    f.frequency.setValueAtTime(prev ? 1400 : 2600, t); f.frequency.exponentialRampToValueAtTime(280, t + Math.min(d, 0.25));
  };
  // Strings: slow ensemble of detuned saws, soft and dark.
  const strings = (c, o, t, d, m) => [-12, 0, 12].forEach(dt => osc(c, o, t, d, m, { vol: 0.045, detune: dt, cutoff: 2200, attack: 0.35 }));
  // FM bell: sine modulated at 3.5x (inharmonic = metallic), the brightness fading with the sound.
  const bell = (c, o, t, d, m) => {
    const len = Math.max(d, 1.2), car = c.createOscillator(), mod = c.createOscillator(), depth = c.createGain();
    car.frequency.value = hz(m); mod.frequency.value = hz(m) * 3.5;
    depth.gain.setValueAtTime(hz(m) * 4, t); depth.gain.exponentialRampToValueAtTime(hz(m) * 0.2, t + len);
    mod.connect(depth).connect(car.frequency);
    car.connect(env(c, t, 0.14, len)).connect(o);
    for (const x of [car, mod]) { x.start(t); x.stop(t + len); }
  };
  // Reese: two saws slightly out of tune beating against each other, plus a clean sub.
  const reese = (c, o, t, d, m) => {
    for (const dt of [-18, 18]) osc(c, o, t, d, m, { vol: 0.09, detune: dt, cutoff: 650 });
    osc(c, o, t, d, m - 12, { type: 'sine', vol: 0.17 });
  };
  // Hoover: wide detuned saws with an octave below, the pitch falling into the note (the 90s rave sound).
  const hoover = (c, o, t, d, m) => [-30, -10, 10, 30].forEach((dt, i) =>
    osc(c, o, t, d, i % 2 ? m : m - 12, { vol: 0.06, detune: dt, from: m + 3, glide: 0.12, cutoff: 4500 }));
  // Organ: drawbar-style sines at 1x, 2x, 3x, 4x plus a short click, the 90s house organ bass.
  const organ = (c, o, t, d, m) => {
    [[0, 0.1], [12, 0.065], [19, 0.04], [24, 0.03]].forEach(([iv, v]) => osc(c, o, t, d, m + iv, { type: 'sine', vol: v }));
    osc(c, o, t, 0.03, m + 31, { type: 'sine', vol: 0.04, hold: false });
  };

  // --- second batch of voices ---
  const quieter = (c, o, v) => { const g = c.createGain(); g.gain.value = v; g.connect(o); return g; };
  const kick909 = (c, o, t) => { sweep(c, o, t, 0.35, 220, 48, 0.72); noise(c, o, t, 0.012, 'highpass', 2500, 0.25); };
  const rumble = (c, o, t) => { kick(c, o, t); tone(c, o, t + 0.06, 3 * STEP, 33, { type: 'triangle', vol: 0.35, cutoff: 150 }); };
  const clap909 = (c, o, t) => { for (const k of [0, 0.01, 0.02, 0.03]) noise(c, o, t + k, 0.025, 'bandpass', 1200, 0.7); noise(c, o, t + 0.04, 0.35, 'bandpass', 1100, 0.5); };
  const rim = (c, o, t) => { tone(c, o, t, 0.05, 84, { type: 'square', vol: 0.12, cutoff: 5000 }); noise(c, o, t, 0.03, 'bandpass', 2500, 0.4); };
  const shaker = (c, o, t, acc) => noise(c, o, t, 0.06, 'highpass', 6000, acc ? 0.16 : 0.08);
  const ride = (c, o, t) => { noise(c, o, t, 0.6, 'highpass', 7000, 0.1); [103, 106.5].forEach(m => tone(c, o, t, 0.5, m, { type: 'square', vol: 0.02, cutoff: 12000 })); };
  const drum = hz => (c, o, t) => sweep(c, o, t, 0.25, hz * 1.4, hz, 0.3); // tom or conga: a short falling sine
  // Vowel: a saw through two resonant bandpass filters at the vowel's formants (the "ooh"/"aah" of a voice).
  function vowel(c, o, t, d, m, formants, { vol = 0.25, attack = 0.02, detune = 0 } = {}) {
    const src = c.createOscillator(), out = env(c, t, vol, d, attack, true);
    src.type = 'sawtooth'; src.frequency.value = hz(m); src.detune.value = detune;
    for (const f of formants) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 6; src.connect(bp).connect(out); }
    out.connect(o);
    src.start(t); src.stop(t + d);
  }
  const OOH = [350, 700], AAH = [800, 1200];
  const choir = (c, o, t, d, m) => [-10, 10].forEach(dt => vowel(c, o, t, d, m, AAH, { vol: 0.18, attack: 0.4, detune: dt }));
  // E-piano: FM at a 1:1 ratio (harmonic, unlike the bell) whose brightness dies away fast.
  const epiano = (c, o, t, d, m) => {
    const len = Math.max(d, 0.8), car = c.createOscillator(), mod = c.createOscillator(), depth = c.createGain();
    car.frequency.value = hz(m); mod.frequency.value = hz(m);
    depth.gain.setValueAtTime(hz(m) * 2, t); depth.gain.exponentialRampToValueAtTime(hz(m) * 0.1, t + 0.4);
    mod.connect(depth).connect(car.frequency);
    car.connect(env(c, t, 0.18, len)).connect(o);
    for (const x of [car, mod]) { x.start(t); x.stop(t + len); }
  };
  const pluckBass = (c, o, t, d, m) => {
    const f = osc(c, o, t, Math.max(d, 0.15), m, { vol: 0.22, cutoff: 3000, q: 4, hold: false });
    f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.15);
  };
  // LFO on an AudioParam: `rate` cycles per second, +-`depth` around its value.
  const lfo = (c, param, t, dur, rate, depth, type = 'sine') => {
    const l = c.createOscillator(), g = c.createGain();
    l.type = type; l.frequency.value = rate; g.gain.value = depth;
    l.connect(g).connect(param); l.start(t); l.stop(t + dur);
  };

  const lead1 = [[0, 76, 4], [4, 74, 2], [6, 72, 2], [8, 69, 8], [16, 72, 4], [20, 69, 2], [22, 72, 2], [24, 77, 8],
    [32, 76, 4], [36, 72, 4], [40, 79, 8], [48, 74, 4], [52, 71, 4], [56, 74, 6], [62, 71, 2]];

  // Notes ({ step, midi }, 16 steps a bar) written over progression `from`, moved onto `to` bar by bar: each by the
  // scale steps (at most 3, up or down) between the two chords, so chord tones stay chord tones.
  window.fitNotes = (notes, from, to) => notes.map(n => {
    const b = (n.step >> 4) % 4, d = PROGRESSIONS[to][b] - PROGRESSIONS[from][b];
    return { ...n, midi: degShift(n.midi, (d % 7 + 10) % 7 - 3) };
  });
  const lead = () => lead1.map(([i, n, l]) => [i, fitNotes([{ step: i, midi: n }], 0, PROG)[0].midi, l]); // written over Am-F-C-G

  const S = (cat, name, bars, play) => ({ id: `${cat}:${name}`, cat, name, bars, play });
  window.SOUNDS = [
    S('Drum', 'Kick 4/4', 1, hits('x...x...x...x...', kick)),
    S('Drum', 'Kick Break', 1, hits('x.....x...x..x..', kick)),
    S('Drum', 'Snare 2&4', 1, hits('....x.......x...', snare)),
    S('Drum', 'Clap 2&4', 1, hits('....x.......x...', clap)),
    S('Drum', 'Hat 8th', 1, hits('X.x.X.x.X.x.X.x.', hat)),
    S('Drum', 'Hat 16th', 1, hits('Xxx.XxxxXxx.Xxxx', hat)),
    S('Drum', 'Open Hat', 1, hits('..x...x...x...x.', openHat)),
    S('Drum', 'Melodic Beat', 1, layer(hits('x.....x.x.......', kick), hits('....x.......x...', clap), hits('..x...x...x...x.', hat))),
    S('Drum', 'Beat House', 1, layer(hits('x...x...x...x...', kick), hits('....x.......x...', clap), hits('..x...x...x...x.', openHat))),
    S('Drum', 'Beat Trance', 1, layer(hits('x...x...x...x...', kick), hits('....x.......x...', clap), hits('..x...x...x...x.', openHat), hits('.x.x.x.x.x.x.x.x', hat))),
    S('Drum', 'Snare Roll', 4, (ctx, out) => [4, 2, 1, 0.5].forEach((div, b) => { // quarters -> 32nds, getting louder
      for (let k = 0; k < 16 / div; k++) noise(ctx, out, b * BAR + k * div * STEP, 0.1, 'highpass', 1800, 0.1 + 0.1 * b);
    })),
    S('Drum', 'Beat Break', 1, (ctx, out) => layer(hits('x.........x.....', kick), hits('....x..x.x..x...', snare), hits('X.x.X.x.X.x.X.x.', hat))(ctx, quieter(ctx, out, 0.8))), // kick and snare overlap

    S('Bass', 'Bass Root', 4, perBar((ctx, out, t, ch, r) => { for (let i = 0; i < 8; i++) tone(ctx, out, t + i * 2 * STEP, STEP * 1.8, r, { vol: 0.25, cutoff: 600 }); })),
    S('Bass', 'Bass Offbeat', 4, perBar((ctx, out, t, ch, r) => { for (const i of [2, 6, 10, 14]) tone(ctx, out, t + i * STEP, STEP * 1.8, r, { vol: 0.28, cutoff: 900 }); })),
    S('Bass', 'Bass Groove', 4, perBar((ctx, out, t, ch, r) => { for (const [i, d] of [[0, 0], [3, 0], [6, 12], [10, 0], [12, 7]]) tone(ctx, out, t + i * STEP, STEP * 2, r + d, { vol: 0.25, cutoff: 800 }); })),
    S('Bass', 'Rolling Bass', 4, perBar((ctx, out, t, ch, r) => { for (let i = 0; i < 16; i++) if (i % 4) tone(ctx, out, t + i * STEP, STEP * 0.9, r, { vol: 0.25, cutoff: 700 }); })),
    S('Bass', 'Sub Bass', 4, perBar((ctx, out, t, ch, r) => tone(ctx, out, t, BAR, r, { type: 'sine', vol: 0.4, hold: true }))),

    S('Synth', 'Pad', 4, perBar((ctx, out, t, ch) => ch.forEach(n => [-8, 8].forEach(d => tone(ctx, out, t, BAR, n, { vol: 0.05, cutoff: 1500, attack: 0.3, hold: true, detune: d }))))),
    S('Synth', 'Stab', 4, perBar((ctx, out, t, ch) => { for (const i of [2, 5, 10, 13]) ch.forEach(n => tone(ctx, out, t + i * STEP, STEP * 1.5, n + 12, { vol: 0.12, cutoff: 2500 })); })),
    S('Synth', 'Arp', 4, perBar((ctx, out, t, ch) => { for (let i = 0; i < 16; i++) tone(ctx, out, t + i * STEP, STEP * 0.9, ch[[0, 1, 2, 1][i % 4]] + 12, { type: 'square', vol: 0.15, cutoff: 3000 }); })),
    S('Synth', 'Supersaw Chords', 4, perBar((ctx, out, t, ch) => ch.forEach(n => saw5(ctx, out, t, BAR, n + 12, { vol: 0.1, cutoff: 3500, attack: 0.01, hold: true })))),
    S('Synth', 'Gated Pad', 4, perBar((ctx, out, t, ch) => [...'x.xx.xx.x.xx.xx.'].forEach((c, i) => c === 'x' && ch.forEach(n => saw5(ctx, out, t + i * STEP, STEP * 0.8, n + 12, { vol: 0.09, cutoff: 2500, hold: true }))))),
    S('Synth', 'Pluck', 4, perBar((ctx, out, t, ch) => { for (let i = 0; i < 16; i++) tone(ctx, out, t + i * STEP, STEP * 2, ch[[0, 1, 2, 1, 2, 0, 1, 2][i % 8]] + 24, { vol: 0.12, cutoff: 3500 }); })),
    S('Synth', 'Keys', 4, perBar((ctx, out, t, ch) => { for (const i of [0, 8]) ch.forEach(n => tone(ctx, out, t + i * STEP, BAR / 2, n, { type: 'triangle', vol: 0.12 })); })),

    S('Lead', 'Melody', 4, (ctx, out) => lead().forEach(([i, n, l]) => tone(ctx, out, i * STEP, l * STEP * 0.95, n, { type: 'square', vol: 0.2, cutoff: 3000 }))),
    S('Lead', 'Supersaw', 4, (ctx, out) => lead().forEach(([i, n, l]) => saw5(ctx, out, i * STEP, l * STEP * 0.95, n, { vol: 0.2, cutoff: 5000 }))),
    S('Lead', 'Hook', 4, perBar((ctx, out, t, ch) => [0, 3, 6, 8, 11, 14].forEach((i, k) => tone(ctx, out, t + i * STEP, STEP * 2, ch[[2, 1, 0, 1, 2, 1][k]] + 12, { vol: 0.2, cutoff: 2500 })))),

    S('FX', 'Riser', 2, (ctx, out) => { const f = noise(ctx, out, 0, 2 * BAR, 'bandpass', 200, 0.3, true); f.frequency.exponentialRampToValueAtTime(8000, 2 * BAR); }),
    S('FX', 'Riser 8', 8, (ctx, out) => { const f = noise(ctx, out, 0, 8 * BAR, 'bandpass', 150, 0.3, true); f.frequency.exponentialRampToValueAtTime(10000, 8 * BAR); }),
    S('FX', 'Downlifter', 1, (ctx, out) => { const f = noise(ctx, out, 0, BAR, 'bandpass', 8000, 0.4); f.frequency.exponentialRampToValueAtTime(200, BAR); }),
    S('FX', 'Crash', 2, (ctx, out) => noise(ctx, out, 0, 2 * BAR, 'highpass', 5000, 0.4)),
    S('FX', 'Zap', 1, (ctx, out) => sweep(ctx, out, 0, 0.4, 2000, 80, 0.3)),
    S('FX', 'Impact', 1, (ctx, out) => { sweep(ctx, out, 0, 1.2, 100, 30, 0.9); noise(ctx, out, 0, 1, 'lowpass', 400, 0.5); }),

    // 16ths on the root: 'o' = octave up, '-' = rest, '~' = slide from the previous note.
    S('Bass', 'Acid Line', 4, perBar((ctx, out, t, ch, r) => {
      let prev = null;
      [...'x.oxx~ox.xo~x.ox'].forEach((c, i) => {
        if (c === '.') { prev = null; return; }
        const m = c === 'o' ? r + 12 : c === '~' ? r + 7 : r;
        acid(ctx, out, t + i * STEP, STEP * (c === '~' ? 1 : 0.8), m, c === '~' ? prev : null);
        prev = m;
      });
    })),
    S('Bass', 'Reese', 4, perBar((ctx, out, t, ch, r) => reese(ctx, out, t, BAR, r))),
    S('Bass', 'Organ Bass', 4, perBar((ctx, out, t, ch, r) => { for (const [i, d] of [[0, 0], [3, 12], [6, 0], [10, 12], [12, 0], [14, 7]]) organ(ctx, out, t + i * STEP, STEP * 1.6, r + d); })),
    S('Synth', 'Strings', 4, perBar((ctx, out, t, ch) => ch.forEach(n => strings(ctx, out, t, BAR, n)))),
    S('Synth', 'FM Bells', 4, perBar((ctx, out, t, ch) => [0, 3, 6, 10].forEach((i, k) => bell(ctx, out, t + i * STEP, STEP * 2, ch[[0, 2, 1, 2][k]] + 24)))),
    S('Lead', 'Hoover', 4, perBar((ctx, out, t, ch, r) => { for (const i of [0, 10]) hoover(ctx, out, t + i * STEP, STEP * (i ? 5 : 8), r + 24); })),

    S('Drum', 'Kick 909', 1, hits('x...x...x...x...', kick909)),
    S('Drum', 'Kick Rumble', 1, hits('x...x...x...x...', rumble)),
    S('Drum', 'Clap 909', 1, hits('....x.......x...', clap909)),
    S('Drum', 'Rimshot', 1, hits('...x..x...x..x..', rim)),
    S('Drum', 'Shaker 16th', 1, hits('xXxXxXxXxXxXxXxX', shaker)),
    S('Drum', 'Ride', 1, hits('x.x.x.x.x.x.x.x.', ride)),
    S('Drum', 'Tom Fill', 1, (ctx, out) => [220, 220, 180, 180, 150, 150, 120, 120].forEach((f, i) => drum(f)(ctx, out, (8 + i) * STEP))),
    S('Drum', 'Percussion', 1, (ctx, out) => [...'..h.l.h..h.l.h.l'].forEach((c, i) => c !== '.' && drum(c === 'h' ? 330 : 220)(ctx, out, i * STEP))),
    S('Bass', 'Donk', 4, perBar((ctx, out, t, ch, r) => { for (const i of [2, 6, 10, 14]) osc(ctx, out, t + i * STEP, STEP * 1.5, r + 12, { type: 'square', vol: 0.2, cutoff: 1400, q: 8, from: r + 17, glide: 0.04, hold: false }); })),
    S('Bass', 'Pluck Bass', 4, perBar((ctx, out, t, ch, r) => { for (const [i, d] of [[0, 0], [3, 12], [6, 0], [8, 0], [11, 12], [14, 7]]) pluckBass(ctx, out, t + i * STEP, STEP * 1.5, r + d); })),
    S('Bass', 'Wobble', 4, perBar((ctx, out, t, ch, r) => {
      lfo(ctx, osc(ctx, out, t, BAR, r, { vol: 0.14, cutoff: 700, q: 6 }).frequency, t, BAR, 8 / BAR, 550);
      osc(ctx, out, t, BAR, r - 12, { type: 'sine', vol: 0.12 });
    })),
    S('Bass', 'Italo Octave Bass', 4, perBar((ctx, out, t, ch, r) => { for (let i = 0; i < 16; i += 2) tone(ctx, out, t + i * STEP, STEP * 1.6, i % 4 ? r + 12 : r, { vol: 0.25, cutoff: 1200 }); })),
    S('Synth', 'House Organ Stab', 4, perBar((ctx, out, t, ch) => { const q = quieter(ctx, out, 0.45); for (const i of [0, 3, 6, 10, 12]) ch.forEach(n => organ(ctx, q, t + i * STEP, STEP * 1.5, n + 12)); })),
    S('Synth', 'Piano House', 4, perBar((ctx, out, t, ch) => { for (const i of [0, 3, 6, 10, 13]) ch.forEach(n => epiano(ctx, out, t + i * STEP, STEP * 2, n + 12)); })),
    S('Synth', 'Trance Gate', 4, perBar((ctx, out, t, ch) => [...'xxx.xxx.xx.xxx.x'].forEach((c, i) => c === 'x' && ch.forEach(n => saw5(ctx, out, t + i * STEP, STEP * 0.5, n + 12, { vol: 0.08, cutoff: 3000, hold: true }))))),
    S('Synth', 'Shimmer Pad', 4, perBar((ctx, out, t, ch) => ch.forEach(n => [12, 24].forEach(iv => [-6, 6].forEach(dt => tone(ctx, out, t, BAR, n + iv, { type: iv === 12 ? 'triangle' : 'sine', vol: 0.03, attack: 0.6, hold: true, detune: dt })))))),
    S('Synth', 'Choir Pad', 4, perBar((ctx, out, t, ch) => ch.forEach(n => choir(ctx, out, t, BAR, n)))),
    S('Synth', 'Vox Chop Ooh', 4, perBar((ctx, out, t, ch) => [0, 3, 6, 8, 11, 14].forEach((i, k) => vowel(ctx, out, t + i * STEP, STEP * 1.5, ch[[0, 2, 1, 2, 0, 1][k]] + 12, OOH)))),
    S('Synth', 'Vox Chop Aah', 4, perBar((ctx, out, t, ch) => [0, 2, 4, 7, 10, 12].forEach((i, k) => vowel(ctx, out, t + i * STEP, STEP * 1.2, ch[[2, 1, 0, 1, 2, 0][k]] + 12, AAH)))),
    S('Lead', 'Trance Pluck', 4, (ctx, out) => lead().forEach(([i, n, l]) => saw5(ctx, out, i * STEP, Math.min(l, 3) * STEP, n, { vol: 0.17, cutoff: 4000 }))),
    S('Lead', 'Chiptune', 4, perBar((ctx, out, t, ch) => { for (let i = 0; i < 32; i++) tone(ctx, out, t + i * STEP / 2, STEP / 2 * 0.9, ch[i % 3] + 24, { type: 'square', vol: 0.09, cutoff: 8000, hold: true }); })),
    S('FX', 'Noise Sweep Up', 1, (ctx, out) => { const f = noise(ctx, out, 0, BAR, 'highpass', 200, 0.12, true); f.frequency.exponentialRampToValueAtTime(12000, BAR); }),
    S('FX', 'Noise Sweep Down', 2, (ctx, out) => { const f = noise(ctx, out, 0, 2 * BAR, 'lowpass', 12000, 0.22, true); f.frequency.exponentialRampToValueAtTime(150, 2 * BAR); }),
    S('FX', 'Reverse Cymbal', 1, (ctx, out) => { // swells up to the next downbeat
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf(ctx); s.loop = true; f.type = 'highpass'; f.frequency.value = 5000;
      g.gain.setValueAtTime(0.001, 0); g.gain.exponentialRampToValueAtTime(0.45, BAR * 0.97); g.gain.linearRampToValueAtTime(0, BAR);
      s.connect(f).connect(g).connect(out); s.start(0); s.stop(BAR);
    }),
    S('FX', 'Laser', 1, (ctx, out) => { for (const i of [0, 3, 6]) osc(ctx, out, i * STEP, 0.2, 60, { from: 100, glide: 0.15, vol: 0.3, hold: false }); }),
    S('FX', 'Siren', 2, (ctx, out) => lfo(ctx, osc(ctx, out, 0, 2 * BAR, 76, { type: 'square', vol: 0.1, cutoff: 3000, attack: 0.05 }).frequency, 0, 2 * BAR, 2 / BAR, 900, 'triangle')),
    S('FX', 'Sub Drop', 2, (ctx, out) => osc(ctx, out, 0, 2 * BAR, 21, { type: 'sine', from: 45, glide: BAR * 1.5, vol: 0.5, hold: false })),
    S('FX', 'Tape Stop', 1, (ctx, out) => [69, 72, 76].forEach(m => { const f = osc(ctx, out, 0, BAR, m - 36, { from: m, glide: BAR * 0.9, vol: 0.08, cutoff: 4000 }); f.frequency.exponentialRampToValueAtTime(300, BAR); })),
  ];

  // Instruments for the piano roll: (ctx, out, time, duration, midi note).
  const INST = {
    'Supersaw': (c, o, t, d, m) => saw5(c, o, t, d, m, { vol: 0.2, cutoff: 5000, hold: true }),
    'Pluck': (c, o, t, d, m) => tone(c, o, t, Math.max(d, 0.25), m, { vol: 0.15, cutoff: 3500 }),
    'Square Lead': (c, o, t, d, m) => tone(c, o, t, d, m, { type: 'square', vol: 0.15, cutoff: 3000, hold: true }),
    'Stab': (c, o, t, d, m) => saw5(c, o, t, 0.25, m, { vol: 0.2, cutoff: 2500 }),
    'Pad': (c, o, t, d, m) => [-8, 8].forEach(dt => tone(c, o, t, d, m, { vol: 0.06, cutoff: 1500, attack: 0.3, hold: true, detune: dt })),
    'Stutter Keys': (c, o, t, d, m) => {
      tone(c, o, t, d * 0.65, m, { type: 'triangle', vol: 0.16, cutoff: 2200, attack: 0.004, hold: true });
      tone(c, o, t, d * 0.55, m + 12, { vol: 0.025, cutoff: 1600, attack: 0.004, hold: true });
    },
    'Keys': (c, o, t, d, m) => tone(c, o, t, Math.max(d, 0.5), m, { type: 'triangle', vol: 0.2 }),
    'Bass Saw': (c, o, t, d, m) => tone(c, o, t, d, m, { vol: 0.3, cutoff: 700, hold: true }),
    'Sub Bass': (c, o, t, d, m) => tone(c, o, t, d, m, { type: 'sine', vol: 0.45, hold: true }),
    'Acid 303': acid,
    'Reese Bass': reese,
    'Organ': organ,
    'Strings': strings,
    'FM Bells': bell,
    'Hoover': hoover,
    'E-Piano': epiano,
    'Choir': choir,
    'Pluck Bass': pluckBass,
  };
  window.INSTRUMENTS = Object.keys(INST);
  // A sampled instrument plays the recorded note nearest to midi, retuned: notes = { root midi: AudioBuffer }.
  window.addSampled = (name, notes) => {
    const roots = Object.keys(notes).map(Number);
    INST[name] = (c, o, t, d, m) => {
      m += KEY;
      const root = roots.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a);
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = notes[root]; s.playbackRate.value = 2 ** ((m - root) / 12);
      g.gain.setValueAtTime(1, t + d); g.gain.linearRampToValueAtTime(0, t + d + 0.15);
      s.connect(g).connect(o); s.start(t); s.stop(t + d + 0.15);
    };
    if (!INSTRUMENTS.includes(name)) INSTRUMENTS.push(name);
  };

  // Loops played by the Surge instruments and drums (sounds/instruments.js): added once those are decoded.
  const HITS = {}, needs = new Set();
  window.addHit = (name, buffer) => { HITS[name] = buffer; };
  const hit = (name, vol = 1) => (needs.add(name), (c, o, t, accent) => {
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = HITS[name]; g.gain.value = vol * (accent ? 1 : 0.7);
    s.connect(g).connect(o); s.start(t);
  });
  const surge = (name, vol = 1) => (needs.add(name), (c, o, t, d, m) => { const g = c.createGain(); g.gain.value = vol; g.connect(o); INST[name](c, g, t, d, m); });
  // volumes: matched to the built-in loops of the same category
  const rubber = surge('Rubber Bass', 1), acidofil = surge('Acidofil', 0.4), fmBass = surge('FM Bass 1', 0.2), trancy = surge('Trancy', 0.3),
    houseOrgan = surge('House Organ', 0.3), dxep = surge('DX EP', 0.42), classic = surge('Classic Lead 1', 0.7), scream = surge('Scream Lead', 0.65);
  const SURGE = [
    S('Drum', 'Tech Kick', 1, hits('x...x...x...x...', hit('Kick Tech 1'))),
    S('Drum', 'Tech Beat', 1, layer(hits('x...x...x...x...', hit('Kick Tech 2', 0.65)), hits('....X.......X...', hit('Snare Tight', 0.65)))),
    S('Drum', 'Punch Groove', 1, layer(hits('x...x...x...x...', hit('Kick 909ish', 0.5)), hits('....X.......X..x', hit('Snare Tight', 0.5)), hits('..x.......x..x..', hit('Drum One', 0.5)))),
    S('Drum', 'Synth Tom Fill', 1, hits('x..x..x.x.x.xXXX', hit('Synth Tom 2', 0.25))),
    S('Bass', 'Rubber Offbeat', 4, perBar((c, o, t, ch, r) => { for (const i of [2, 6, 10, 14]) rubber(c, o, t + i * STEP, STEP * 1.8, r); })),
    // 16ths: '1' root, 'o' octave up, '.' rest
    S('Bass', 'Acidofil Line', 4, perBar((c, o, t, ch, r) => [...'1.o11.o1.1o.11o.'].forEach((k, i) => k !== '.' && acidofil(c, o, t + i * STEP, STEP * 0.9, r + (k === 'o' ? 12 : 0))))),
    S('Bass', 'FM Roll', 4, perBar((c, o, t, ch, r) => { for (let i = 0; i < 16; i++) if (i % 4) fmBass(c, o, t + i * STEP, STEP * 0.9, r); })),
    S('Synth', 'Trance Arp', 4, perBar((c, o, t, ch) => { for (let i = 0; i < 16; i++) trancy(c, o, t + i * STEP, STEP * 1.5, ch[[0, 1, 2, 1][i % 4]] + 12); })),
    S('Synth', 'Deep Organ Stabs', 4, perBar((c, o, t, ch) => { for (const i of [2, 5, 8, 11, 13]) ch.forEach(n => houseOrgan(c, o, t + i * STEP, STEP * 1.5, n)); })),
    S('Synth', 'DX Chords', 4, perBar((c, o, t, ch) => { for (const [i, l] of [[0, 3], [3, 3], [6, 10]]) ch.forEach(n => dxep(c, o, t + i * STEP, l * STEP, n + 12)); })),
    S('Lead', 'Classic Riff', 4, (c, o) => lead().forEach(([i, n, l]) => classic(c, o, i * STEP, l * STEP * 0.95, n))),
    S('Lead', 'Scream Hook', 4, perBar((c, o, t, ch) => [0, 3, 6, 8, 11, 14].forEach((i, k) => scream(c, o, t + i * STEP, STEP * 2, ch[[2, 1, 0, 1, 2, 1][k]] + 12)))),
  ];
  // Returns the loops added: none if an instrument or drum is missing.
  window.addSurgeLoops = () => [...needs].every(n => HITS[n] || INST[n]) && !SOUNDS.includes(SURGE[0]) ? (SOUNDS.push(...SURGE), SURGE) : [];
  // Studio instruments are optional. Keep their dependencies separate from the original pack.
  const studioNames = ['Surge Soft EP', 'Surge Glass Bell', 'Surge Saw Pluck', 'Surge Warm Pad', 'Surge Air Lead', 'Surge Acid Voice', 'Surge Round Sub', 'Surge FM Body'];
  const studioHits = ['Studio Deep Kick', 'Studio Bright Snare', 'Studio Low Tom', 'Studio High Tom'];
  const studio = (name, gain = 1, gated = false) => (c, o, t, d, m) => {
    const g = c.createGain(); g.gain.value = gain; g.connect(o);
    if (gated) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.003); g.gain.setValueAtTime(gain, t + d - 0.003); g.gain.linearRampToValueAtTime(0, t + d); }
    INST[name](c, g, t, d, m);
  };
  const studioHit = (name, gain) => (c, o, t) => {
    const src = c.createBufferSource(), g = c.createGain(); src.buffer = HITS[name]; g.gain.value = gain; src.connect(g).connect(o); src.start(t);
  };
  const studioKick = studioHit('Studio Deep Kick', 0.55), studioSnare = studioHit('Studio Bright Snare', 0.45);
  const sub = studio('Surge Round Sub', 0.7), fmBody = studio('Surge FM Body', 0.65), acidVoice = studio('Surge Acid Voice', 0.35),
    softEP = studio('Surge Soft EP', 0.6, true), warm = studio('Surge Warm Pad', 0.35), glass = studio('Surge Glass Bell', 0.55),
    sawPluck = studio('Surge Saw Pluck', 0.7), airLead = studio('Surge Air Lead', 0.7);
  const STUDIO = [
    S('Drum', 'Studio House Beat', 1, layer(hits('x...x...x...x...', studioKick), hits('....x.......x...', studioSnare), hits('..x...x...x...x.', hat))),
    S('Drum', 'Studio Melodic Beat', 1, layer(hits('x.....x.x.......', studioKick), hits('....x.......x...', studioSnare), hits('..x...x...x...x.', hat))),
    S('Drum', 'Studio Tom Fill', 1, (c, o) => [0, 3, 6, 8, 10, 12, 14, 15].forEach((step, i) => studioHit(i < 4 ? 'Studio High Tom' : 'Studio Low Tom', 0.3)(c, o, step * STEP))),
    S('Bass', 'Studio Sub Pulse', 4, perBar((c, o, t, ch, r) => [2, 6, 10, 14].forEach(i => sub(c, o, t + i * STEP, STEP * 1.7, r)))),
    S('Bass', 'Studio FM Groove', 4, perBar((c, o, t, ch, r) => [0, 3, 6, 10, 14].forEach((i, k) => fmBody(c, o, t + i * STEP, STEP * 1.5, r + (k === 2 ? 12 : 0))))),
    S('Bass', 'Studio Acid Pulse', 4, perBar((c, o, t, ch, r) => [0, 2, 3, 6, 8, 10, 11, 14].forEach((i, k) => acidVoice(c, o, t + i * STEP, STEP * 0.8, r + (k % 3 === 2 ? 12 : 0))))),
    S('Synth', 'Studio Warm Chords', 4, perBar((c, o, t, ch) => ch.forEach(n => warm(c, o, t, BAR, n + 12)))),
    S('Synth', 'Studio Stutter Keys', 4, perBar((c, o, t, ch) => [0, 1, 2, 4, 6, 8, 9, 10, 12, 14].forEach(i => ch.forEach(n => softEP(c, o, t + i * STEP, STEP * 0.65, n + 12))))),
    S('Lead', 'Studio Glass Hook', 4, (c, o) => lead().forEach(([i, n, len]) => glass(c, o, i * STEP, len * STEP, n))),
    S('Lead', 'Studio Air Hook', 4, (c, o) => lead().forEach(([i, n, len]) => airLead(c, o, i * STEP, len * STEP, n))),
    S('Synth', 'Studio Trance Pluck', 4, perBar((c, o, t, ch) => [0, 2, 4, 6, 8, 10, 12, 14].forEach((i, k) => sawPluck(c, o, t + i * STEP, STEP * 1.2, ch[k % 3] + 12)))),
  ];
  window.addStudioLoops = () => studioNames.every(n => INST[n]) && studioHits.every(n => HITS[n]) && !SOUNDS.includes(STUDIO[0]) ? (SOUNDS.push(...STUDIO), STUDIO) : [];
  window.CHORDS = CHORDS;
  window.CHORD_NAMES = CHORD_NAMES;
  window.playNote = (ctx, out, inst, midi, dur) => (INST[inst] ?? INST.Supersaw)(ctx, out, ctx.currentTime, dur, midi);

  // Original example melodies (italo-dance style), seeded once into the user's melodies.
  // Order = id (Mel:1..): append only, saved projects and DEMO_SONG refer to these ids.
  const mk = (name, inst, notes) => ({ name, inst, bars: 4, notes: notes.map(([midi, step, len]) => ({ midi, step, len })) });
  window.DEMO_MELODIES = [
    // 8th-note arpeggio on chord tones, octave jumps
    mk('Demo · Italo Riff', 'Square Lead', [
      [69, 0, 1], [81, 2, 1], [76, 4, 1], [69, 6, 1], [72, 8, 1], [81, 10, 1], [76, 12, 1], [72, 14, 1],
      [65, 16, 1], [77, 18, 1], [72, 20, 1], [65, 22, 1], [69, 24, 1], [77, 26, 1], [72, 28, 1], [69, 30, 1],
      [64, 32, 1], [76, 34, 1], [72, 36, 1], [67, 38, 1], [72, 40, 1], [76, 42, 1], [79, 44, 1], [76, 46, 1],
      [67, 48, 1], [79, 50, 1], [74, 52, 1], [71, 54, 1], [74, 56, 1], [79, 58, 1], [71, 60, 1], [74, 62, 1]]),
    // syncopated 3-3-2 rhythm: bars 1-2 ask, bars 3-4 answer and lead back to A
    mk('Demo · Call and Response', 'Supersaw', [
      [76, 0, 2], [74, 3, 2], [72, 6, 2], [76, 8, 3], [69, 12, 4],
      [77, 16, 2], [76, 19, 2], [72, 22, 2], [69, 24, 6],
      [76, 32, 2], [79, 35, 2], [76, 38, 2], [72, 40, 3], [76, 44, 4],
      [74, 48, 2], [71, 51, 2], [74, 54, 2], [74, 56, 3], [71, 60, 4]]),
    // offbeat bass: root and octave between the kicks
    mk('Demo · Offbeat Bass', 'Bass Saw', [57, 53, 48, 55].flatMap((r, b) => [[r, b * 16 + 2, 2], [r + 12, b * 16 + 6, 2], [r, b * 16 + 10, 2], [r + 12, b * 16 + 14, 2]])),
    // slow theme for breakdowns: long chord tones, phrase closes on B leading back to A
    mk('Demo · Theme', 'Keys', [
      [69, 0, 4], [72, 4, 4], [76, 8, 8], [77, 16, 4], [76, 20, 4], [72, 24, 8],
      [76, 32, 4], [79, 36, 4], [76, 40, 4], [72, 44, 4], [74, 48, 4], [71, 52, 4], [74, 56, 4], [71, 60, 4]]),
    // trance anthem on the Surge lead: 3-3-2 rhythm, chord tones climbing to the top of each bar
    mk('Demo · Anthem', 'Classic Lead 1', [
      [76, 0, 3], [81, 3, 3], [79, 6, 2], [76, 8, 2], [72, 10, 2], [76, 12, 4],
      [77, 16, 3], [81, 19, 3], [79, 22, 2], [77, 24, 2], [72, 26, 2], [69, 28, 4],
      [76, 32, 3], [79, 35, 3], [81, 38, 2], [79, 40, 2], [76, 42, 2], [72, 44, 4],
      [74, 48, 3], [79, 51, 3], [81, 54, 2], [79, 56, 2], [74, 58, 2], [71, 60, 4]]),
    // breakdown bells: one chord tone every quarter, down to B leading back to A
    mk('Demo · Bell Theme', 'Bell 1', [
      [81, 0, 2], [76, 4, 2], [72, 8, 2], [76, 12, 2], [77, 16, 2], [72, 20, 2], [69, 24, 2], [72, 28, 2],
      [79, 32, 2], [76, 36, 2], [72, 40, 2], [76, 44, 2], [74, 48, 2], [71, 52, 2], [67, 56, 2], [71, 60, 4]]),
    // acid riff: root, fifth and octave in 16ths with gaps; F and G up an octave to stay in the bass range
    mk('Demo · Acid Riff', 'Acidofil', [45, 53, 48, 55].flatMap((r, b) =>
      [0, null, 12, 0, 7, null, 0, 12, null, 0, 7, 12, 0, null, 12, 7].flatMap((d, i) => d === null ? [] : [[r + d, b * 16 + i, 1]]))),
    // vocal lead call: long notes falling, each phrase answered a step lower
    mk('Demo · Vocal Call', 'Vocal Lead', [
      [76, 0, 6], [74, 6, 2], [72, 8, 8], [72, 16, 6], [69, 22, 2], [69, 24, 8],
      [72, 32, 6], [74, 38, 2], [76, 40, 8], [74, 48, 6], [71, 54, 2], [74, 56, 8]]),
  ];

  // Original demo song, 140 BPM, 64 bars: built-in sounds, Surge loops and demo melodies (Mel:n = DEMO_MELODIES[n-1]).
  // One entry per track: [sample id, start bars]. Without sounds/ the Surge parts are left out.
  const r = (a, b, step = 1) => Array.from({ length: (b - a) / step + 1 }, (_, i) => a + i * step);
  window.DEMO_SONG = [
    [['Drum:Tech Kick', [...r(0, 7), ...r(40, 47)]], ['Drum:Tech Beat', [...r(8, 31), ...r(48, 63)]]],
    [['Drum:Hat 8th', r(4, 11)], ['Drum:Snare Roll', [12, 44]], ['Drum:Hat 16th', [...r(16, 30), ...r(48, 62)]], ['Drum:Synth Tom Fill', [31, 63]]],
    [['Mel:3', [8, 12, 40, 44]], ['Bass:Rubber Offbeat', [...r(16, 28, 4), ...r(48, 60, 4)]], ['Bass:Sub Bass', [36]]],
    [['Synth:Pad', [0, 4, 32, 36]], ['Synth:Supersaw Chords', [...r(16, 28, 4), ...r(48, 60, 4)]], ['Synth:DX Chords', [40, 44]]],
    [['Mel:5', [...r(16, 28, 4), ...r(48, 60, 4)]], ['Mel:6', [32, 36]]],
    [['Synth:Trance Arp', [12, 20, 24, 28, ...r(48, 60, 4)]], ['Synth:Pluck', [40, 44]]],
    [['FX:Riser 8', [8, 40]], ['FX:Crash', [16, 48]], ['FX:Impact', [24, 56]], ['FX:Downlifter', [32]], ['FX:Aliens@any', [36]]],
    [['Vocal:Listen', [0, 32]], ['Vocal:Everybody', [15]], ['Vocal:Put your hands up', [23]], ['Vocal:Drop the beat', [39]],
      ["Vocal:Let's go", [47]], ['Vocal:Yeah', [48]], ['Vocal:Party people', [56]]],
  ];

  // Effects for the demo song's (and lessons') tracks: kick, hats, bass, chords, lead, riff, FX, vocals.
  // cut: filter curves, [bar, 0 = muffled .. 1 = open]: bass and chords open up in the build-ups
  window.DEMO_FX = [{ rev: 0, del: 0, sc: false }, { rev: 0.1, del: 0, sc: false }, { rev: 0, del: 0, sc: true, cut: [[8, 0.25], [16, 1]] },
    { rev: 0.35, del: 0, sc: true, cut: [[0, 0.35], [8, 0.35], [16, 1], [32, 0.45], [40, 0.45], [48, 1]] },
    { rev: 0.3, del: 0.35, sc: false }, { rev: 0.2, del: 0.25, sc: true }, { rev: 0.35, del: 0, sc: false }, { rev: 0.3, del: 0.2, sc: false }];
  window.DEMO_TRACKS = { fx: DEMO_FX, names: ['Kick', 'Hats', 'Bass', 'Chords', 'Lead', 'Riff', 'FX', 'Vocals'] };

  // Second demo: acid house at 128 BPM, 64 bars, mostly Surge: acid riff, organ stabs, scream lead.
  const ACID_NIGHT = [
    [['Drum:Tech Kick', [...r(0, 15), ...r(40, 47)]], ['Drum:Punch Groove', [...r(16, 31), ...r(48, 63)]]],
    [['Drum:Hat 8th', r(8, 15)], ['Drum:Open Hat', r(16, 31)], ['Drum:Snare Roll', [44]], ['Drum:Hat 16th', r(48, 63)]],
    [['Bass:FM Roll', r(16, 28, 4)], ['Bass:Sub Bass', [40]], ['Bass:Rubber Offbeat', r(48, 60, 4)]],
    [['Bass:Acidofil Line', r(8, 28, 4)], ['Mel:7', r(48, 60, 4)]],
    [['Synth:Deep Organ Stabs', [24, 28, ...r(48, 60, 4)]], ['Synth:Strings', r(32, 44, 4)]],
    [['Synth:FM Bells', [32, 36]], ['Mel:8', [40, 44]], ['Lead:Scream Hook', r(48, 60, 4)]],
    [['FX:Riser 8', [8, 40]], ['FX:Crash', [16, 48]], ['FX:Downlifter', [32]], ['FX:Fireworks@any', [33]], ['FX:Impact', [56]], ['FX:Zap', [63]]],
    [['Vocal:Listen', [0]], ['Vocal:Everybody', [15]], ["Vocal:Let's go", [31]], ['Vocal:Drop the beat', [46]], ['Vocal:Yeah', [48]], ['Vocal:Party people', [56]]],
  ];
  window.DEMOS = [
    { title: 'Demo · Uplift (trance)', bpm: 140, song: DEMO_SONG, tracks: DEMO_TRACKS },
    { title: 'Demo · Acid Night (acid house)', bpm: 128, song: ACID_NIGHT, tracks: {
      names: ['Kick', 'Hats', 'Bass', 'Acid', 'Chords', 'Lead', 'FX', 'Vocals'], vol: [0.8, 0.8, 0.8, 0.6, 0.8, 0.8, 0.8, 0.8],
      fx: [{ rev: 0, del: 0, sc: false }, { rev: 0.1, del: 0, sc: false }, { rev: 0, del: 0, sc: true }, { rev: 0.1, del: 0.3, sc: true, cut: [[8, 0.3], [16, 0.8], [30, 1], [48, 0.55], [60, 1]] },
        { rev: 0.35, del: 0, sc: true }, { rev: 0.3, del: 0.3, sc: false }, { rev: 0.35, del: 0, sc: false }, { rev: 0.3, del: 0.2, sc: false, robot: 0.7 }] } },
  ];
  // Names from the Italian version, still in saved projects: old -> new.
  window.RENAMED = { 'Lead:Melodia': 'Lead:Melody', 'Synth:House Organ Stabs': 'Synth:Deep Organ Stabs', Organo: 'Organ', 'Campane FM': 'FM Bells',
    'Demo · Riff Italo': 'Demo · Italo Riff', 'Demo · Domanda e risposta': 'Demo · Call and Response', 'Demo · Basso in levare': 'Demo · Offbeat Bass', 'Demo · Tema': 'Demo · Theme' };

  // Render a melody { inst, bars, notes: [{ step, len, midi }] } (steps are 16ths) at bpm,
  // optionally over the chord progression.
  window.renderMelody = (m, sampleRate, bpm, withChords) => {
    BAR = Core.barSec(bpm); STEP = BAR / 16;
    const ctx = new OfflineAudioContext(2, Math.round(m.bars * BAR * sampleRate), sampleRate);
    // a note starting exactly where another ends is tied: the Acid 303 slides into it
    const play = INST[m.inst] ?? INST.Supersaw; // a sampled instrument whose file did not load
    for (const n of m.notes) play(ctx, ctx.destination, n.step * STEP, n.len * STEP, n.midi, m.notes.find(p => p.step + p.len === n.step)?.midi);
    if (withChords) for (let b = 0; b < m.bars; b++) CHORDS[b % 4].forEach(n => INST.Pad(ctx, ctx.destination, b * BAR, BAR, n - 12));
    return ctx.startRendering();
  };

  // Render every loop at bpm to an AudioBuffer: { id: AudioBuffer }.
  window.renderSounds = async (sampleRate, bpm) => {
    BAR = Core.barSec(bpm); STEP = BAR / 16; // read synchronously by every s.play below
    return Object.fromEntries(await Promise.all(SOUNDS.map(async s => {
      const ctx = new OfflineAudioContext(2, Math.round(s.bars * BAR * sampleRate), sampleRate);
      s.play(ctx, ctx.destination);
      return [s.id, await ctx.startRendering()];
    })));
  };
})();
