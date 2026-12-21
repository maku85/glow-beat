// Piano roll: write a melody note by note. Melodies are saved as notes in state.melodies and
// rendered at the project tempo (renderMelodies in app.js). Uses app.js globals: loaded after it.
const ROW = 18, LOW = 45, HIGH = 81; // range A2..A5
let CELL = +(localStorage.getItem('glowbeat-roll-zoom') ?? 22); // px per 16th note: the zoom
const MINOR_NOTES = [9, 11, 0, 2, 4, 5, 7];
const SCALE = new Set(MINOR_NOTES); // A natural minor, as pitch classes
// notes are kept in A minor and sound in the project's key (state.key): the labels show what you hear
const noteName = m => spell(m + state.key, state.key) + (Math.floor((m + state.key) / 12) - 1);
const inScale = m => SCALE.has(m % 12);

const roll = el('div', 'roll');
roll.hidden = true;
roll.innerHTML = `<div class="roll-box">
  <div class="roll-bar">
    <input id="r-name" title="Melody name">
    <select id="r-inst" title="Instrument"></select>
    <select id="r-bars" title="Length">${[1, 2, 4, 8].map(b => `<option value="${b}">${b} bar${b > 1 ? 's' : ''}</option>`).join('')}</select>
    <label><input type="checkbox" id="r-scale" checked> Scale notes only</label>
    <label><input type="checkbox" id="r-chords" checked> Chords</label>
    <span class="rzoom" title="Zoom"><button id="r-zoom-out">−</button><button id="r-zoom-in">+</button><button id="r-zoom-fit">Fit</button></span>
    <button id="r-fit" hidden>Fit to chords</button>
    <button id="r-play">▶ Listen</button>
    <button id="r-midi" title="Play a MIDI keyboard: each note goes at the cursor, keys held together make a chord"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v10h2V4m6 0v10h2V4M9 14v6m6-6v6"/></svg><span>MIDI</span></button>
    <span id="r-midi-box" hidden><select id="r-step" title="Length of each note played on the keyboard">
      <option value="1">1/16</option><option value="2" selected>1/8</option><option value="4">1/4</option><option value="8">1/2</option></select></span>
    <span id="r-midi-status" class="hint"></span>
    <span class="spacer"></span>
    <span class="rend"><button id="r-save">Save</button><button id="r-close">Close</button></span>
  </div>
  <div class="roll-scroll"><div class="roll-inner">
    <div class="roll-corner"></div><div class="roll-head"></div>
    <div class="roll-keys"></div><div class="roll-grid"><div class="roll-playhead"></div><div class="roll-cursor" hidden></div></div>
  </div></div>
  <p class="hint">Click: add a note · drag right: make it longer · click or right click a note: delete it · space: listen ·
    <span class="hl-sample">◆ Chord root · ○ Other chord tone</span> · <span class="out-sample">! Out of scale (striped)</span> ·
    MIDI keyboard: notes go at the orange cursor, ←/→ or a click on a bar moves it</p></div>`;
document.body.append(roll);
roll.onpointerdown = e => { if (e.target === roll) closeRoll(); }; // click on the backdrop
const rq = s => roll.querySelector(s);
const rgrid = rq('.roll-grid');

let mel = null, saved = '', resizing = null, rollSrc = /** @type {AudioBufferSourceNode | null} */ (null), rollStart = 0, renderToken = 0;

const rows = () => {
  const r = [];
  for (let m = HIGH; m >= LOW; m--) if (!rq('#r-scale').checked || inScale(m) || mel.notes.some(n => n.midi === m)) r.push(m);
  return r;
};
const box = (cls, step, len, row) => Object.assign(el('div', cls), { style: `left:${step * CELL}px;width:${len * CELL - 1}px;top:${row * ROW}px` });

