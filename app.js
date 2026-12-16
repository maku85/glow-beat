const { TRACKS: MIN_TRACKS, BARS, overlapping, songBars, barsFor, bpmFromName, encodeWav } = Core;
const HEAD_W = 190, MAX_TRACKS = 32, MASTER = 0.7, BPMS = [120, 128, 138, 140];
const byId = Object.fromEntries(SOUNDS.map(s => [s.id, s]));
const lenOf = c => byId[c.sampleId].bars;
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });
const css = (name, value) => document.documentElement.style.setProperty(name, value);
const OLD_NAMES = ['ejay-reloaded', 'hyperlift']; // the app's former names: saves under them are moved once, here and in dbOpen
for (const old of OLD_NAMES) for (const k of Object.keys(localStorage)) if (k.startsWith(old)) { localStorage.setItem(k.replace(old, 'glowbeat'), localStorage.getItem(k) ?? ''); localStorage.removeItem(k); }

let BAR_W = +(localStorage.getItem('glowbeat-zoom') ?? 48); // px per bar: the arranger zoom, a user preference
css('--bar-w', BAR_W + 'px');
css('--head-w', HEAD_W + 'px');
css('--bars', String(BARS));

// --- state (autosaved to localStorage) ---
const KEY = 'glowbeat';
const state = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s) return s; // clips of missing samples are dropped once all samples are loaded
  } catch { /* corrupt save: start fresh */ }
  return { clips: [], vol: Array(MIN_TRACKS).fill(0.8), mute: Array(MIN_TRACKS).fill(false) };
})();
state.bpm ??= 120;
state.key ??= 0; // semitones from A minor
state.prog ??= 0; // index in PROGRESSIONS
setHarmony(state.key, state.prog);
const rootHz = () => 55 * 2 ** (state.key / 12); // the key's root, A1 = 55 Hz
state.melodies ??= []; // piano roll melodies, kept as notes: see roll.js
const FX_OFF = { rev: 0, del: 0, sc: false, robot: 0, cut: [] }; // reverb send, delay send, robot amount (0..1), sidechain, filter curve
// cut: low-pass filter curve, [bar, value 0..1] points sorted by bar, none = open. Always replaced, never changed in place.
state.fx = (state.fx ?? state.vol.map(() => ({}))).map(f => ({ ...FX_OFF, ...f })); // saves from before an effect existed
state.names ??= state.vol.map((_, i) => `Track ${i + 1}`); // vol, mute, fx, names: parallel arrays, one entry per track
if (!state.demos) { state.demos = true; state.melodies.push(...DEMO_MELODIES.map((m, i) => ({ ...m, id: i + 1 }))); } // once: deleting them is final
// Saves from the Italian version
const renamed = x => RENAMED[x] ?? x;
for (const c of state.clips) c.sampleId = renamed(c.sampleId);
for (const m of state.melodies) { m.name = renamed(m.name); m.inst = renamed(m.inst); }
state.names = state.names.map(n => renamed(n.replace(/^Traccia (\d+)$/, 'Track $1')));
state.pid ??= 1;
state.title ??= 'Project 1';

const save = () => { localStorage.setItem(KEY, JSON.stringify(state)); record(); };
const barSec = () => Core.barSec(state.bpm);
let nextId = Math.max(0, ...state.clips.map(c => c.id)) + 1;

// --- undo/redo: snapshots of the project (not melodies, which the piano roll saves on its own) ---
const undoHist = { list: [], at: -1, slider: null, restoring: false };
const snapshot = () => JSON.stringify({ clips: state.clips, bpm: state.bpm, key: state.key, prog: state.prog, fx: state.fx, names: state.names, vol: state.vol, mute: state.mute });
function record() {
  if (undoHist.restoring) return;
  const snap = snapshot();
  if (snap === undoHist.list[undoHist.at]) return;
  // a dragged slider saves on every move: one step for the whole drag
  const slider = window.event?.type === 'input' ? window.event.target : null;
  if (slider && slider === undoHist.slider && undoHist.at === undoHist.list.length - 1) undoHist.list[undoHist.at] = snap;
  else { undoHist.list.splice(undoHist.at + 1, Infinity, snap); undoHist.at = undoHist.list.length - 1; }
  if (undoHist.list.length > 100) { undoHist.list.shift(); undoHist.at--; }
  undoHist.slider = slider;
  markUndo();
}
const resetHistory = () => { undoHist.list = [snapshot()]; undoHist.at = 0; markUndo(); };
async function undoTo(at) {
  if (at < 0 || at >= undoHist.list.length || undoHist.restoring) return;
  undoHist.at = at; undoHist.slider = null;
  const s = JSON.parse(undoHist.list[at]);
  undoHist.restoring = true;
  try {
    if (s.bpm !== state.bpm || s.key !== state.key || s.prog !== state.prog) await replaceProject(s.clips, s.bpm, s);
    else { state.clips = s.clips; setTracks(s); changed(); }
    nextId = Math.max(nextId, ...state.clips.map(c => c.id + 1));
  } finally { undoHist.restoring = false; }
  markUndo();
}
const undo = () => undoTo(undoHist.at - 1), redo = () => undoTo(undoHist.at + 1);
function markUndo() {
  /** @type {HTMLButtonElement} */ ($('#undo')).disabled = undoHist.at <= 0;
  /** @type {HTMLButtonElement} */ ($('#redo')).disabled = undoHist.at >= undoHist.list.length - 1;
}

// --- audio graph ---
const ctx = new AudioContext();
const master = ctx.createGain(); master.gain.value = MASTER; master.connect(ctx.destination);
const meter = ctx.createAnalyser(); meter.fftSize = 512; meter.minDecibels = -85; meter.maxDecibels = -15; master.connect(meter);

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
const mixer = makeMixer(ctx, master);
const applyGain = i => applyTrack(mixer, i);
const buffers = {}; // id -> AudioBuffer fitted to the project tempo
const raws = {};    // id -> { raw, start }: decoded recorded samples, re-fitted on tempo change

// --- recorded samples: vocals.js and sounds/*.js (both optional), user imports (IndexedDB: too big for localStorage) ---
// bpm: tempo the sample was recorded at, null = tempo-free. bars: fixed length (cuts reverb tails).
const fits = s => !s.bpm || s.bpm === state.bpm;

