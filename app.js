const { TRACKS: MIN_TRACKS, BARS, overlapping, songBars, barsFor, bpmFromName, encodeWav } = Core;
const HEAD_W = 190, MAX_TRACKS = 32, MASTER = 0.7, BPMS = [90, 100, 120, 124, 128, 138, 140];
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

// --- audio graph ---
const ctx = new AudioContext();
const master = ctx.createGain(); master.gain.value = MASTER; master.connect(ctx.destination);
const meter = ctx.createAnalyser(); meter.fftSize = 512; meter.minDecibels = -85; meter.maxDecibels = -15; master.connect(meter);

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

// Four-bar rhythmic vocal fragments derived from the bundled, original TTS phrases.
// Rebuild at every tempo change so the repeats follow the sixteenth-note grid.
function renderStutterVocals() {
  /** @type {[string, number[]][]} */
  const phrases = [['Everybody', [0, 1, 2, 4, 6, 8, 9, 10, 12, 14]], ['Listen', [0, 2, 3, 6, 8, 10, 11, 14]]];
  for (const [name, pattern] of phrases) {
    const source = raws['Vocal:' + name];
    if (!source) continue;
    const id = 'Vocal:Stutter ' + name, sr = ctx.sampleRate, step = barSec() * sr / 16;
    const out = ctx.createBuffer(2, Math.round(4 * barSec() * sr), sr);
    for (let channel = 0; channel < 2; channel++) {
      const raw = source.raw.getChannelData(Math.min(channel, source.raw.numberOfChannels - 1)), data = out.getChannelData(channel);
      for (let bar = 0; bar < 4; bar++) for (const [k, pos] of pattern.entries()) {
        const start = Math.round((bar * 16 + pos) * step), count = Math.floor(step * (pos % 4 === 0 ? 1.65 : 0.65));
        const offset = source.start + Math.floor(((bar + Math.floor(k / 3)) % 3) * Math.min(sr * 0.12, (raw.length - source.start) / 5));
        const fade = Math.max(1, Math.round(sr * 0.003));
        for (let j = 0; j < count && start + j < data.length && offset + j < raw.length; j++)
          data[start + j] += raw[offset + j] * Math.min(1, j / fade, (count - j - 1) / fade) * 0.8;
      }
    }
    buffers[id] = out;
    byId[id] = { id, name: 'Stutter ' + name, cat: 'Vocal', bars: 4, bpm: null };
  }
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
const dropPreview = el('div', 'drop-preview');
const dropStatus = el('div', 'drop-status');
dropStatus.setAttribute('role', 'status');
dropStatus.setAttribute('aria-live', 'polite');
dropStatus.hidden = true;
document.body.append(dropStatus);
function clearDropPreview() {
  dropPreview.remove(); dropStatus.hidden = true;
  document.querySelectorAll('.drop-replaced, .lane.over').forEach(n => n.classList.remove('drop-replaced', 'over'));
}
function dropCandidate(track, bar) {
  if (!dragging) return null;
  const clip = dragging.clipId ? state.clips.find(c => c.id === dragging.clipId) : { sampleId: dragging.sampleId };
  if (!clip || !byId[clip.sampleId]) return null;
  return { ...clip, track, bar: Math.max(0, Math.min(BARS - lenOf(clip), bar)) };
}
function showDropPreview(track, bar) {
  const candidate = dropCandidate(track, bar);
  clearDropPreview();
  if (!candidate) return;
  hideClipDetails();
  const sample = byId[candidate.sampleId], hit = overlapping(state.clips, candidate, lenOf);
  dropPreview.dataset.cat = sample.cat;
  dropPreview.textContent = sample.name;
  Object.assign(dropPreview.style, { left: candidate.bar * BAR_W + 'px', width: lenOf(candidate) * BAR_W - 2 + 'px' });
  lanes[track].classList.add('over');
  lanes[track].append(dropPreview);
  const ids = new Set(hit.map(c => String(c.id)));
  lanes[track].querySelectorAll('.clip').forEach(n => n.classList.toggle('drop-replaced', ids.has(/** @type {HTMLElement} */ (n).dataset.id)));
  const status = `${sample.name} · ${state.names[track]} · Bars ${candidate.bar + 1}–${candidate.bar + lenOf(candidate)} · ${lenOf(candidate)} bars · Replaces ${hit.length} ${hit.length === 1 ? 'clip' : 'clips'}`;
  if (dropStatus.textContent !== status) dropStatus.textContent = status;
  dropStatus.hidden = false;
}
window.addEventListener('dragend', () => { clearDropPreview(); dragging = null; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { clearDropPreview(); dragging = null; } });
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
window.ondragover = e => {
  e.preventDefault(); // a file dropped elsewhere must not navigate away
  if (!(/** @type {Element} */ (e.target)).closest('.lane.track-row')) clearDropPreview();
};
window.ondrop = e => { e.preventDefault(); clearDropPreview(); dragging = null; };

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
    renderStutterVocals();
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
loopBand.append(Object.assign(el('button', 'loop-close', '×'), { title: 'Stop repeating this section', onpointerdown: e => e.stopPropagation(), onclick: () => setLoop(null) }));
const loopHandles = ['start', 'end'].map(edge => {
  const handle = el('button', 'loop-handle ' + edge);
  handle.type = 'button'; handle.setAttribute('role', 'slider');
  handle.title = `Loop ${edge}: drag or use arrow keys`;
  handle.setAttribute('aria-label', `Loop ${edge} boundary`);
  handle.onkeydown = e => {
    if (!loopRange || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const [a, b] = loopRange, min = edge === 'start' ? 0 : a + 1, max = edge === 'start' ? b - 1 : BARS;
    const value = e.key === 'Home' ? min : e.key === 'End' ? max : (edge === 'start' ? a : b) + (e.key === 'ArrowRight' ? 1 : -1);
    setLoop(edge === 'start' ? [Math.max(min, Math.min(max, value)), b] : [a, Math.max(min, Math.min(max, value))]);
  };
  handle.onpointerdown = e => {
    if (e.button || !loopRange) return;
    e.preventDefault(); e.stopPropagation();
    const original = [...loopRange];
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = move => {
      const bar = Math.round((move.clientX - ruler.getBoundingClientRect().left) / BAR_W);
      const [a, b] = loopRange;
      setLoop(edge === 'start' ? [Math.max(0, Math.min(b - 1, bar)), b] : [a, Math.min(BARS, Math.max(a + 1, bar))], false);
    };
    const finish = cancel => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      if (cancel) setLoop(original, false);
      if (playing) play(loopRange[0]);
    };
    handle.onpointerup = up => { up.stopPropagation(); finish(false); };
    handle.onpointercancel = () => finish(true);
  };
  loopBand.append(handle);
  return handle;
});
function renderRuler() {
  const every = BAR_W < 16 ? 8 : BAR_W < 30 ? 4 : 1; // fewer numbers when zoomed out
  ruler.replaceChildren(loopBand, ...Array.from({ length: BARS }, (_, b) => b).filter(b => b % every === 0)
    .map(b => Object.assign(el('span', b % 8 === 0 ? 'phrase' : b % 4 === 0 ? 'half-phrase' : '', b + 1), { style: `left:${b * BAR_W}px` })));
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
  if (loopRange) {
    const [a, b] = loopRange, width = (b - a) * BAR_W;
    Object.assign(loopBand.style, { left: a * BAR_W + 'px', width: width + 'px' });
    loopBand.classList.toggle('compact', width < 50);
    loopHandles.forEach((handle, i) => {
      handle.setAttribute('aria-valuemin', String(i ? a + 1 : 0));
      handle.setAttribute('aria-valuemax', String(i ? BARS : b - 1));
      handle.setAttribute('aria-valuenow', String(i ? b : a));
      handle.setAttribute('aria-valuetext', i ? `End of bar ${b}` : `Start of bar ${a + 1}`);
    });
  }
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

// Selection is a listening/editing aid and stays out of project snapshots.
let selectedTrack = -1;
function selectTrack(t) { selectedTrack = t; markTrackStates(); }
function markTrackStates() {
  const heads = grid.querySelectorAll('.head.track-row');
  heads.forEach((node, t) => {
    const head = /** @type {HTMLElement} */ (node), lane = lanes[t];
    const f = state.fx[t], effects = !!(f.rev || f.del || f.sc || f.robot || f.cut.length);
    const selected = selectedTrack === t, editing = curveTrack === t;
    const status = [selected ? 'Selected' : '', state.mute[t] ? 'Muted' : '', soloed.has(t) ? 'Solo' : '', soloed.size && !soloed.has(t) ? 'Excluded by solo' : '', effects ? 'Effects active' : 'Effects off', editing ? 'Editing filter' : ''].filter(Boolean).join(' · ');
    for (const row of [head, lane]) {
      row.classList.toggle('track-selected', selected);
      row.classList.toggle('track-muted', !!state.mute[t]);
      row.classList.toggle('track-editing', editing);
      row.classList.toggle('track-excluded', !!soloed.size && !soloed.has(t));
      row.setAttribute('aria-label', `${state.names[t]} · ${status}`);
    }
    head.title = `${state.names[t]} · ${status}`;
    head.querySelector('.track-marker').textContent = `${selected ? '▸' : ''}${editing ? '✎' : ''}`;
    head.querySelector('.track-description').textContent = status;
    const mute = head.querySelector('.mute'), solo = head.querySelector('.solo'), fx = head.querySelector('.fxbtn');
    mute.setAttribute('aria-pressed', String(!!state.mute[t]));
    mute.setAttribute('aria-label', `Mute ${state.names[t]}`);
    solo.setAttribute('aria-pressed', String(soloed.has(t)));
    solo.setAttribute('aria-label', `Solo ${state.names[t]}`);
    fx.classList.toggle('on', effects);
    fx.setAttribute('aria-label', `Effects for ${state.names[t]}, ${effects ? 'active' : 'off'}`);
    head.querySelector('.tname').setAttribute('aria-label', `Track name, ${state.names[t]}`);
  });
}
function renderTracks() {
  grid.querySelectorAll('.track-row, .add-head, .add-lane').forEach(n => n.remove());
  lanes = []; fxBtns = [];
  state.names.forEach((name, t) => {
    const nameIn = Object.assign(el('input', 'tname'), { value: name, title: 'Track name', maxLength: 20 });
    nameIn.onchange = () => { state.names[t] = nameIn.value.trim() || `Track ${t + 1}`; nameIn.value = state.names[t]; markTrackStates(); save(); };
    const vol = Object.assign(el('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: state.vol[t], title: 'Volume' });
    vol.oninput = () => { state.vol[t] = +vol.value; applyGain(t); save(); };
    const mute = button('M', 'Mute', () => { state.mute[t] = !state.mute[t]; mute.classList.toggle('muted', state.mute[t]); applyGain(t); markTrackStates(); save(); });
    mute.className = 'mute';
    mute.classList.toggle('muted', !!state.mute[t]);
    const solo = button('S', 'Solo: hear only this track (S on several tracks to hear them together)', () => {
      soloed.has(t) ? soloed.delete(t) : soloed.add(t);
      solo.classList.toggle('on', soloed.has(t));
      state.fx.forEach((_, i) => applyGain(i));
      markTrackStates();
    });
    solo.className = soloed.has(t) ? 'solo on' : 'solo';
    const fxb = button('FX', 'Effects: reverb, delay, sidechain', () => openFx(t, fxb));
    fxb.className = 'fxbtn';
    fxBtns.push(fxb);
    // two rows keep the column narrow: name (and ×) on top, controls below
    const top = el('div', 'hrow'), controls = el('div', 'hrow');
    const marker = el('span', 'track-marker'); marker.setAttribute('aria-hidden', 'true');
    const description = el('span', 'track-description'); description.id = `track-description-${t}`;
    top.append(marker, nameIn, description);
    for (const control of [nameIn, vol, mute, solo, fxb]) control.setAttribute('aria-describedby', description.id);
    if (state.names.length > MIN_TRACKS) top.append(Object.assign(button('×', 'Delete track', () => removeTrack(t)), { className: 'deltrack' }));
    controls.append(vol, mute, solo, fxb);
    const head = el('div', 'head track-row');
    head.append(top, controls);
    head.setAttribute('role', 'group');
    head.onpointerdown = () => selectTrack(t);
    head.addEventListener('focusin', () => selectTrack(t));

    const lane = el('div', 'lane track-row');
    lane.setAttribute('role', 'group');
    lane.onpointerdown = () => selectTrack(t);
    lane.addEventListener('focusin', () => selectTrack(t));
    lane.ondragover = e => { e.preventDefault(); if (dragging) { e.dataTransfer.dropEffect = dragging.clipId ? 'move' : 'copy'; showDropPreview(t, barAt(e, lane) - dragging.grab); } };
    lane.ondragleave = e => { if (!e.relatedTarget || !lane.contains(/** @type {Node} */ (e.relatedTarget))) clearDropPreview(); };
    lane.ondrop = e => { e.preventDefault(); clearDropPreview(); if (dragging) place(t, barAt(e, lane) - dragging.grab); dragging = null; };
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
  selectedTrack = -1;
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
  selectedTrack = selectedTrack === t ? -1 : selectedTrack > t ? selectedTrack - 1 : selectedTrack;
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
fxPanel.setAttribute('role', 'dialog');
fxPanel.onkeydown = e => {
  if (e.key === 'Escape') { e.stopPropagation(); fxPanel.hidden = true; fxBtns[selectedTrack]?.focus(); }
};
function markFx() { markTrackStates(); }
function openFx(t, btn) {
  selectTrack(t);
  const f = state.fx[t], r = btn.getBoundingClientRect();
  fxPanel.setAttribute('aria-label', `Effects for ${state.names[t]}`);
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
  fxPanel.querySelector('input').focus();
}
// --- filter curve: edited on one track at a time, drawn over its lane; the other tracks show theirs faintly ---
let curveTrack = -1;
const curveBar = el('div', 'curvebar');
curveBar.hidden = true;
document.body.append(curveBar);
function editCurve(t) {
  curveTrack = t;
  selectedTrack = t;
  curveBar.replaceChildren(el('span', '', `Filter curve · ${state.names[t]}: click to add a point, drag to move it, right click to delete it`),
    button('Clear', 'Remove the curve: the filter stays open', () => setCut(t, [])),
    Object.assign(button('Done', '', endCurve), { id: 'curve-done' }));
  curveBar.hidden = false;
  renderCurves();
  $('#curve-done').focus();
}
function endCurve() { const t = curveTrack; curveTrack = -1; curveBar.hidden = true; renderCurves(); fxBtns[t]?.focus(); }
function setCut(t, pts) { state.fx[t] = { ...state.fx[t], cut: pts }; markFx(); renderCurves(); changed(); }
function renderCurves() {
  if (curveTrack >= lanes.length) { curveTrack = -1; curveBar.hidden = true; }
  markTrackStates();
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
  const moved = dropCandidate(track, bar);
  if (!moved) return;
  if (!dragging.clipId) moved.id = nextId++;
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

// Clip details are shared by hover, keyboard focus and touch.
const clipDetails = el('div', 'clip-details');
clipDetails.id = 'clip-details'; clipDetails.setAttribute('role', 'tooltip');
clipDetails.hidden = true;
document.body.append(clipDetails);
function hideClipDetails() { clipDetails.hidden = true; }
function showClipDetails(c, node) {
  const sample = byId[c.sampleId], bars = lenOf(c), seconds = bars * barSec();
  clipDetails.replaceChildren(el('strong', '', sample.name),
    el('span', '', `${bars} ${bars === 1 ? 'bar' : 'bars'} · ${seconds.toFixed(2)} s · Pitch ${semitones(c.pitch) || '0'} semitones`));
  clipDetails.dataset.clip = String(c.id);
  clipDetails.hidden = false;
  const rect = node.getBoundingClientRect();
  clipDetails.style.left = Math.max(8, Math.min(Math.max(rect.left, arranger.getBoundingClientRect().left + HEAD_W), innerWidth - clipDetails.offsetWidth - 8)) + 'px';
  clipDetails.style.top = Math.max(8, rect.top - clipDetails.offsetHeight - 8) + 'px';
}
// Show one label per continuous run, including when its beginning is off screen.
function updateClipLabels() {
  const left = arranger.scrollLeft, right = left + arranger.clientWidth - HEAD_W;
  const shown = new Set();
  for (const node of arranger.querySelectorAll('.clip')) {
    const n = /** @type {HTMLElement} */ (node), start = +n.dataset.bar * BAR_W, end = +n.dataset.end * BAR_W;
    const visible = end > left && start < right;
    const key = n.dataset.run;
    const label = visible && !shown.has(key);
    n.classList.toggle('rep', !label);
    if (label) shown.add(key);
    /** @type {HTMLElement} */ (n.firstElementChild).style.left = Math.max(7, left - start + 7) + 'px';
  }
}
arranger.addEventListener('scroll', () => { hideClipDetails(); updateClipLabels(); });
window.addEventListener('resize', () => { hideClipDetails(); updateClipLabels(); });
document.addEventListener('pointerdown', e => {
  if (!(/** @type {HTMLElement} */ (e.target)).closest('.clip')) hideClipDetails();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideClipDetails(); });

function renderClips() {
  clearDropPreview();
  hideClipDetails();
  emptyHint.hidden = state.clips.length > 0;
  document.querySelectorAll('.clip').forEach(n => n.remove());
  const runs = new Map();
  for (const c of [...state.clips].sort((a, b) => a.bar - b.bar)) {
    const s = byId[c.sampleId], n = el('div', 'clip');
    n.append(el('span', 'clip-label', `${s.name} ${semitones(c.pitch)}`.trim()));
    const key = `${c.track}|${c.sampleId}|${c.pitch ?? 0}|`;
    const run = runs.get(key + c.bar) ?? String(c.id);
    runs.set(key + (c.bar + s.bars), run);
    Object.assign(n.dataset, { id: String(c.id), cat: s.cat, bar: String(c.bar), end: String(c.bar + s.bars), run });
    n.draggable = true; n.tabIndex = 0;
    n.setAttribute('aria-label', `${s.name}, ${s.bars} bars, pitch ${semitones(c.pitch) || '0'} semitones`);
    n.setAttribute('aria-describedby', clipDetails.id);
    n.title = (pitchable(s) ? 'Click: pitch and speed · ' : '') + 'Drag to move · double-click: duplicate after · right-click: delete';
    n.onpointerenter = e => { if (e.pointerType !== 'touch') showClipDetails(c, n); };
    n.onpointerleave = e => { if (e.pointerType !== 'touch' && document.activeElement !== n) hideClipDetails(); };
    n.onfocus = () => showClipDetails(c, n);
    n.onblur = hideClipDetails;
    let touchDetails = false;
    n.onpointerdown = e => { touchDetails = e.pointerType === 'touch' && (clipDetails.hidden || clipDetails.dataset.clip !== String(c.id)); };
    n.onpointerup = e => { if (e.pointerType === 'touch') showClipDetails(c, n); };
    if (pitchable(s)) n.onclick = () => { if (touchDetails) return; clearTimeout(clipClick); clipClick = setTimeout(() => { hideClipDetails(); openClip(c.id, n); }, 250); }; // a double click duplicates instead
    n.style.left = c.bar * BAR_W + 'px'; n.style.width = s.bars * BAR_W - 2 + 'px';
    n.ondragstart = e => { hideClipDetails(); e.dataTransfer.setData('text/plain', ''); dragging = { clipId: c.id, grab: barAt(e, n) }; };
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
  updateClipLabels();
  const energy = Array(BARS).fill(0);
  for (const c of state.clips) for (let b = c.bar; b < c.bar + lenOf(c); b++) energy[b]++;
  energyLane.replaceChildren(...energy.map((e, b) => Object.assign(el('div', 'e'), { style: `left:${b * BAR_W}px;height:${Math.min(100, 100 * e / MIN_TRACKS)}%` })));
}

// Keep a playing playhead in view, page by page (also jumps back when the loop restarts).
// x: playhead offset from the start of the grid, head: width of the sticky column covering the left edge.
function followPlayhead(scroller, x, head) {
  const left = scroller.scrollLeft, visible = scroller.clientWidth - head;
  if (x < left || x > left + visible - 40) scroller.scrollLeft = Math.max(0, x - 40);
}
const levels = new Float32Array(meter.fftSize), bins = new Uint8Array(meter.frequencyBinCount);
const playhead = $('#playhead'), posLabel = $('#pos'), meterBar = $('#meter i'), leds = [...document.querySelectorAll('.beats i')];
const spectrum = /** @type {HTMLCanvasElement} */ ($('#spectrum')), sctx = spectrum.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const spectrumToggle = $('#spectrum-toggle');
let spectrumCollapsed = localStorage.getItem('glowbeat-spectrum-collapsed') === '1';
function updateSpectrum() {
  spectrum.hidden = spectrumCollapsed;
  spectrumToggle.textContent = spectrumCollapsed ? 'Show spectrum' : 'Hide spectrum';
  spectrumToggle.setAttribute('aria-expanded', String(!spectrumCollapsed));
  sctx.clearRect(0, 0, spectrum.width, spectrum.height);
  spectrum.title = reducedMotion.matches ? 'Spectrum paused for reduced motion' : 'Spectrum';
  if (reducedMotion.matches && !spectrumCollapsed) {
    sctx.fillStyle = '#b7bbd0'; sctx.font = '18px system-ui';
    sctx.fillText('Spectrum paused · reduced motion', 12, 38);
  }
}
spectrumToggle.onclick = () => {
  spectrumCollapsed = !spectrumCollapsed;
  localStorage.setItem('glowbeat-spectrum-collapsed', spectrumCollapsed ? '1' : '0');
  updateSpectrum();
};
reducedMotion.addEventListener('change', updateSpectrum);
updateSpectrum();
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
  style.setProperty('--pulse', playing && !reducedMotion.matches ? ((1 - pos * 4 % 1) ** 3).toFixed(3) : '0');
  style.setProperty('--bar', playing && !reducedMotion.matches ? ((1 - phase) ** 6).toFixed(3) : '0');
  style.setProperty('--phase', reducedMotion.matches ? '0' : phase.toFixed(3));
  const b = playing && !reducedMotion.matches ? Math.floor(phase * 4) : -1;
  if (b !== beat) { beat = b; leds.forEach((l, i) => l.classList.toggle('on', i === b)); }
  meter.getFloatTimeDomainData(levels);
  let peak = 0; for (const x of levels) peak = Math.max(peak, Math.abs(x));
  meterBar.style.height = Math.min(100, peak * 100) + '%';
  if (!spectrumCollapsed && !reducedMotion.matches) drawSpectrum();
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

initProjects();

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
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(e.target.tagName) && !e.target.isContentEditable) { e.preventDefault(); togglePlay(); }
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
  loadScript('sounds/instruments.js').catch(() => {})
    .then(() => loadScript('sounds/studio-instruments.js').catch(() => {})) // Surge instruments and drums, needed by melodies and some loops
    .then(() => settle([
      ...Object.entries(window.SAMPLED ?? {}).map(async ([name, notes]) => addSampled(name,
        Object.fromEntries(await Promise.all(Object.entries(notes).map(async ([root, data]) => [root, await ctx.decodeAudioData(b64(data))]))))),
      ...Object.entries(window.SAMPLED_HITS ?? {}).map(async ([name, data]) => addHit(name, await ctx.decodeAudioData(b64(data)))),
    ]))
    .then(() => { for (const s of [...addSurgeLoops(), ...addStudioLoops()]) byId[s.id] = s; })
    .then(() => Promise.all([renderSounds(ctx.sampleRate, state.bpm).then(b => Object.assign(buffers, b)), renderMelodies()])).catch(e => errors.push(e)),
  loadScript('vocals.js').catch(() => {}) // generated by tools/make-vocals.sh: the app also works without it
    .then(() => settle((window.VOCALS ?? []).map(v => decodeSample({ id: 'Vocal:' + v.name, name: v.name, bytes: b64(v.data) }, 'Vocal')))),
  loadScript('sounds/index.js').catch(() => {}) // the app also works without it
    .then(() => loadPacks(state.bpm)).catch(e => (errors.push(e), [])),
  timeout(idb('readonly', st => st.getAll()), 3000).catch(e => (errors.push(e), []))
    .then(recs => settle(recs.map(r => decodeSample({ bpm: 120, ...r }, 'Imported')))), // imports from before tempo support were 120
]).then(([, vocals, packs, user]) => {
  for (const s of [...vocals, ...packs, ...user]) byId[s.id] = s;
  renderStutterVocals();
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
