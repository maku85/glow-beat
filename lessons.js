// Guided lessons: build a trance track step by step. Each step has a goal, checked after every edit.
// Goals check sound *kinds* and bar ranges, not exact samples, so the result is the user's own track.
// Uses app.js globals: loaded after it. Bars are 0-based here, 1-based in the texts.
const BACKUP = 'glowbeat-backup'; // the user's project, set aside while a lesson runs
const BASS_INSTRUMENTS = ['Bass Saw', 'Sub Bass', 'Acid 303', 'Reese Bass', 'Organ', 'Pluck Bass', 'Attacky', 'Rubber Bass', 'FM Bass 1', 'Acidofil'];

const kindOf = s => s.cat === 'Melodies' ? (BASS_INSTRUMENTS.includes(s.melody.inst) ? 'Bass' : 'Lead') : s.cat;
const kindAt = c => kindOf(byId[c.sampleId]);
const ALL = ['Drum', 'Bass', 'Synth', 'Lead', 'Vocal', 'FX'];
const touches = (c, from, to) => c.bar <= to && c.bar + lenOf(c) > from;
// every bar from..to on track has a clip of one of kinds
const has = (track, kinds, from, to) => {
  for (let b = from; b <= to; b++) if (!state.clips.some(c => c.track === track && kinds.includes(kindAt(c)) && touches(c, b, b))) return false;
  return true;
};
// some clip of kinds touches from..to (on track, if given)
const some = (kinds, from, to, track) => state.clips.some(c => (track === undefined || c.track === track) && kinds.includes(kindAt(c)) && touches(c, from, to));
const idsAt = (track, from, to) => new Set(state.clips.filter(c => c.track === track && touches(c, from, to)).map(c => c.sampleId));
// effect steps: "Show me" sets the effect, there is no clip to place
const setFx = (t, f) => { Object.assign(state.fx[t], f); applyGain(t); markFx(); renderCurves(); save(); return []; };
const fill = (sampleId, track, from, to) => Array.from({ length: Math.ceil((to - from + 1) / byId[sampleId].bars) }, (_, i) => ({ sampleId, track, bar: from + i * byId[sampleId].bars }));