const openDb = name => new Promise((res, rej) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('samples', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const dbOpen = (async () => {
  const db = await openDb('glowbeat'), found = (await indexedDB.databases()).map(d => d.name);
  for (const name of OLD_NAMES.filter(n => found.includes(n))) {
    const old = await openDb(name), get = old.transaction('samples').objectStore('samples').getAll();
    const all = await new Promise((res, rej) => { get.onsuccess = () => res(get.result); get.onerror = () => rej(get.error); });
    const tx = db.transaction('samples', 'readwrite');
    for (const r of all) tx.objectStore('samples').put(r);
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    old.close(); indexedDB.deleteDatabase(name); // only once the copy is committed
  }
  return db;
})();
const idb = async (mode, fn) => {
  const r = fn((await dbOpen).transaction('samples', mode).objectStore('samples'));
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
};

async function decodeSample({ id, name, bytes, bpm = null, bars = null, trim = false }, cat) {
  const raw = await ctx.decodeAudioData(bytes.slice(0)); // decodeAudioData detaches its input
  let start = 0;
  if (cat === 'Vocal' || trim) { const d = raw.getChannelData(0); while (start < d.length && Math.abs(d[start]) < 0.01) start++; } // speech starts with silence
  raws[id] = { raw, start };
  return fit({ id, name, cat, bpm, fixedBars: bars });
}

// Pad/cut a recorded sample to whole bars at the project tempo, the grid's only unit; never time-stretched.
function fit(s) {
  const { raw, start } = raws[s.id];
  s.bars = s.fixedBars || barsFor((raw.length - start) / raw.sampleRate, state.bpm, !s.bpm);
  const buf = new AudioBuffer({ numberOfChannels: 2, length: Math.round(s.bars * barSec() * ctx.sampleRate), sampleRate: ctx.sampleRate });
  for (let c = 0; c < 2; c++) buf.copyToChannel(raw.getChannelData(Math.min(c, raw.numberOfChannels - 1)).subarray(start, start + buf.length), c);
  buffers[s.id] = buf;
  return s;
}

// recorded: a microphone take, tempo-free and trimmed of the silence before the first sound
async function importFiles(files, recorded = false) {
  for (const f of files) {
    const name = f.name.replace(/\.[^.]+$/, '');
    const rec = { id: `user:${Date.now()}:${f.name}`, name, bpm: recorded ? null : bpmFromName(name) ?? state.bpm, trim: recorded, bytes: await f.arrayBuffer() };
    try {
      const s = await decodeSample(rec, 'Imported');
      await idb('readwrite', st => st.put(rec));
      byId[s.id] = s;
      if (!fits(s)) alert(`"${name}" is at ${s.bpm} BPM: it will show up in the library when the project is at ${s.bpm} BPM.`);
    } catch (e) { alert(`Could not import ${f.name}: ${e?.message || 'unsupported format'}`); }
  }
  renderLibrary();
}

let recorder = null;
async function toggleRecording() {
  if (recorder) return recorder.stop();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return alert('Microphone not available: ' + (e?.message || e)); }
  const chunks = [], t0 = Date.now(), r = recorder = new MediaRecorder(stream);
  const label = () => { const b = $('#rec'); if (b) b.textContent = recorder ? `■ Stop (${Math.floor((Date.now() - t0) / 1000)} s)` : '● Record from microphone'; };
  const timer = setInterval(label, 250);
  r.ondataavailable = e => chunks.push(e.data);
  r.onstop = async () => {
    clearInterval(timer); stream.getTracks().forEach(t => t.stop()); recorder = null; label();
    const n = Object.values(byId).filter(s => s.name.startsWith('Recording')).length + 1;
    await importFiles([new File(chunks, `Recording ${n}.${r.mimeType.includes('mp4') ? 'm4a' : 'webm'}`, { type: r.mimeType })], true);
  };
  r.start(); label();
}

async function removeImported(s) {
  if (!confirm(`Delete "${s.name}" and all its blocks?`)) return;
  await idb('readwrite', st => st.delete(s.id));
  delete byId[s.id]; delete buffers[s.id]; delete raws[s.id];
  state.clips = state.clips.filter(c => c.sampleId !== s.id);
  renderLibrary(); changed();
}

// Melodies are rendered from their notes at the project tempo: they fit every BPM.
async function renderMelodies(list = state.melodies) {
  const rendered = await Promise.all(list.map(m => renderMelody(m, ctx.sampleRate, state.bpm)));
  list.forEach((m, i) => { // in list order, not render order: the library keeps the melodies in a stable order
    const id = 'Mel:' + m.id;
    buffers[id] = rendered[i];
    byId[id] = { id, name: m.name, cat: 'Melodies', bars: m.bars, bpm: null, melody: m };
  });
}

function deleteMelody(m) {
  if (!confirm(`Delete the melody "${m.name}" and all its blocks?`)) return;
  const id = 'Mel:' + m.id;
  state.melodies = state.melodies.filter(x => x.id !== m.id);
  delete byId[id]; delete buffers[id];
  state.clips = state.clips.filter(c => c.sampleId !== id);
  renderLibrary(); changed();
}

// Sample packs: built by tools/make-surge-pack.py into sounds/, one script per pack and tempo,
// listed in sounds/index.js. Loaded as <script>, which works from file:// where fetch() does not.
window.PACK = {}; // file name -> samples, filled by each pack script
const loadedPacks = new Set();
const loadScript = src => new Promise((res, rej) => document.head.append(Object.assign(el('script'), { src, onload: res, onerror: () => rej(new Error('missing ' + src)) })));
// Packs turned off in Settings: not loaded, not in the library. A user preference, not part of the project.
const packsOff = new Set(JSON.parse(localStorage.getItem('glowbeat-packs-off') ?? '[]'));
const usedIds = f => f.ids.filter(id => state.clips.some(c => c.sampleId === id));
// Packs that are off but still used by the project are loaded anyway.
const packsFor = bpm => (window.PACKS ?? []).filter(f => (f.bpm === null || f.bpm === bpm) && (!packsOff.has(f.pack) || usedIds(f).length));
async function loadPack(f) {
  if (loadedPacks.has(f.file)) return [];
  loadedPacks.add(f.file);
  await loadScript(`sounds/${f.file}.js`);
  const samples = await settle(PACK[f.file].map(v => decodeSample({ ...v, id: `${v.cat}:${v.name}@${v.bpm ?? 'any'}`, bytes: b64(v.data) }, v.cat)));
  delete PACK[f.file]; // frees the base64 text
  for (const s of samples) { s.pack = f.pack; byId[s.id] = s; }
  return samples;
}
const loadPacks = bpm => Promise.all(packsFor(bpm).map(loadPack)).then(r => r.flat());

// --- library ---
const CATS = ['Melodies', 'Drum', 'Bass', 'Synth', 'Lead', 'Vocal', 'FX', 'Imported'];
let dragging = null; // { sampleId, grab: 0 } from the library or { clipId, grab } from the grid
let previewSrc = null;
function preview(id, rate = 1) {
  ctx.resume(); previewSrc?.stop();
  previewSrc = ctx.createBufferSource(); previewSrc.buffer = buffers[id]; previewSrc.playbackRate.value = rate;
  previewSrc.connect(master); previewSrc.start();
}
// Open/closed sections, remembered; pack sections start closed.
const libOpen = JSON.parse(localStorage.getItem('glowbeat-lib') ?? '{}');
function section(key, title, n, openByDefault) {
  const d = el('details', 'section');
  d.open = libOpen[key] ?? openByDefault;
  const sum = el('summary', '', title);
  // on click, not 'toggle': that event fires late (lost on a quick reload) and also for opens done by lessons
  sum.onclick = () => { libOpen[key] = !d.open; localStorage.setItem('glowbeat-lib', JSON.stringify(libOpen)); };
  sum.append(el('span', 'count', n));
  d.append(sum);
  return d;
}
const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true }); // Loop 2 before Loop 10

function libraryItem(s) {
  const cat = s.cat, item = el('div', 'sample', `${s.name} · ${s.bars}`);
  item.dataset.cat = cat; item.dataset.id = s.id; item.draggable = true;
  item.title = 'Click: listen · Drag onto a track' + ({ Imported: ' · Right-click: delete', Melodies: ' · Double-click: edit · Right-click: delete' }[cat] ?? '');
  item.onclick = () => preview(s.id);
  item.ondragstart = e => { e.dataTransfer.setData('text/plain', s.id); dragging = { sampleId: s.id, grab: 0 }; };
  if (cat === 'Imported') item.oncontextmenu = e => { e.preventDefault(); removeImported(s); };
  if (cat === 'Melodies') {
    item.ondblclick = () => openRoll(s.melody);
    item.oncontextmenu = e => { e.preventDefault(); deleteMelody(s.melody); };
  }
  return item;
}

function renderLibrary() {
  const lib = $('#library');
  lib.replaceChildren();
  for (const cat of CATS) {
    const all = Object.values(byId).filter(s => s.cat === cat && fits(s) && !packsOff.has(s.pack));
    if (!all.length && cat !== 'Melodies' && cat !== 'Imported') continue; // no vocals.js or packs: nothing to show
    const sec = section(cat, cat, all.length, true);
    sec.classList.add('cat');
    sec.dataset.cat = cat;
    // the app's own sounds first, in their hand-picked order; then one sub-section per pack
    for (const [pack, list] of [...Map.groupBy(all, s => s.pack ?? '')].sort(([a], [b]) => natural(a, b))) {
      const box = pack ? section(cat + '/' + pack, pack, list.length, false) : sec;
      if (pack) { box.classList.add('sub'); sec.append(box); list.sort((a, b) => natural(a.name, b.name)); }
      for (const s of list) box.append(libraryItem(s));
    }
    if (cat === 'Melodies') sec.append(Object.assign(el('button', 'import', '+ New melody'), { onclick: () => openRoll() }));
    if (cat === 'Imported') sec.append(
      Object.assign(el('button', 'import', '+ Import audio'), { onclick: () => $('#file').click() }),
      Object.assign(el('button', 'import', recorder ? '■ Stop' : '● Record from microphone'), { id: 'rec', onclick: toggleRecording }),
      el('p', 'hint', 'or drop WAV/MP3 files here'));
    lib.append(sec);
  }
  // offer every tempo some sample exists at
  const tempos = new Set([...BPMS, ...(window.PACKS ?? []).filter(f => f.bpm && !packsOff.has(f.pack)).map(f => f.bpm), ...Object.values(byId).map(s => s.bpm).filter(Boolean), state.bpm]);
  $('#bpm').replaceChildren(...[...tempos].sort((a, b) => a - b).map(b => Object.assign(el('option', '', b), { value: b, selected: b === state.bpm })));
}
const libToggle = $('#lib-toggle');
function setLibOpen(open) {
  document.body.classList.toggle('lib-closed', !open);
  libToggle.textContent = open ? '‹' : '› Sounds';
  libToggle.title = open ? 'Hide sounds' : 'Show sounds';
  localStorage.setItem('glowbeat-lib-closed', open ? '' : '1');
}
libToggle.onclick = () => setLibOpen(document.body.classList.contains('lib-closed'));
setLibOpen(!localStorage.getItem('glowbeat-lib-closed'));
$('#file').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };
$('#library').ondrop = e => { if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); };
window.ondragover = window.ondrop = e => e.preventDefault(); // a file dropped elsewhere must not navigate away