// Chord roots come from the progression, including when a chord is voiced in inversion.
function harmonicRole(midi, bar) {
  if (!inScale(midi)) return 'out';
  const degree = PROGRESSIONS[state.prog][bar % 4];
  if (midi % 12 === MINOR_NOTES[degree]) return 'root';
  return CHORDS[bar % 4].some(c => c % 12 === midi % 12) ? 'chord-tone' : 'scale-tone';
}
const harmonicNames = { root: 'Chord root', 'chord-tone': 'Other chord tone', out: 'Out of scale', 'scale-tone': 'Scale note' };
function draw() {
  const rs = rows();
  roll.style.setProperty('--cell', CELL + 'px');
  rgrid.style.width = mel.bars * 16 * CELL + 'px';
  rgrid.style.height = rs.length * ROW + 'px';
  rq('.roll-keys').replaceChildren(...rs.map(m => el('div', 'key' + (m % 12 === 9 ? ' tonic' : '') + (inScale(m) ? '' : ' off'), noteName(m))));
  rq('.roll-head').replaceChildren(...Array.from({ length: mel.bars }, (_, b) => el('div', 'chord', `${b + 1} · ${CHORD_NAMES[b % 4]}`)));
  rgrid.querySelectorAll('.hl, .n').forEach(x => x.remove());
  const chords = rq('#r-chords').checked;
  if (chords) for (let b = 0; b < mel.bars; b++) rs.forEach((m, r) => {
    const role = harmonicRole(m, b);
    if (role !== 'root' && role !== 'chord-tone') return;
    const highlight = box('hl ' + role, b * 16, 16, r);
    highlight.setAttribute('aria-hidden', 'true');
    highlight.append(el('span', 'harmonic-marker', role === 'root' ? '◆' : '○'));
    rgrid.append(highlight);
  });
  for (const n of mel.notes) {
    // Classify held notes by the chord at their onset.
    const role = harmonicRole(n.midi, Math.floor(n.step / 16));
    const displayRole = role === 'out' || chords ? role : 'scale-tone';
    const node = box('n ' + displayRole, n.step, n.len, rs.indexOf(n.midi));
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', `${noteName(n.midi)} · ${harmonicNames[displayRole]} · Bar ${Math.floor(n.step / 16) + 1} · ${n.len}/16`);
    const marker = el('span', 'harmonic-marker', displayRole === 'root' ? '◆' : displayRole === 'chord-tone' ? '○' : displayRole === 'out' ? '!' : '');
    marker.setAttribute('aria-hidden', 'true');
    node.append(marker);
    rgrid.append(node);
  }
  rq('.roll-cursor').style.left = stepAt * CELL + 'px';
  const from = mel.prog ?? 0, fit = rq('#r-fit'); // demo melodies and older ones: written over Am-F-C-G
  fit.hidden = from === state.prog || !mel.notes.length;
  fit.title = `Written over ${PROGRESSIONS[from].map(d => chordName(d, state.key)).join(' ')}: move the notes onto this project's chords. Chord tones stay chord tones.`;
}
// prog: the progression a melody's notes are written over. Set when it is created or fitted, not by hand edits.
function fitChords() {
  const notes = /** @type {{ step: number, len: number, midi: number }[]} */ (mel.notes);
  const fitted = fitNotes(notes, mel.prog ?? 0, state.prog).map(n => ({ ...n, midi: n.midi > HIGH ? n.midi - 12 : n.midi < LOW ? n.midi + 12 : n.midi }))
    .sort((a, b) => a.step - b.step);
  mel.notes = fitted.filter((n, i) => !fitted.slice(0, i).some(o => o.midi === n.midi && o.step + o.len > n.step)); // same pitch can't overlap
  mel.prog = state.prog;
  edited();
}

function edited() { draw(); if (rollSrc) rollPlay(); }

function cellAt(e) {
  const r = rgrid.getBoundingClientRect(), rs = rows();
  return { midi: rs[Math.floor((e.clientY - r.top) / ROW)], step: Math.max(0, Math.min(mel.bars * 16 - 1, Math.floor((e.clientX - r.left) / CELL))) };
}