/** @typedef {{ goal: string, why: string, kinds: string[], area: [number[], number, number], fx?: boolean, check: () => boolean, show: () => any }} Step */
/** @type {{ title: string, intro: string, done: string, listen: [number, number], steps: Step[] }[]} */
const LESSONS = [{
  title: 'The groove',
  intro: 'We build the drop first, the heart of the song: bars 17–24. Then we build around it, as many producers do.',
  steps: [{
    goal: 'Put drums on the "Kick" track and fill bars 17–24. Try "Kick 4/4" or "Beat Trance". Double-clicking a block duplicates it right after.',
    why: 'A straight kick, one hit on every beat, is the heartbeat of dance music. Everything else leans on it.',
    kinds: ['Drum'], area: [[0], 16, 23], check: () => has(0, ['Drum'], 16, 23), show: () => fill('Drum:Kick 4/4', 0, 16, 23),
  }, {
    goal: 'Now hi-hats on the "Hats" track, bars 17–24. Try "Hat 16th" or "Open Hat".',
    why: 'Hi-hats fill the gaps between kicks and add speed: without them the groove feels still.',
    kinds: ['Drum'], area: [[1], 16, 23], check: () => has(1, ['Drum'], 16, 23), show: () => fill('Drum:Hat 16th', 1, 16, 23),
  }, {
    goal: 'The bass on the "Bass" track, bars 17–24. Try "Rolling Bass", "Acid Line" or "Demo · Offbeat Bass".',
    why: 'The bass plays between the kicks (on the offbeat). Kick and bass share the low frequencies: played together they would cover each other.',
    kinds: ['Bass'], area: [[2], 16, 23], check: () => has(2, ['Bass'], 16, 23), show: () => fill('Bass:Rolling Bass', 2, 16, 23),
  }],
  done: 'You have the groove: kick, hi-hats and bass. Loop it: it is already danceable, even without a melody.', listen: [16, 24],
}, {
  title: 'Filling the space',
  intro: 'On top of the groove we add harmony and melody. Golden rule: every part in its own frequency range, low, mid or high.',
  steps: [{
    goal: 'Chords on the "Chords" track, bars 17–24. Try "Supersaw Chords" or "Pad".',
    why: 'Chords sit in the mid frequencies and set the emotion: sad, euphoric, suspended. In trance they are wide and full.',
    kinds: ['Synth'], area: [[3], 16, 23], check: () => has(3, ['Synth'], 16, 23), show: () => fill('Synth:Supersaw Chords', 3, 16, 23),
  }, {
    goal: 'A lead on the "Lead" track, bars 17–24. Try "Demo · Call and Response" or "Supersaw".',
    why: 'The lead is the part that sticks in your head, on top of everything in the high frequencies. One at a time: two melodies together fight.',
    kinds: ['Lead'], area: [[4], 16, 23], check: () => has(4, ['Lead'], 16, 23), show: () => fill('Lead:Supersaw', 4, 16, 23),
  }, {
    goal: 'A detail on the "Riff" track in the second half only, bars 21–24: try "Arp", "FM Bells" or "Demo · Italo Riff". Bars 17–20 of the Riff stay empty.',
    why: 'A part that comes in halfway through the phrase makes the loop evolve: the ear notices the change and stays alert. Repeating everything the same is boring.',
    kinds: ['Synth', 'Lead'], area: [[5], 20, 23], check: () => has(5, ['Synth', 'Lead'], 20, 23) && !some(ALL, 16, 19, 5), show: () => fill('Synth:Arp', 5, 20, 23),
  }],
  done: 'The drop is complete. Listen to how the parts do not cover each other: each has its own space.', listen: [16, 24],
}, {
  title: 'The structure',
  intro: 'A dance track is made of 8-bar blocks. We build around the drop: intro, build-up, a long drop and a breakdown. Keep an eye on the energy curve above the grid.',
  steps: [{
    goal: 'Extend the drop to bar 32: copy the tracks from "Kick" to "Lead" into bars 25–32 (double-click the blocks to duplicate them).',
    why: 'A drop usually lasts 16 bars: long enough to dance, not so long that it gets tiring.',
    kinds: [], area: [[0, 1, 2, 3, 4], 24, 31], check: () => [0, 1, 2, 3, 4].every(t => has(t, ALL, 24, 31)),
    show: () => state.clips.filter(c => c.track < 5 && c.bar >= 16 && c.bar < 24).map(c => ({ sampleId: c.sampleId, track: c.track, bar: c.bar + 8 })),
  }, {
    goal: 'Intro, bars 1–8: only drums on the "Kick" track, no bass and no lead.',
    why: 'DJs use the intro to mix one track into the next: few parts, mostly rhythm.',
    kinds: ['Drum'], area: [[0], 0, 7], check: () => has(0, ['Drum'], 0, 7) && !some(['Bass', 'Lead'], 0, 7), show: () => fill('Drum:Kick 4/4', 0, 0, 7),
  }, {
    goal: 'Build-up, bars 9–16: keep the drums going on the "Kick" track and bring in the bass or the chords. Not the lead: we keep it for the drop.',
    why: 'In the build-up the parts come in one at a time: you can feel something is coming. If the lead came now, the drop would lose its surprise.',
    kinds: ['Drum', 'Bass', 'Synth'], area: [[0, 2, 3], 8, 15], check: () => has(0, ['Drum'], 8, 15) && some(['Bass', 'Synth'], 8, 15) && !some(['Lead'], 8, 15),
    show: () => [...fill('Drum:Beat Trance', 0, 8, 15), ...fill('Bass:Bass Offbeat', 2, 8, 15)],
  }, {
    goal: 'Breakdown, bars 33–40: a pad or strings (try "Strings" or "Pad"), and no drums.',
    why: 'Taking the drums out creates contrast: after the breakdown, the rhythm coming back feels even stronger.',
    kinds: ['Synth'], area: [[3], 32, 39], check: () => some(['Synth'], 32, 39) && !some(['Drum'], 32, 39), show: () => fill('Synth:Pad', 3, 32, 39),
  }],
  done: 'Look at the energy curve: it rises in the build-up, explodes in the drop, collapses in the breakdown. That is the shape of almost every dance track.', listen: [0, 40],
}, {
  title: 'The sound',
  intro: 'The notes are there, now the sound. Effects apply to a whole track: the FX button next to its name.',
  steps: [{
    goal: 'Open FX on the "Bass" and "Chords" tracks and turn on Sidechain on both.',
    why: 'With sidechain, bass and chords dip on every kick and swell back: the "breathing" that makes dance music pump, and the kick cuts through better.',
    kinds: [], fx: true, area: [[2, 3], 16, 23], check: () => state.fx[2].sc && state.fx[3].sc, show: () => (setFx(2, { sc: true }), setFx(3, { sc: true, rev: 0.35 })),
  }, {
    goal: 'Add some Reverb to the "Lead": at least a quarter of the slider.',
    why: 'Reverb puts the lead in a big room: it moves it back and makes it wider. Too much, and the sound becomes a fog that covers everything.',
    kinds: [], fx: true, area: [[4], 16, 23], check: () => state.fx[4].rev >= 0.25, show: () => setFx(4, { rev: 0.3, del: 0.35 }),
  }, {
    goal: 'Now some Delay on the "Riff".',
    why: 'Delay repeats every note in time (a dotted 8th): it fills the gaps between notes and makes the riff sound faster than it is.',
    kinds: [], fx: true, area: [[5], 20, 23], check: () => state.fx[5].del >= 0.15, show: () => setFx(5, { rev: 0.2, del: 0.25, sc: true }),
  }],
  done: 'Listen to the drop: the same notes as before, but now it pumps and has depth. Try turning sidechain off to hear the difference.', listen: [16, 32],
}, {
  title: 'Tension and release',
  intro: 'The drop only hits hard if you have been waiting for it. Let us prepare the move from the build-up (bars 9–16) to the drop (17).',
  steps: [{
    goal: 'On the "FX" track put a riser that runs up to bar 16: try "Riser 8" from bar 9.',
    why: 'A riser is noise that rises in pitch: the ear feels the tension growing and waits for something to happen.',
    kinds: ['FX'], area: [[6], 8, 15], check: () => has(6, ['FX'], 14, 15), show: () => fill('FX:Riser 8', 6, 8, 15),
  }, {
    goal: 'On the "Hats" track put "Snare Roll" in bars 13–16.',
    why: 'The snare speeds up: quarters, 8ths, 16ths, 32nds. It is the countdown to the drop.',
    kinds: ['Drum'], area: [[1], 12, 15], check: () => has(1, ['Drum'], 12, 15), show: () => fill('Drum:Snare Roll', 1, 12, 15),
  }, {
    goal: 'A "Crash" on the "FX" track exactly at bar 17, the first hit of the drop.',
    why: 'Tension has to be released with a hit: the crash marks the start of the drop and tells the dancers "here we go".',
    kinds: ['FX'], area: [[6], 16, 17], check: () => state.clips.some(c => c.track === 6 && c.bar === 16 && kindAt(c) === 'FX'), show: () => [{ sampleId: 'FX:Crash', track: 6, bar: 16 }],
  }],
  done: 'Listen to the transition: the riser rises, the snare speeds up, the crash opens the drop.', listen: [8, 24],
}, {
  title: 'Variation',
  intro: 'Sixteen identical bars get tiring. Producers change one part halfway through, or bring in a new one in the breakdown.',
  steps: [{
    goal: 'Second half of the drop, bars 25–32: on the "Bass" track use a different bass from bars 17–24. Try "Acid Line" or "Reese".',
    why: 'Changing the bass halfway through the drop renews the energy without touching the melody: the dancers feel the song moving forward.',
    kinds: ['Bass'], area: [[2], 24, 31], check: () => has(2, ['Bass'], 24, 31) && ![...idsAt(2, 24, 31)].some(id => idsAt(2, 16, 23).has(id)),
    show: () => fill('Bass:Acid Line', 2, 24, 31),
  }, {
    goal: 'Add a track ("+ Add track" below the last one) and put "FM Bells" or "Strings" on it in the breakdown, bars 33–40.',
    why: 'A new instrument in the breakdown surprises: something not heard before keeps the attention alive while the rhythm is missing.',
    kinds: ['Synth'], area: [[8], 32, 39], check: () => state.names.length > 8 && some(['Synth', 'Lead'], 32, 39, 8),
    show: () => { if (state.names.length < 9) addTrack(); return fill('Synth:FM Bells', 8, 32, 39); },
  }],
  done: 'Your song has structure, sound, tension and variation: the same ingredients as the demo song.', listen: [16, 40],
}, {
  title: 'Filter and key',
  intro: 'Two last tools: the filter, which makes a part muffled or bright over time, and the key, which changes the colour of the whole song.',
  steps: [{
    goal: 'Open FX on the "Bass" track and click "Draw filter curve". Draw it low at bar 9 and all the way up at bar 17: click to add a point, then "Done".',
    why: 'The filter opening up is the sound of a trance build-up: the bass gets brighter bar after bar, and at the drop it is finally all there.',
    kinds: [], fx: true, area: [[2], 8, 16], check: () => cutAt(state.fx[2].cut, 8) <= 0.4 && cutAt(state.fx[2].cut, 16) >= 0.9,
    show: () => setFx(2, { cut: [[8, 0.25], [16, 1]] }),
  }, {
    goal: 'Now the "Chords" track: keep the filter open in the drop (bars 17–32) and low in the breakdown (bars 33–40).',
    why: 'A muffled pad sounds far away and dreamy: the breakdown becomes a moment to breathe, and the drop sounds bigger by contrast.',
    kinds: [], fx: true, area: [[3], 16, 39],
    check: () => { const c = state.fx[3].cut; return cutAt(c, 24) >= 0.9 && cutAt(c, 33) <= 0.5 && cutAt(c, 39) <= 0.5; },
    show: () => setFx(3, { cut: [[31, 1], [32, 0.35], [39, 0.35], [40, 1]] }),
  }, {
    goal: 'Change the key or the chords with "Key" and "Chords" at the top, and listen to the drop again.',
    why: 'Every built-in sound follows the key and the chords, so they still fit together: the same song with another colour. Melodies written for other chords can follow too: "Fit to chords" in the piano roll.',
    kinds: [], area: [[], 16, 31], check: () => state.key !== 0 || state.prog !== 0, show: () => (setKey(3, state.prog), []),
  }],
  done: 'Now you know the tools of the demo songs. From here on, experiment!', listen: [8, 40],
}];