// --- tempo ---
async function setBpm(bpm) {
  const gone = state.clips.filter(c => byId[c.sampleId].bpm && byId[c.sampleId].bpm !== bpm);
  if (gone.length && !confirm(`${gone.length} blocks use samples recorded at ${state.bpm} BPM and will be removed. Continue?`)) {
    $('#bpm').value = state.bpm; return;
  }
  stop(0);
  state.bpm = bpm;
  setDelayTime(mixer);
  state.clips = state.clips.filter(c => !gone.includes(c));
  await rerender();
}
// Key and chord progression: every synthesised sound and melody is rendered again; recordings stay as they are.
async function setKey(key, prog) {
  stop(0);
  state.key = key; state.prog = prog;
  await rerender();
}
async function rerender() {
  setHarmony(state.key, state.prog); markHarmony();
  mixer.carrier.frequency.value = rootHz();
  document.body.classList.add('loading');
  try {
    Object.assign(buffers, await renderSounds(ctx.sampleRate, state.bpm));
    Object.values(byId).forEach(s => raws[s.id] && fit(s));
    await renderMelodies();
    await loadPacks(state.bpm);
  } catch (e) { errors.push(e); showErrors(); }
  document.body.classList.remove('loading');
  renderLibrary(); changed();
}
$('#bpm').onchange = e => setBpm(+e.target.value);
const keySel = /** @type {HTMLSelectElement} */ ($('#key')), progSel = /** @type {HTMLSelectElement} */ ($('#prog'));
keySel.replaceChildren(...Array.from({ length: 12 }, (_, i) => i - 5).map(k => Object.assign(el('option', '', spell(9 + k, k) + ' minor'), { value: k })));
function markHarmony() {
  keySel.value = String(state.key);
  progSel.replaceChildren(...PROGRESSIONS.map((p, i) => Object.assign(el('option', '', p.map(d => chordName(d, state.key)).join(' ')), { value: i })));
  progSel.value = String(state.prog);
}
keySel.onchange = () => setKey(+keySel.value, state.prog);
progSel.onchange = () => setKey(state.key, +progSel.value);
markHarmony();

// --- grid ---
const grid = $('#grid'), arranger = $('#arranger');
const barAt = (e, node) => Math.floor((e.clientX - node.getBoundingClientRect().left) / BAR_W);
let loopRange = null; // [first bar, end bar) of a section to repeat, null = whole song
const ruler = el('div', 'lane ruler');
ruler.title = 'Click: go to bar · drag: repeat just those bars';
const loopBand = el('div', 'loopband');
loopBand.append(Object.assign(el('button', '', '×'), { title: 'Stop repeating this section', onpointerdown: e => e.stopPropagation(), onclick: () => setLoop(null) }));
function renderRuler() {
  const every = BAR_W < 16 ? 8 : BAR_W < 30 ? 4 : 1; // fewer numbers when zoomed out
  ruler.replaceChildren(loopBand, ...Array.from({ length: BARS }, (_, b) => b).filter(b => b % every === 0)
    .map(b => Object.assign(el('span', b % 8 ? '' : 'phrase', b + 1), { style: `left:${b * BAR_W}px` })));
  renderLoop();
}
ruler.onpointerdown = e => {
  if (e.button) return;
  const a = barAt(e, ruler);
  let moved = false;
  ruler.setPointerCapture(e.pointerId);
  ruler.onpointermove = m => { const b = barAt(m, ruler); if (b !== a) { moved = true; setLoop([Math.max(0, Math.min(a, b)), Math.min(BARS, Math.max(a, b) + 1)], false); } };
  ruler.onpointerup = () => { ruler.onpointermove = ruler.onpointerup = null; seek(moved ? loopRange[0] : a); };
};
function setLoop(range, restart = true) {
  loopRange = range;
  renderLoop();
  if (restart && playing) play(range ? range[0] : position());
}
function renderLoop() {
  loopBand.hidden = !loopRange;
  if (loopRange) Object.assign(loopBand.style, { left: loopRange[0] * BAR_W + 'px', width: (loopRange[1] - loopRange[0]) * BAR_W + 'px' });
}

const zoomTo = w => {
  BAR_W = Math.round(Math.max(10, Math.min(120, w)));
  localStorage.setItem('glowbeat-zoom', String(BAR_W));
  css('--bar-w', BAR_W + 'px');
  renderRuler(); renderClips();
  if (typeof markTargets === 'function') markTargets();
};
const button = (text, title, onclick) => Object.assign(el('button', '', text), { title, onclick });
const zoomBox = el('div', 'head zoom');
zoomBox.append(el('span', '', 'Zoom'), button('−', 'Zoom out', () => zoomTo(BAR_W / 1.3)), button('+', 'Zoom in', () => zoomTo(BAR_W * 1.3)),
  button('Fit', 'Show the whole song', () => zoomTo((arranger.clientWidth - HEAD_W - 16) / Math.max(16, songBars(state.clips, lenOf)))));
grid.append(zoomBox, ruler);
renderRuler();
// Energy curve: how many tracks play in each bar, the shape of the song.
const energyLane = el('div', 'lane energy');
energyLane.title = 'Energy: how many tracks play in each bar';
grid.append(el('div', 'head', 'Energy'), energyLane);

// Tracks share the arranger's height, so a few tracks are not lost in empty space.
function fitTrackHeight() {
  const free = arranger.clientHeight - 26 - 30 - 40 - 14; // ruler, energy, add row, scrollbar
  css('--track-h', Math.max(54, Math.min(68, Math.floor(free / state.names.length))) + 'px'); // two-row heads need 54
}
new ResizeObserver(fitTrackHeight).observe(arranger);

// --- tracks: rows are rebuilt whenever tracks are added, removed or replaced ---
let lanes = [], fxBtns = [];
const addHead = el('div', 'head add-head'), addLane = el('div', 'lane add-lane');
const addBtn = Object.assign(el('button', 'add-track', '+ Add track'), { onclick: () => addTrack() });
addHead.append(addBtn);