rgrid.oncontextmenu = e => e.preventDefault();
rgrid.onpointerdown = e => {
  const { midi, step } = cellAt(e);
  if (midi === undefined) return;
  const hit = mel.notes.find(n => n.midi === midi && step >= n.step && step < n.step + n.len);
  if (hit) { mel.notes = mel.notes.filter(n => n !== hit); return edited(); }
  if (e.button !== 0) return; // right click only deletes, as in the arranger
  resizing = { step, len: 1, midi };
  mel.notes.push(resizing);
  rgrid.setPointerCapture(e.pointerId);
  ctx.resume(); playNote(ctx, master, mel.inst, midi, 0.3);
  draw();
};
rgrid.onpointermove = e => {
  if (!resizing) return;
  resizing.len = Math.max(1, cellAt(e).step - resizing.step + 1);
  draw();
};
rgrid.onpointerup = () => {
  if (!resizing) return;
  const n = resizing;
  resizing = null;
  // same pitch can't overlap: the new note wins
  mel.notes = mel.notes.filter(o => o === n || o.midi !== n.midi || o.step + o.len <= n.step || o.step >= n.step + n.len);
  edited();
};

// --- preview: the melody (and chords) rendered and looped ---
async function rollPlay() {
  const token = ++renderToken;
  const buf = await renderMelody(mel, ctx.sampleRate, state.bpm, rq('#r-chords').checked);
  if (token !== renderToken) return; // a newer edit already started another render
  const offset = rollSrc ? (ctx.currentTime - rollStart) % buf.duration : 0;
  rollSrc?.stop();
  ctx.resume();
  rollSrc = ctx.createBufferSource();
  rollSrc.buffer = buf; rollSrc.loop = true; rollSrc.connect(master);
  rollSrc.start(0, offset);
  rollStart = ctx.currentTime - offset;
  rq('#r-play').textContent = '■ Stop';
}
function rollStop() {
  renderToken++;
  rollSrc?.stop(); rollSrc = null;
  rq('#r-play').textContent = '▶ Listen';
}
(function rollTick() {
  const ph = rq('.roll-playhead');
  ph.hidden = !rollSrc;
  if (rollSrc) {
    const x = ((ctx.currentTime - rollStart) % rollSrc.buffer.duration) / barSec() * 16 * CELL;
    ph.style.left = x + 'px';
    followPlayhead(rq('.roll-scroll'), x, 60);
  }
  requestAnimationFrame(rollTick);
})();

// --- open / save / close ---
function openRoll(m) {
  stop(position());
  mel = m ? structuredClone(m) : { id: null, name: `Melody ${state.melodies.length + 1}`, inst: 'Supersaw', bars: 4, notes: [], prog: state.prog };
  saved = JSON.stringify(mel);
  stepAt = Math.min(mel.bars * 16, Math.max(0, ...mel.notes.map(n => n.step + n.len))); held.clear(); // MIDI input goes on after the last note
  const opt = i => Object.assign(el('option', '', i), { value: i });
  const surge = Object.assign(el('optgroup'), { label: 'Surge XT' });
  surge.append(...INSTRUMENTS.filter(i => window.SAMPLED?.[i]).map(opt));
  rq('#r-inst').replaceChildren(...INSTRUMENTS.filter(i => !window.SAMPLED?.[i]).map(opt), ...surge.children.length ? [surge] : []);
  rq('#r-name').value = mel.name; rq('#r-inst').value = mel.inst; rq('#r-bars').value = mel.bars;
  roll.hidden = false;
  draw();
}

function closeRoll(force) {
  mel.name = rq('#r-name').value;
  if (!force && JSON.stringify(mel) !== saved && !confirm('Close without saving your changes?')) return;
  rollStop();
  roll.hidden = true;
}

async function saveRoll() {
  if (!mel.notes.length) return alert('Add at least one note.');
  mel.name = rq('#r-name').value.trim() || 'Melody';
  delete mel.gen; // edited: the user's now, no longer removed with its generated song (pruneWritten)
  const i = state.melodies.findIndex(x => x.id === mel.id);
  if (i < 0) { mel.id = Date.now(); state.melodies.push(mel); } else state.melodies[i] = mel;
  await renderMelodies([mel]);
  renderLibrary(); changed();
  closeRoll(true);
}