// --- panel ---
const lessonPanel = el('aside', 'lesson');
lessonPanel.hidden = true;
document.body.append(lessonPanel);
let lesson = null; // { n, step, done }

const listen = ([a, b]) => { setLoop([a, b], false); play(a); };
const goTo = next => { lesson = next; renderPanel(); markTargets(); check(); };

function renderPanel() {
  lessonPanel.hidden = false;
  if (!lesson) {
    lessonPanel.replaceChildren(el('h2', '', 'Lessons'), el('p', '', 'Build a trance track step by step. Your project is set aside and restored when you leave.'),
      ...LESSONS.map((l, n) => button(`${n + 1}. ${l.title}`, '', () => startLesson(n))), button('Close', '', () => { lessonPanel.hidden = true; }));
    return;
  }
  const L = LESSONS[lesson.n], st = L.steps[lesson.step], last = lesson.step === L.steps.length - 1;
  const kids = [el('h2', '', `Lesson ${lesson.n + 1} · ${L.title}`)];
  if (lesson.step === 0 && !lesson.done) kids.push(el('p', 'intro', L.intro));
  kids.push(el('p', 'stepno', `Step ${lesson.step + 1} of ${L.steps.length}`), el('p', 'goal', st.goal));
  if (!lesson.done) kids.push(button('Show me', '', showStep), button('▶ Listen', '', () => listen([st.area[1], st.area[2] + 1])));
  else {
    kids.push(el('p', 'why', '✓ ' + st.why));
    if (!last) kids.push(button('Next →', '', () => goTo({ ...lesson, step: lesson.step + 1, done: false })));
    else {
      kids.push(el('p', 'goal', '🎉 ' + L.done), button('▶ Listen to the result', '', () => listen(L.listen)));
      if (lesson.n + 1 < LESSONS.length) kids.push(button('Next lesson →', '', () => goTo({ n: lesson.n + 1, step: 0, done: false })));
    }
  }
  kids.push(button('Exit', '', exitLesson));
  lessonPanel.replaceChildren(...kids);
}