function renderTracks() {
  grid.querySelectorAll('.track-row, .add-head, .add-lane').forEach(n => n.remove());
  lanes = []; fxBtns = [];
  state.names.forEach((name, t) => {
    const nameIn = Object.assign(el('input', 'tname'), { value: name, title: 'Track name', maxLength: 20 });
    nameIn.onchange = () => { state.names[t] = nameIn.value.trim() || `Track ${t + 1}`; nameIn.value = state.names[t]; save(); };
    const vol = Object.assign(el('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: state.vol[t], title: 'Volume' });
    vol.oninput = () => { state.vol[t] = +vol.value; applyGain(t); save(); };
    const mute = button('M', 'Mute', () => { state.mute[t] = !state.mute[t]; mute.classList.toggle('muted', state.mute[t]); applyGain(t); save(); });
    mute.classList.toggle('muted', !!state.mute[t]);
    const solo = button('S', 'Solo: hear only this track (S on several tracks to hear them together)', () => {
      soloed.has(t) ? soloed.delete(t) : soloed.add(t);
      solo.classList.toggle('on', soloed.has(t));
      state.fx.forEach((_, i) => applyGain(i));
    });
    solo.className = soloed.has(t) ? 'solo on' : 'solo';
    const fxb = button('FX', 'Effects: reverb, delay, sidechain', () => openFx(t, fxb));
    fxb.className = 'fxbtn';
    fxBtns.push(fxb);
    // two rows keep the column narrow: name (and ×) on top, controls below
    const top = el('div', 'hrow'), controls = el('div', 'hrow');
    top.append(nameIn);
    if (state.names.length > MIN_TRACKS) top.append(Object.assign(button('×', 'Delete track', () => removeTrack(t)), { className: 'deltrack' }));
    controls.append(vol, mute, solo, fxb);
    const head = el('div', 'head track-row');
    head.append(top, controls);

    const lane = el('div', 'lane track-row');
    lane.ondragover = e => { e.preventDefault(); lane.classList.add('over'); };
    lane.ondragleave = () => lane.classList.remove('over');
    lane.ondrop = e => { e.preventDefault(); lane.classList.remove('over'); if (dragging) place(t, barAt(e, lane) - dragging.grab); dragging = null; };
    lanes.push(lane);
    grid.append(head, lane);
  });
  addBtn.hidden = state.names.length >= MAX_TRACKS;
  fitTrackHeight();
  grid.append(addHead, addLane);
  markFx();
  renderCurves();
  if (typeof markTargets === 'function') markTargets(); // lessons.js draws its targets inside the lanes
}

// Replace all track settings at once (demo song, lessons, undo); missing fields get defaults. Callers re-render the clips.
function setTracks({ fx, names = [], vol = [], mute = [] }) {
  soloed.clear();
  state.fx = fx.map(f => ({ ...FX_OFF, ...f }));
  state.names = fx.map((_, i) => names[i] ?? `Track ${i + 1}`);
  state.vol = fx.map((_, i) => vol[i] ?? 0.8);
  state.mute = fx.map((_, i) => mute[i] ?? false);
  buildTracks(mixer);
  renderTracks();
}

function addTrack() {
  if (state.names.length >= MAX_TRACKS) return;
  state.fx.push({ ...FX_OFF }); state.vol.push(0.8); state.mute.push(false); state.names.push(`Track ${state.names.length + 1}`);
  buildTracks(mixer); renderTracks(); changed();
  lanes.at(-1).scrollIntoView({ block: 'nearest' });
}

function removeTrack(t) {
  const n = state.clips.filter(c => c.track === t).length;
  if (n && !confirm(`"${state.names[t]}" has ${n} blocks: delete it together with its blocks?`)) return;
  state.clips = state.clips.filter(c => c.track !== t).map(c => c.track > t ? { ...c, track: c.track - 1 } : c);
  for (const a of [state.fx, state.vol, state.mute, state.names]) a.splice(t, 1);
  soloed.clear(); // indices shift
  fxPanel.hidden = true;
  buildTracks(mixer); renderTracks(); changed();
}

// --- popup panels (track effects, clip pitch): close on a click elsewhere ---
function popup(cls) {
  const p = el('div', 'fxpanel ' + cls);
  p.hidden = true;
  document.body.append(p);
  document.addEventListener('pointerdown', e => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!p.hidden && !p.contains(t) && !t.classList.contains('fxbtn')) p.hidden = true;
  });
  return p;
}
const showPanel = (p, left, top) => { Object.assign(p.style, { left: left + 'px', top: top + 'px' }); p.hidden = false; };

const fxPanel = popup('');
function markFx() { fxBtns.forEach((b, i) => b.classList.toggle('on', !!(state.fx[i].rev || state.fx[i].del || state.fx[i].sc || state.fx[i].robot || state.fx[i].cut.length))); }
function openFx(t, btn) {
  const f = state.fx[t], r = btn.getBoundingClientRect();
  const slider = (label, key, title) => {
    const i = Object.assign(el('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: f[key] });
    i.oninput = () => { f[key] = +i.value; applyGain(t); markFx(); save(); };
    const l = Object.assign(el('label', '', label), { title });
    l.append(i);
    return l;
  };
  const sc = Object.assign(el('input'), { type: 'checkbox', checked: f.sc });
  sc.onchange = () => { f.sc = sc.checked; markFx(); changed(); }; // restarts playback with the new ducking
  const scl = el('label', 'check', 'Sidechain');
  scl.prepend(sc);
  const curve = button(f.cut.length ? 'Edit filter curve' : 'Draw filter curve', 'Low-pass filter that opens and closes over the song', () => { fxPanel.hidden = true; editCurve(t); });
  curve.id = 'curve-edit';
  fxPanel.replaceChildren(el('h4', '', `Effects · ${state.names[t]}`), slider('Reverb', 'rev', 'Space and depth'), slider('Delay', 'del', 'Echo in time (dotted 8th)'), slider('Robot', 'robot', 'Robot voice: metallic and synthetic, best on vocals'), scl,
    el('p', 'hint', 'Sidechain: the volume dips on every kick and swells back, the "breathing" of dance music. Use it on bass and chords.'),
    curve, el('p', 'hint', 'Filter: muffled when the curve is low, bright when high. Open it slowly in a build-up, close it in the break.'));
  showPanel(fxPanel, r.right + 8, Math.min(r.top, innerHeight - 220));
}
// --- filter curve: edited on one track at a time, drawn over its lane; the other tracks show theirs faintly ---
let curveTrack = -1;
const curveBar = el('div', 'curvebar');
curveBar.hidden = true;
document.body.append(curveBar);
function editCurve(t) {
  curveTrack = t;
  curveBar.replaceChildren(el('span', '', `Filter curve · ${state.names[t]}: click to add a point, drag to move it, right click to delete it`),
    button('Clear', 'Remove the curve: the filter stays open', () => setCut(t, [])),
    Object.assign(button('Done', '', endCurve), { id: 'curve-done' }));
  curveBar.hidden = false;
  renderCurves();
}
function endCurve() { curveTrack = -1; curveBar.hidden = true; renderCurves(); }
function setCut(t, pts) { state.fx[t] = { ...state.fx[t], cut: pts }; markFx(); renderCurves(); changed(); }
function renderCurves() {
  if (curveTrack >= lanes.length) { curveTrack = -1; curveBar.hidden = true; }
  lanes.forEach((lane, t) => {
    lane.querySelector('.curve')?.remove();
    const pts = state.fx[t].cut, editing = t === curveTrack;
    if (!pts.length && !editing) return;
    const box = el('div', 'curve' + (editing ? ' edit' : ''));
    const line = [[0, cutAt(pts, 0)], ...pts, [BARS, cutAt(pts, BARS)]].map(([b, v]) => `${b},${(1 - v) * 100}`).join(' '); // numbers only
    box.innerHTML = `<svg viewBox="0 0 ${BARS} 100" preserveAspectRatio="none"><polyline points="${line}" vector-effect="non-scaling-stroke"/></svg>`;
    if (editing) {
      pts.forEach(([b, v], k) => {
        const d = Object.assign(el('div', 'cpt'), { style: `left:calc(var(--bar-w) * ${b});top:${(1 - v) * 100}%`, title: `Bar ${b + 1} · ${Math.round(v * 100)}%` });
        d.dataset.k = String(k);
        box.append(d);
      });
      box.onpointerdown = e => curveDrag(e, box);
      box.oncontextmenu = e => {
        e.preventDefault();
        const k = /** @type {HTMLElement} */ (e.target).dataset.k;
        if (k !== undefined) setCut(t, pts.filter((_, i) => i !== +k));
      };
    }
    lane.append(box);
  });
}
// Points snap to bar lines; one point per bar. The curve is redrawn while dragging and saved on release.
function curveDrag(e, box) {
  if (e.button !== 0) return;
  e.preventDefault();
  const t = curveTrack, r = box.getBoundingClientRect(), k = /** @type {HTMLElement} */ (e.target).dataset.k;
  const base = k === undefined ? state.fx[t].cut : state.fx[t].cut.filter((_, i) => i !== +k);
  const at = ev => [Math.max(0, Math.min(BARS, Math.round((ev.clientX - r.left) / BAR_W))), Math.round(Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height)) * 100) / 100];
  const placed = ev => { const p = at(ev); return [...base.filter(q => q[0] !== p[0]), p].sort((a, b) => a[0] - b[0]); };
  const move = ev => { state.fx[t] = { ...state.fx[t], cut: placed(ev) }; renderCurves(); };
  const up = ev => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); setCut(t, placed(ev)); };
  move(e);
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

