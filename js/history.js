// Classic script loaded before app.js. Shared bindings are initialized before use.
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