rq('#r-inst').onchange = e => { mel.inst = e.target.value; edited(); };
rq('#r-bars').onchange = e => {
  mel.bars = +e.target.value;
  const end = mel.bars * 16;
  mel.notes = mel.notes.filter(n => n.step < end).map(n => ({ ...n, len: Math.min(n.len, end - n.step) }));
  edited();
};
function rollZoom(cell) {
  const scroll = rq('.roll-scroll'), step = scroll.scrollLeft / CELL; // keep the same 16th at the left edge
  CELL = Math.max(6, Math.min(60, Math.round(cell)));
  localStorage.setItem('glowbeat-roll-zoom', String(CELL));
  draw();
  scroll.scrollLeft = step * CELL;
}
rq('#r-zoom-in').onclick = () => rollZoom(CELL * 1.25);
rq('#r-zoom-out').onclick = () => rollZoom(CELL / 1.25);
rq('#r-zoom-fit').onclick = () => rollZoom(Math.floor((rq('.roll-scroll').clientWidth - 60) / (mel.bars * 16)));
rq('#r-scale').onchange = draw;
rq('#r-chords').onchange = edited;
rq('#r-play').onclick = () => rollSrc ? rollStop() : rollPlay();
rq('#r-fit').onclick = fitChords;

// --- MIDI keyboard (Chrome, Edge, Firefox): step entry. A key adds a note at the cursor (and plays it), keys held
// together make a chord, and when all are released the cursor moves on by the step length. ---
let stepAt = 0, chordAt = 0; // the cursor, and where the chord being played starts (16ths)
const held = new Set();
const stepLen = () => +rq('#r-step').value;
rq('#r-midi').onclick = async () => {
  const status = rq('#r-midi-status');
  ctx.resume(); // MIDI notes are not user gestures: the click unlocks the audio
  if (!navigator.requestMIDIAccess) { status.textContent = 'MIDI keyboards work in Chrome, Edge and Firefox'; return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const connect = () => {
      const inputs = [...access.inputs.values()];
      inputs.forEach(i => { i.onmidimessage = e => e.data && midiMessage(e.data); });
      status.textContent = inputs.length ? inputs.map(i => i.name).join(', ') : 'No MIDI keyboard found: connect one';
      rq('#r-midi-box').hidden = rq('.roll-cursor').hidden = !inputs.length;
    };
    access.onstatechange = connect;
    connect();
  } catch { status.textContent = 'MIDI access was not allowed'; }
};
/** @param {ArrayLike<number>} data */
function midiMessage(data) {
  const [status, note, velocity] = [data[0], data[1], data[2]];
  if (roll.hidden || !mel) return;
  const type = status & 0xf0, end = mel.bars * 16;
  if (type === 0x90 && velocity > 0) {
    let m = note - state.key; // notes are kept in A minor: this one sounds as played
    while (m > HIGH) m -= 12;
    while (m < LOW) m += 12;
    playNote(ctx, master, mel.inst, m, 0.4);
    if (stepAt >= end) return;
    if (!held.size) chordAt = stepAt;
    held.add(note);
    const n = { midi: m, step: chordAt, len: Math.min(stepLen(), end - chordAt) };
    mel.notes = mel.notes.filter(o => o.midi !== m || o.step + o.len <= n.step || o.step >= n.step + n.len).concat(n); // same pitch can't overlap
    edited();
  } else if ((type === 0x80 || type === 0x90) && held.delete(note) && !held.size) {
    stepAt = Math.min(end, chordAt + stepLen());
    draw();
  }
}
const moveCursor = step => { stepAt = Math.max(0, Math.min(mel.bars * 16, step)); held.clear(); draw(); };
rq('.roll-head').onclick = e => moveCursor(Math.floor((e.clientX - rgrid.getBoundingClientRect().left) / (16 * CELL)) * 16);
rq('#r-save').onclick = saveRoll;
rq('#r-close').onclick = () => closeRoll();
$('#roll-open').onclick = () => openRoll();

const mainKeys = /** @type {(e: KeyboardEvent) => void} */ (document.onkeydown);
document.onkeydown = (/** @type {KeyboardEvent & { target: HTMLElement }} */ e) => {
  if (roll.hidden) return mainKeys(e);
  if (e.code === 'Escape') closeRoll();
  if (['ArrowLeft', 'ArrowRight'].includes(e.code) && !['INPUT', 'SELECT'].includes(e.target.tagName)) { e.preventDefault(); moveCursor(stepAt + (e.code === 'ArrowLeft' ? -1 : 1) * stepLen()); }
  if (e.code === 'Space' && !['INPUT', 'SELECT'].includes(e.target.tagName)) { e.preventDefault(); rollSrc ? rollStop() : rollPlay(); }
};