renderTracks();

// Drop a clip; whatever it overlaps on that track is replaced.
function place(track, bar) {
  const d = dragging;
  const clip = d.clipId ? state.clips.find(c => c.id === d.clipId) : { id: nextId++, sampleId: d.sampleId };
  const moved = { ...clip, track, bar: Math.max(0, Math.min(BARS - lenOf(clip), bar)) };
  const hit = overlapping(state.clips, moved, lenOf);
  state.clips = state.clips.filter(c => c.id !== moved.id && !hit.includes(c)).concat(moved);
  changed();
}

function changed() { save(); renderClips(); if (playing) play(position()); }

const emptyHint = el('div', 'empty-hint');
emptyHint.append(el('b', '', 'Drag a sound here from the library'),
  el('span', '', 'double-click a block: duplicate · right-click: delete · ⌘Z: undo · drag on the ruler: repeat a section'));
arranger.append(emptyHint);

// --- pitch per clip (vocals, FX, imports): tone and speed change together, like a record played faster or slower ---
const PITCHABLE = ['Vocal', 'FX', 'Imported'];
const pitchable = s => PITCHABLE.includes(s.cat) || (!!s.pack && !s.bpm); // one-shots, not loops: those would go out of time
const rateOf = c => 2 ** ((c.pitch ?? 0) / 12);
const semitones = p => p ? `${p > 0 ? '+' : ''}${p}` : '';
let clipClick = 0;
const clipPanel = popup('clippanel');
function openClip(id, node) {
  const clip = () => state.clips.find(x => x.id === id), c = clip(), r = node.getBoundingClientRect();
  if (!c) return;
  const value = el('b'), show = p => { value.textContent = p ? semitones(p) + ' semitones' : 'original'; };
  const slider = Object.assign(el('input'), { type: 'range', min: -12, max: 12, step: 1, value: c.pitch ?? 0, title: 'Pitch' });
  const commit = () => { const x = clip(); if (x) { x.pitch = +slider.value || undefined; changed(); } };
  slider.oninput = () => { show(+slider.value); preview(c.sampleId, 2 ** (+slider.value / 12)); };
  slider.onchange = commit;
  const row = el('label', '', 'Pitch ');
  row.append(slider);
  const actions = el('div', 'row');
  actions.append(button('Original', '', () => { slider.value = '0'; show(0); commit(); }),
    button('Delete', '', () => { state.clips = state.clips.filter(x => x.id !== id); clipPanel.hidden = true; changed(); }));
  show(c.pitch ?? 0);
  clipPanel.replaceChildren(el('h4', '', byId[c.sampleId].name), row, value, actions,
    el('p', 'hint', 'Changes pitch and speed together, like a record sped up or slowed down: higher = faster. The block keeps its length: slowed down, it is cut at the end.'));
  showPanel(clipPanel, Math.min(r.left, innerWidth - 260), Math.min(r.bottom + 6, innerHeight - 200));
}

function renderClips() {
  emptyHint.hidden = state.clips.length > 0;
  document.querySelectorAll('.clip').forEach(n => n.remove());
  // a block right after the same sound on its track shows no name, so runs of 1-bar blocks stay readable
  const ends = new Set(state.clips.map(c => `${c.track}|${c.sampleId}|${c.pitch ?? 0}|${c.bar + lenOf(c)}`));
  for (const c of state.clips) {
    const s = byId[c.sampleId], n = el('div', 'clip', `${s.name} ${semitones(c.pitch)}`.trim());
    n.dataset.cat = s.cat; n.draggable = true;
    n.title = (pitchable(s) ? 'Click: pitch and speed · ' : '') + 'Drag to move · double-click: duplicate after · right-click: delete';
    if (pitchable(s)) n.onclick = () => { clearTimeout(clipClick); clipClick = setTimeout(() => openClip(c.id, n), 250); }; // a double click duplicates instead
    n.style.left = c.bar * BAR_W + 'px'; n.style.width = s.bars * BAR_W - 2 + 'px';
    if (ends.has(`${c.track}|${c.sampleId}|${c.pitch ?? 0}|${c.bar}`)) n.classList.add('rep');
    n.ondragstart = e => { e.dataTransfer.setData('text/plain', ''); dragging = { clipId: c.id, grab: barAt(e, n) }; };
    n.oncontextmenu = e => { e.preventDefault(); state.clips = state.clips.filter(x => x !== c); changed(); };
    n.ondblclick = () => { // copy right after, replacing what is there
      clearTimeout(clipClick);
      const copy = { ...c, id: nextId++, bar: c.bar + s.bars };
      if (copy.bar + s.bars > BARS) return;
      const hit = overlapping(state.clips, copy, lenOf);
      state.clips = state.clips.filter(x => !hit.includes(x)).concat(copy);
      changed();
    };
    lanes[c.track].append(n);
  }
  const energy = Array(BARS).fill(0);
  for (const c of state.clips) for (let b = c.bar; b < c.bar + lenOf(c); b++) energy[b]++;
  energyLane.replaceChildren(...energy.map((e, b) => Object.assign(el('div', 'e'), { style: `left:${b * BAR_W}px;height:${Math.min(100, 100 * e / MIN_TRACKS)}%` })));
}

// --- transport ---
let playing = null, cursor = 0;

// Current position in bars; edits restart playback, so the song length stays fixed while playing.
function position() {
  if (!playing) return cursor;
  const { start, from, a, len } = playing, t = (ctx.currentTime - start) / barSec();
  return t < len - from ? from + Math.max(0, t) : a + (t - (len - from)) % (len - a);
}

function play(from = cursor) {
  stop();
  const [a, len] = loopRange ?? [0, songBars(state.clips, lenOf)];
  if (!len) return;
  if (from >= len || from < a) from = a;
  ctx.resume();
  playing = { start: ctx.currentTime + 0.05, from, a, len, sources: [] };
  schedule(from, playing.start);
  $('#play').textContent = '❚❚ Pause';
}

// Queue one pass of the song; the next pass is queued 1.5 s early so the loop is sample-accurate.
function schedule(from, when) {
  const p = playing, bs = barSec();
  const end = when + (p.len - from) * bs, loop = !!loopRange || $('#loop').checked; // a section always repeats
  for (const c of state.clips) {
    if (c.bar + lenOf(c) <= from || c.bar >= p.len) continue;
    const src = ctx.createBufferSource(), rate = rateOf(c);
    src.buffer = buffers[c.sampleId]; src.playbackRate.value = rate; src.connect(mixer.tracks[c.track].vol);
    src.start(when + Math.max(0, c.bar - from) * bs, Math.max(0, from - c.bar) * bs * rate);
    src.stop(Math.min(end, when + (c.bar + lenOf(c) - from) * bs)); // a slowed sound is longer than its block
    p.sources.push(src);
  }
  scheduleDuck(mixer, from, p.len, when, bs);
  scheduleFilter(mixer, from, p.len, when, bs);
  p.timer = setTimeout(() => loop ? schedule(p.a, end) : stop(p.a), (end - ctx.currentTime - (loop ? 1.5 : 0)) * 1000);
}

function stop(at) {
  if (playing) {
    clearTimeout(playing.timer); playing.sources.forEach(s => s.stop()); playing = null;
    mixer.tracks.forEach(t => { t.duck.gain.cancelScheduledValues(0); t.duck.gain.value = 1; t.filt.frequency.cancelScheduledValues(0); t.filt.frequency.value = cutHz(ctx, 1); });
  }
  if (at !== undefined) cursor = at;
  $('#play').textContent = '▶ Play';
}

const togglePlay = () => playing ? stop(position()) : play();
const seek = bar => playing ? play(bar) : (cursor = bar);