// Highlight the suitable library sounds and the target area of the current step.
function markTargets() {
  document.querySelectorAll('.glow').forEach(n => n.classList.remove('glow'));
  document.querySelectorAll('.target').forEach(n => n.remove());
  if (!lesson || lesson.done) return;
  const st = LESSONS[lesson.n].steps[lesson.step], [tracks, from, to] = st.area;
  document.querySelectorAll('#library .sample').forEach((/** @type {HTMLElement} */ n) => st.kinds.includes(kindOf(byId[n.dataset.id])) && n.classList.add('glow'));
  if (st.kinds.length) setLibOpen(true);
  document.querySelectorAll('#library details:has(.glow)').forEach((/** @type {HTMLDetailsElement} */ d) => { d.open = true; });
  if (st.fx) for (const t of tracks) fxBtns[t].classList.add('glow');
  for (const t of tracks) lanes[t]?.append(Object.assign(el('div', 'target'), { style: `left:${from * BAR_W}px;width:${(to - from + 1) * BAR_W}px` }));
  if (tracks.some(t => !lanes[t])) addBtn.classList.add('glow'); // the step needs a track that does not exist yet
}

function check() {
  if (!lesson || lesson.done || !LESSONS[lesson.n].steps[lesson.step].check()) return;
  lesson.done = true;
  renderPanel(); markTargets();
}

