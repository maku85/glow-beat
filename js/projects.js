// Classic script loaded before app.js. Shared bindings are initialized before use.
// --- projects: the open one lives in `state`, the others in PROJECTS by id. Melodies and imports are shared. ---
const PROJECTS = 'glowbeat-projects';
/** @type {() => Record<string, any>} */
const storedProjects = () => JSON.parse(localStorage.getItem(PROJECTS) ?? '{}');
const storeProjects = p => localStorage.setItem(PROJECTS, JSON.stringify(p));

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
let fileInput, projectsPanel, genStyle;
function initProjects() {
  const p = storedProjects();
  if (p[state.pid]) { delete p[state.pid]; storeProjects(p); } // left over by a switch cut short
  fileInput = Object.assign(el('input'), { type: 'file', accept: '.json,application/json', hidden: true });
  fileInput.onchange = async () => {
    const f = fileInput.files?.[0]; fileInput.value = '';
    if (!f) return;
    let d;
    try { d = JSON.parse(await f.text()); readProject(d); } catch { return alert(`"${f.name}" is not a Glowbeat project.`); }
    await importProject(d);
  };
  document.body.append(fileInput);

  projectsPanel = el('aside', 'lesson settings projects');
  projectsPanel.hidden = true;
  document.body.append(projectsPanel);
  genStyle = Object.assign(el('select', '', ''), { id: 'gen-style', ariaLabel: 'Style' });
  genStyle.append(...GENERATOR_STYLES.map(n => Object.assign(el('option', '', n), { value: n })));
}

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