// Keep a playing playhead in view, page by page (also jumps back when the loop restarts).
// x: playhead offset from the start of the grid, head: width of the sticky column covering the left edge.
function followPlayhead(scroller, x, head) {
  const left = scroller.scrollLeft, visible = scroller.clientWidth - head;
  if (x < left || x > left + visible - 40) scroller.scrollLeft = Math.max(0, x - 40);
}
const levels = new Float32Array(meter.fftSize), bins = new Uint8Array(meter.frequencyBinCount);
const playhead = $('#playhead'), posLabel = $('#pos'), meterBar = $('#meter i'), leds = [...document.querySelectorAll('.beats i')];
const spectrum = /** @type {HTMLCanvasElement} */ ($('#spectrum')), sctx = spectrum.getContext('2d');
const BANDS = 32, caps = new Float32Array(BANDS);
let beat = -1;
function drawSpectrum() {
  const w = spectrum.width, h = spectrum.height, bw = w / BANDS;
  meter.getByteFrequencyData(bins);
  sctx.clearRect(0, 0, w, h);
  const grad = sctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, '#00e5ff'); grad.addColorStop(.6, '#8b5cf6'); grad.addColorStop(1, '#ff2d95');
  for (let b = 0; b < BANDS; b++) {
    // log-spaced bands: bass gets as much room as the highs, like a hardware analyser
    const edge = k => k + Math.floor(2 ** (k / BANDS * 7.5)), lo = edge(b), hi = edge(b + 1);
    let v = 0; for (let i = lo; i < hi; i++) v = Math.max(v, bins[i]);
    const bh = v / 255 * h;
    caps[b] = Math.max(bh, caps[b] - 0.6);
    sctx.fillStyle = grad; sctx.fillRect(b * bw + 1, h - bh, bw - 2, bh);
    sctx.fillStyle = '#e6e8f5'; sctx.fillRect(b * bw + 1, h - caps[b] - 2, bw - 2, 2);
  }
}
(function tick() {
  const pos = position();
  playhead.style.left = HEAD_W + pos * BAR_W + 'px';
  const label = `Bar ${Math.floor(pos) + 1}`;
  if (posLabel.textContent !== label) posLabel.textContent = label;
  if (playing) followPlayhead(arranger, pos * BAR_W, HEAD_W);
  // beat-synced visuals for the header and deck (style.css)
  const style = document.body.style, phase = pos % 1;
  document.body.classList.toggle('playing', !!playing);
  style.setProperty('--pulse', playing ? ((1 - pos * 4 % 1) ** 3).toFixed(3) : '0');
  style.setProperty('--bar', playing ? ((1 - phase) ** 6).toFixed(3) : '0');
  style.setProperty('--phase', phase.toFixed(3));
  const b = playing ? Math.floor(phase * 4) : -1;
  if (b !== beat) { beat = b; leds.forEach((l, i) => l.classList.toggle('on', i === b)); }
  meter.getFloatTimeDomainData(levels);
  let peak = 0; for (const x of levels) peak = Math.max(peak, Math.abs(x));
  meterBar.style.height = Math.min(100, peak * 100) + '%';
  drawSpectrum();
  requestAnimationFrame(tick);
})();

// --- export ---
async function exportWav() {
  const len = songBars(state.clips, lenOf);
  if (!len) return alert('The project is empty.');
  const sr = ctx.sampleRate, bs = barSec(), off = new OfflineAudioContext(2, Math.ceil((len * bs + 2) * sr), sr); // + 2 s for reverb/delay tails
  const out = off.createGain(); out.gain.value = MASTER; out.connect(off.destination);
  const m = makeMixer(off, out);
  for (const c of state.clips) {
    const s = off.createBufferSource(); s.buffer = buffers[c.sampleId]; s.playbackRate.value = rateOf(c); s.connect(m.tracks[c.track].vol);
    s.start(c.bar * bs); s.stop((c.bar + lenOf(c)) * bs);
  }
  scheduleDuck(m, 0, len, 0, bs);
  scheduleFilter(m, 0, len, 0, bs);
  const r = await off.startRendering();
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([encodeWav([r.getChannelData(0), r.getChannelData(1)], sr)], { type: 'audio/wav' }));
  a.download = `glowbeat-${state.bpm}bpm.wav`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Swap in another project's clips, tempo and tracks (demo song, lessons, undo) as one undo step.
async function replaceProject(clips, bpm, tracks) {
  const outer = undoHist.restoring;
  undoHist.restoring = true;
  try {
    setLoop(null); stop(0);
    state.clips = []; // first, so setBpm has nothing to ask about
    const key = tracks?.key ?? 0, prog = tracks?.prog ?? 0, retune = key !== state.key || prog !== state.prog;
    state.key = key; state.prog = prog;
    if (bpm !== state.bpm) { $('#bpm').value = bpm; await setBpm(bpm); } else if (retune) await rerender();
    state.clips = clips.map(c => ({ ...c, sampleId: renamed(c.sampleId), id: nextId++ })).filter(c => byId[c.sampleId]); // e.g. demo vocals when vocals.js is absent
    if (tracks) setTracks(tracks);
    renderLibrary(); changed();
  } finally { undoHist.restoring = outer; }
  record();
}

// The demo melodies (Mel:1..4) used by the demo song and the lessons come back if the user deleted them.
async function ensureDemoMelodies() {
  DEMO_MELODIES.forEach((m, i) => state.melodies.some(x => x.id === i + 1) || state.melodies.push({ ...m, id: i + 1 }));
  await renderMelodies();
}

// --- projects: the open one lives in `state`, the others in PROJECTS by id. Melodies and imports are shared. ---
const PROJECTS = 'glowbeat-projects';
/** @type {() => Record<string, any>} */
const storedProjects = () => JSON.parse(localStorage.getItem(PROJECTS) ?? '{}');
const storeProjects = p => localStorage.setItem(PROJECTS, JSON.stringify(p));
{ const p = storedProjects(); if (p[state.pid]) { delete p[state.pid]; storeProjects(p); } } // left over by a switch cut short
const markTitle = () => { $('#project-menu > summary').textContent = state.title + ' ▾'; };

// Park the open project, then open `next`. The parked copy is written first, so a full storage changes nothing.
// One at a time: a second one started meanwhile (a double click) is ignored, as it would leave undo switched off.
let opening = false;
async function openProject(next) {
  if (opening) return;
  opening = true;
  try { await switchProject(next); } finally { opening = false; }
}
async function switchProject(next) {
  const p = storedProjects();
  p[state.pid] = { ...JSON.parse(snapshot()), title: state.title, saved: Date.now() };
  storeProjects(p);
  state.pid = next.pid; state.title = next.title;
  await replaceProject(next.clips, next.bpm, next);
  delete p[next.pid]; storeProjects(p);
  resetHistory(); markTitle();
  if (!projectsPanel.hidden) renderProjects();
}
const freshId = () => Math.max(state.pid, ...Object.keys(storedProjects()).map(Number)) + 1;
const blankTracks = () => ({ fx: Array.from({ length: MIN_TRACKS }, () => ({ ...FX_OFF })) });
function newProject() {
  const pid = freshId();
  return openProject({ pid, title: `Project ${pid}`, clips: [], bpm: state.bpm, ...blankTracks() });
}
// melodies: written for this song (generate.js), with ids of their own; they join the shared ones under new ids.
async function loadDemo({ title, bpm, song, tracks, melodies = [] }) {
  if (opening) return;
  opening = true;
  try {
    await ensureDemoMelodies();
    const ids = {}, added = melodies.map(m => {
      const id = Math.max(0, ...state.melodies.map(x => x.id)) + 1;
      ids['Mel:' + m.id] = 'Mel:' + id;
      state.melodies.push({ ...m, id });
      return state.melodies.at(-1);
    });
    await renderMelodies(added);
    const clips = song.flatMap((parts, track) => parts.flatMap(([id, bars]) => bars.map(bar => ({ sampleId: ids[id] ?? id, track, bar }))));
    await switchProject({ pid: freshId(), title, clips, bpm, ...tracks });
  } finally { opening = false; }
}

// Melodies the generator wrote for a song (gen) go with it, once no project and no undo step uses them.
// One saved in the piano roll is the user's and stays (roll.js).
function pruneWritten() {
  const used = new Set([state.clips, ...Object.values(storedProjects()).map(p => p.clips)].flat().map(c => c.sampleId));
  const gone = state.melodies.filter(m => m.gen && !used.has('Mel:' + m.id) && !undoHist.list.some(u => u.includes(`"Mel:${m.id}"`)));
  if (!gone.length) return;
  for (const m of gone) { delete byId['Mel:' + m.id]; delete buffers['Mel:' + m.id]; }
  state.melodies = state.melodies.filter(m => !gone.includes(m));
  renderLibrary(); save();
}