function showStep() {
  for (const c of LESSONS[lesson.n].steps[lesson.step].show()) {
    const clip = { ...c, id: nextId++ }, hit = overlapping(state.clips, clip, lenOf);
    state.clips = state.clips.filter(x => !hit.includes(x)).concat(clip);
  }
  changed();
}

// Start lesson n on a fresh 140 BPM project; earlier lessons are filled in with their "Show me" answers.
async function startLesson(n) {
  if (!localStorage.getItem(BACKUP)) localStorage.setItem(BACKUP, JSON.stringify({ clips: state.clips, bpm: state.bpm, tracks: { fx: state.fx, names: state.names, vol: state.vol, mute: state.mute, key: state.key, prog: state.prog } }));
  await ensureDemoMelodies();
  await replaceProject([], 140, { names: DEMO_TRACKS.names, fx: DEMO_TRACKS.fx.map(() => ({ ...FX_OFF })) }); // no effects: lesson 4 adds them
  lesson = { n: 0, step: 0, done: false };
  for (; lesson.n < n; lesson.n++) for (lesson.step = 0; lesson.step < LESSONS[lesson.n].steps.length; lesson.step++) showStep();
  lesson = { n, step: 0, done: false };
  resetHistory(); // undo stays inside the lesson
  renderPanel(); markTargets(); check();
}

async function restoreBackup(question) {
  const backup = JSON.parse(localStorage.getItem(BACKUP) ?? 'null');
  localStorage.removeItem(BACKUP);
  if (backup && confirm(question)) await replaceProject(backup.clips, backup.bpm, backup.tracks);
}

async function exitLesson() {
  lesson = null;
  markTargets();
  lessonPanel.hidden = true;
  await restoreBackup('Go back to your previous project? (Cancel = keep the lesson song as your project)');
  resetHistory();
}

// Called by app.js at startup: a reload interrupted a lesson, so its backup is still set aside.
const lessonRecover = () => restoreBackup('A lesson was left open. Restore your previous project? (Cancel = keep the lesson song)');

// Re-check the goal after every edit, re-highlight after the library is redrawn.
const baseChanged = changed;
// @ts-expect-error wrapping app.js's function: classic scripts share one global scope
changed = function () { baseChanged(); check(); };
const baseRenderLibrary = renderLibrary;
// @ts-expect-error same as above
renderLibrary = function () { baseRenderLibrary(); markTargets(); };
fxPanel.addEventListener('input', () => check()); // effect sliders only save, they do not call changed()
$('#lessons-open').onclick = () => lesson || lessonPanel.hidden ? renderPanel() : (lessonPanel.hidden = true);