// --- project files and share links: the project with the melodies it uses. Imported sounds stay in this browser. ---
const SITE = 'https://maku85.github.io/glow-beat/'; // share links made from file:// point here
function projectData() {
  const used = new Set(state.clips.map(c => c.sampleId));
  const imports = state.clips.filter(c => c.sampleId.startsWith('user:')).length;
  if (imports) alert(`${imports} blocks use sounds you imported: they stay in this browser and are not shared.`);
  return { glowbeat: 1, title: state.title, ...JSON.parse(snapshot()), melodies: state.melodies.filter(m => used.has('Mel:' + m.id)) };
}
// A file or link comes from anyone: rebuild every field from what is valid, drop the rest.
function readProject(d) {
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  const num = (x, lo, hi) => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo;
  const text = (x, def) => typeof x === 'string' && x.trim() ? x.trim().slice(0, 40) : def;
  const cut = pts => { const bars = new Set(); return (Array.isArray(pts) ? pts : []) // one point per bar, sorted
    .filter(p => Array.isArray(p) && int(p[0], 0, BARS) && Number.isFinite(p[1]) && !bars.has(p[0]) && bars.add(p[0]))
    .map(p => [p[0], num(p[1], 0, 1)]).sort((a, b) => a[0] - b[0]); };
  if (d?.glowbeat !== 1 || !Array.isArray(d.clips) || !Array.isArray(d.fx)) throw new Error('not a Glowbeat project');
  const n = Math.min(Math.max(d.fx.length, MIN_TRACKS), MAX_TRACKS), at = (a, i) => Array.isArray(a) ? a[i] : undefined;
  return {
    title: text(d.title, 'Shared project'),
    bpm: int(d.bpm, 60, 200) ? d.bpm : 120,
    key: int(d.key, -5, 6) ? d.key : 0,
    prog: int(d.prog, 0, PROGRESSIONS.length - 1) ? d.prog : 0,
    fx: Array.from({ length: n }, (_, i) => { const f = d.fx[i] ?? {}; return { rev: num(f.rev, 0, 1), del: num(f.del, 0, 1), sc: f.sc === true, robot: num(f.robot, 0, 1), cut: cut(f.cut) }; }),
    names: Array.from({ length: n }, (_, i) => text(at(d.names, i), `Track ${i + 1}`)),
    vol: Array.from({ length: n }, (_, i) => Number.isFinite(at(d.vol, i)) ? num(at(d.vol, i), 0, 1) : 0.8),
    mute: Array.from({ length: n }, (_, i) => at(d.mute, i) === true),
    clips: d.clips.filter(c => typeof c?.sampleId === 'string' && c.sampleId.length < 300 && int(c.track, 0, n - 1) && int(c.bar, 0, BARS - 1))
      .map(c => ({ sampleId: c.sampleId, track: c.track, bar: c.bar, ...(int(c.pitch, -12, 12) && c.pitch ? { pitch: c.pitch } : {}) })),
    melodies: (Array.isArray(d.melodies) ? d.melodies : []).filter(m => int(m?.id, 1, Number.MAX_SAFE_INTEGER) && [1, 2, 4, 8].includes(m.bars) && Array.isArray(m.notes)).map(m => ({
      id: m.id, name: text(m.name, 'Melody'), inst: text(m.inst, 'Supersaw'), bars: m.bars, ...(int(m.prog, 1, PROGRESSIONS.length - 1) ? { prog: m.prog } : {}),
      notes: m.notes.filter(x => int(x?.midi, 0, 127) && int(x.step, 0, m.bars * 16 - 1) && int(x.len, 1, m.bars * 16)).map(x => ({ midi: x.midi, step: x.step, len: x.len })),
    })),
  };
}
// Opens as a new project. Its melodies join the shared ones, unless an identical one is already there.
async function importProject(d) {
  if (localStorage.getItem(BACKUP)) return alert('Exit the lesson first: it is using the open project.'); // lessons.js
  const p = readProject(d), ids = {}, added = [];
  for (const m of p.melodies) {
    const same = state.melodies.find(x => x.name === m.name && x.inst === m.inst && x.bars === m.bars && JSON.stringify(x.notes) === JSON.stringify(m.notes));
    const id = same?.id ?? Math.max(0, ...state.melodies.map(x => x.id)) + 1;
    if (!same) { const mel = { ...m, id }; state.melodies.push(mel); added.push(mel); }
    ids['Mel:' + m.id] = 'Mel:' + id;
  }
  await renderMelodies(added);
  const clips = p.clips.map(c => ({ ...c, sampleId: ids[c.sampleId] ?? c.sampleId }));
  const missing = clips.filter(c => !byId[c.sampleId]).length;
  await openProject({ ...p, clips, pid: freshId() });
  if (missing) alert(`${missing} blocks use sounds this browser does not have (sounds imported by whoever made the project): they were left out.`);
}

function saveFile() {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(projectData())], { type: 'application/json' }));
  a.download = `${state.title.replace(/[^\w -]+/g, '').trim() || 'project'}.glowbeat.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileInput = Object.assign(el('input'), { type: 'file', accept: '.json,application/json', hidden: true });
fileInput.onchange = async () => {
  const f = fileInput.files?.[0]; fileInput.value = '';
  if (!f) return;
  let d;
  try { d = JSON.parse(await f.text()); readProject(d); } catch { return alert(`"${f.name}" is not a Glowbeat project.`); }
  await importProject(d);
};
document.body.append(fileInput);

// Link: the project as gzipped JSON in the URL fragment (base64url), which never reaches the server.
const gzip = async (/** @type {BlobPart} */ s, /** @type {boolean} */ unzip = false) =>
  new Response(new Blob([s]).stream().pipeThrough(unzip ? new DecompressionStream('gzip') : new CompressionStream('gzip')));
async function shareLink() {
  const bytes = new Uint8Array(await (await gzip(JSON.stringify(projectData()))).arrayBuffer());
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  const url = (location.protocol === 'file:' ? SITE : location.href.split('#')[0]) + '#p=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  try { await navigator.clipboard.writeText(url); alert('Link copied: whoever opens it gets this project (as a new one).'); } catch { prompt('Copy this link:', url); }
}
async function openFromHash() {
  const m = location.hash.match(/^#p=([\w-]+)$/);
  if (!m) return;
  history.replaceState(null, '', location.href.split('#')[0]); // a reload must not open it again
  let d;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    d = JSON.parse(await (await gzip(Uint8Array.from(bin, c => c.charCodeAt(0)), true)).text());
    readProject(d);
  } catch { return alert('This link does not contain a valid Glowbeat project.'); }
  if (confirm(`Open the shared project "${readProject(d).title}"? Your current project stays in Projects.`)) await importProject(d);
}
window.addEventListener('hashchange', openFromHash);

const projectsPanel = el('aside', 'lesson settings projects');
projectsPanel.hidden = true;
document.body.append(projectsPanel);
const genStyle = Object.assign(el('select', '', ''), { id: 'gen-style', ariaLabel: 'Style' });
genStyle.append(...GENERATOR_STYLES.map(n => Object.assign(el('option', '', n), { value: n })));
function renderProjects() {
  const p = storedProjects();
  const row = (pid, title, info, actions) => {
    const name = Object.assign(el('input', 'pname'), { value: title, maxLength: 40, title: 'Project name' });
    name.onchange = () => {
      const v = name.value.trim() || title;
      if (pid === state.pid) { state.title = v; save(); markTitle(); } else { const q = storedProjects(); q[pid].title = v; storeProjects(q); }
    };
    const r = el('div', 'pack' + (pid === state.pid ? ' current' : ''));
    r.append(name, el('small', '', info), ...actions);
    return r;
  };
  const info = (d, when) => `${d.bpm} BPM · ${d.clips.length} blocks` + (when ? ' · ' + new Date(when).toLocaleDateString() : '');
  const others = Object.entries(p).sort(([, a], [, b]) => b.saved - a.saved).map(([id, d]) => row(+id, d.title, info(d, d.saved), [
    button('Open', '', () => openProject({ ...d, pid: +id })),
    button('Delete', '', () => { if (!confirm(`Delete "${d.title}"? This cannot be undone.`)) return; const q = storedProjects(); delete q[id]; storeProjects(q); pruneWritten(); renderProjects(); }),
  ]));
  const lessonOn = !!localStorage.getItem(BACKUP); // lessons.js: exiting restores over the open project
  projectsPanel.replaceChildren(el('h2', '', 'Projects'),
    ...(lessonOn ? [el('p', 'hint', 'Exit the lesson first: it is using the open project.')] : [
      el('p', 'hint', 'Saved in this browser. Melodies and imported sounds are shared by all projects.'),
      row(state.pid, state.title, 'open now · ' + info(state), []),
      ...others,
      Object.assign(button('+ New project', '', newProject), { id: 'new' }),
      el('p', 'hint', 'Demo songs: complete 64-bar tracks, each opens as a new project.'),
      ...DEMOS.map((d, i) => Object.assign(button(d.title, '', () => loadDemo(d)), { id: 'demo-' + i })),
      el('p', 'hint', 'Or a new song made at random, following the rules of the lessons. Every click gives a different one.'),
      genStyle,
      Object.assign(button('Generate song', '', () => loadDemo(generateSong(Math.floor(Math.random() * 1e6), genStyle.value, id => byId[id]?.bars))), { id: 'generate' }),
    ]),
    button('Close', '', () => { projectsPanel.hidden = true; }));
}

$('#play').onclick = togglePlay;
$('#stop').onclick = () => stop(loopRange ? loopRange[0] : 0); // the section stays: × on the ruler removes it
$('#loop').onchange = () => playing && play(position());
$('#export').onclick = exportWav;
$('#save-file').onclick = saveFile;
$('#open-file').onclick = () => fileInput.click();
$('#share').onclick = shareLink;
$('#projects-open').onclick = () => { projectsPanel.hidden = false; settings.hidden = true; renderProjects(); };
markTitle();
$('#undo').onclick = undo;
$('#redo').onclick = redo;
const projectMenu = /** @type {HTMLDetailsElement} */ ($('#project-menu'));
projectMenu.querySelector('div').addEventListener('click', () => { projectMenu.open = false; });
document.addEventListener('pointerdown', e => { if (!projectMenu.contains(/** @type {Node} */ (e.target))) projectMenu.open = false; });
document.onkeydown = (/** @type {KeyboardEvent & { target: HTMLInputElement }} */ e) => {
  const typing = e.target.tagName === 'INPUT' && e.target.type === 'text'; // track names keep the browser's own undo
  if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') { e.preventDefault(); togglePlay(); }
  else if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (e.ctrlKey && e.code === 'KeyY' && !typing) { e.preventDefault(); redo(); }
};

// --- settings: sample packs on and off ---
const settings = el('aside', 'lesson settings');
settings.hidden = true;
document.body.append(settings);
function renderSettings() {
  const rows = [...Map.groupBy(window.PACKS ?? [], f => f.pack)].map(([pack, files]) => {
    const n = files.reduce((a, f) => a + f.ids.length, 0);
    const tempo = files.map(f => f.bpm ?? 'free tempo').join(' and ') + (files.some(f => f.bpm) ? ' BPM' : '');
    const box = Object.assign(el('input'), { type: 'checkbox', checked: !packsOff.has(pack) });
    box.onchange = () => togglePack(pack, box);
    const row = el('label', 'pack');
    row.append(box, el('b', '', pack), el('small', '', `${tempo} · ${n} samples` + (files[0].credit ? ` · ${files[0].credit}` : '')));
    return row;
  });
  settings.replaceChildren(el('h2', '', 'Settings'),
    el('p', 'hint', "Sample packs. Packs that are off are not loaded (faster startup) and leave the library. The app's own sounds are always there."),
    ...(rows.length ? rows : [el('p', 'hint', 'No packs: see tools/make-surge-pack.py.')]),
    button('Close', '', () => { settings.hidden = true; }));
}
async function togglePack(pack, box) {
  if (!box.checked) {
    const used = (window.PACKS ?? []).filter(f => f.pack === pack).flatMap(usedIds);
    const n = state.clips.filter(c => used.includes(c.sampleId)).length;
    if (n && !confirm(`The project uses ${n} blocks from "${pack}": they stay in the song and still play, but the pack leaves the library. Turn it off?`)) { box.checked = true; return; }
    packsOff.add(pack);
  } else packsOff.delete(pack);
  localStorage.setItem('glowbeat-packs-off', JSON.stringify([...packsOff]));
  document.body.classList.add('loading');
  await loadPacks(state.bpm).catch(e => { errors.push(e); showErrors(); });
  document.body.classList.remove('loading');
  renderLibrary();
}
$('#settings-open').onclick = () => { settings.hidden = !settings.hidden; projectsPanel.hidden = true; if (!settings.hidden) renderSettings(); };

// --- startup: never hang on one bad sample or a blocked IndexedDB; skip what fails and say so ---
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const errors = [];
const settle = ps => Promise.allSettled(ps).then(rs => rs.flatMap(r => r.status === 'fulfilled' ? [r.value] : (errors.push(r.reason), [])));
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('IndexedDB is not responding')), ms))]);
function showErrors() {
  if (!errors.length) return;
  console.error(...errors);
  $('.errors')?.remove();
  document.body.prepend(el('div', 'errors', `Warning: ${errors.length} items could not be loaded. First error: ${errors[0]?.message ?? errors[0]}`));
}
Promise.all([
  loadScript('sounds/instruments.js').catch(() => {}) // Surge instruments and drums, needed by melodies and some loops
    .then(() => settle([
      ...Object.entries(window.SAMPLED ?? {}).map(async ([name, notes]) => addSampled(name,
        Object.fromEntries(await Promise.all(Object.entries(notes).map(async ([root, data]) => [root, await ctx.decodeAudioData(b64(data))]))))),
      ...Object.entries(window.SAMPLED_HITS ?? {}).map(async ([name, data]) => addHit(name, await ctx.decodeAudioData(b64(data)))),
    ]))
    .then(() => { for (const s of addSurgeLoops()) byId[s.id] = s; })
    .then(() => Promise.all([renderSounds(ctx.sampleRate, state.bpm).then(b => Object.assign(buffers, b)), renderMelodies()])).catch(e => errors.push(e)),
  loadScript('vocals.js').catch(() => {}) // generated by tools/make-vocals.sh: the app also works without it
    .then(() => settle((window.VOCALS ?? []).map(v => decodeSample({ id: 'Vocal:' + v.name, name: v.name, bytes: b64(v.data) }, 'Vocal')))),
  loadScript('sounds/index.js').catch(() => {}) // the app also works without it
    .then(() => loadPacks(state.bpm)).catch(e => (errors.push(e), [])),
  timeout(idb('readonly', st => st.getAll()), 3000).catch(e => (errors.push(e), []))
    .then(recs => settle(recs.map(r => decodeSample({ bpm: 120, ...r }, 'Imported')))), // imports from before tempo support were 120
]).then(([, vocals, packs, user]) => {
  for (const s of [...vocals, ...packs, ...user]) byId[s.id] = s;
  for (const c of state.clips) if (!byId[c.sampleId] && byId[c.sampleId + '@120']) c.sampleId += '@120'; // pack ids from before tempo support
  state.clips = state.clips.filter(c => byId[c.sampleId]);
  renderLibrary(); renderClips();
  resetHistory();
  lessonRecover(); // lessons.js: a reload interrupted a lesson
}).catch(e => errors.push(e)).finally(() => {
  document.body.classList.remove('loading');
  showErrors();
}).then(openFromHash); // a share link

// Installable and offline on the published site (manifest + sw.js). Neither works from file://: the manifest
// would only log a CORS error there, so it is added here instead of in index.html.
if (location.protocol !== 'file:') {
  document.head.append(Object.assign(el('link'), { rel: 'manifest', href: 'manifest.webmanifest' }));
  navigator.serviceWorker?.register('sw.js').catch(e => console.warn('offline mode unavailable:', e));
}
