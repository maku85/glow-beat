const pw = require('playwright-core');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
// End-to-end test of the whole app in a real browser: npm run e2e (Chrome) / npm run e2e:webkit (Safari engine).
const ROOT = path.resolve(__dirname, '..');
const APP = 'file://' + path.join(ROOT, 'index.html');
const MEDIA = path.join(__dirname, 'media');
const OUT = path.join(__dirname, 'out'); // screenshots and exported WAV, git-ignored
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = process.env.B === 'webkit' ? await pw.webkit.launch() : await pw.chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 700 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const step = (n) => console.log('✓', n);
  const menu = async id => { await page.click('#project-menu > summary'); await page.click(id); }; // Project ▾ menu items

  await page.goto(APP);
  await page.waitForSelector('body:not(.loading)', { timeout: 10000 });
  assert.strictEqual(await page.locator('.sample').count(), 127); step('loaded: 67 generated + 23 Surge loops + 12 vocals + 17 Surge one-shots + 8 demo melodies');
  assert.deepStrictEqual(await page.evaluate(() => [pitchable(byId['FX:Alarm@any']), pitchable(byId['Drum:Tech Beat']), pitchable(byId['Bass:Bass Root'])]), [true, false, false]);
  step('pitch: on one-shots from packs (Surge Alarm), never on loops');
  const head = await page.evaluate(() => Object.keys(buffers).filter(k => k.startsWith('Vocal:')).map(k => Math.max(...buffers[k].getChannelData(0).slice(0, 300).map(Math.abs))));
  assert(head.length === 12 && head.every(x => x > 0.005), 'vocal leading silence: ' + head); step('vocals have no leading silence');

  const lane = i => page.locator('.lane:not(.ruler):not(.energy)').nth(i);
  const drop = async (src, track, bar) => {
    await page.evaluate(b => { document.querySelector('#arranger').scrollLeft = Math.max(0, b * 48 - 200); }, bar); // target not under the sticky track heads
    return src.dragTo(lane(track), { sourcePosition: { x: 5, y: 5 }, targetPosition: { x: bar * 48 + 10, y: 20 } });
  };
  const sample = name => page.locator('.sample', { hasText: name });
  const clips = () => page.evaluate(() => state.clips.map(c => [c.sampleId, c.track, c.bar]));

  assert(await page.locator('.empty-hint').isVisible()); step('empty project: hint on what to do');
  await drop(sample('Beat House'), 0, 0);
  assert(await page.locator('.empty-hint').isHidden());
  await drop(sample('Bass Root'), 1, 2);
  assert.deepStrictEqual(await clips(), [['Drum:Beat House', 0, 0], ['Bass:Bass Root', 1, 2]]); step('drag from the library + snap to the bar');

  await drop(sample('Kick 4/4'), 0, 0);
  assert.deepStrictEqual((await clips()).filter(c => c[1] === 0), [['Drum:Kick 4/4', 0, 0]]); step('overlap replaces');
  // undo/redo
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepStrictEqual((await clips()).filter(c => c[1] === 0), [['Drum:Beat House', 0, 0]]);
  await page.click('#redo');
  assert.deepStrictEqual((await clips()).filter(c => c[1] === 0), [['Drum:Kick 4/4', 0, 0]]);
  await page.locator('.clip').first().click({ button: 'right' });
  const afterDel = (await clips()).length;
  await page.click('#undo');
  assert.strictEqual((await clips()).length, afterDel + 1); step('undo/redo: replace and delete are reverted (⌘Z and buttons)');
  await page.locator('.tname').first().fill('Drums'); await page.locator('.tname').first().press('Enter');
  await page.click('#undo');
  assert.strictEqual(await page.evaluate(() => state.names[0]), 'Track 1');
  await page.click('#redo');
  await page.locator('.tname').first().press('ControlOrMeta+z'); // inside a name field: the browser's own undo, not the project's
  assert.deepStrictEqual(await page.evaluate(() => [state.clips.length, state.names[0]]), [afterDel + 1, 'Drums']);
  step('undo covers the track name; inside the text field ⌘Z leaves the project alone');

  await drop(page.locator('.clip', { hasText: 'Bass Root' }), 2, 5);
  assert.deepStrictEqual((await clips()).find(c => c[0] === 'Bass:Bass Root'), ['Bass:Bass Root', 2, 5]); step('move clip');

  await drop(sample('Bass Root'), 3, 63); // 4 bars at bar 63 must clamp to 60
  assert.deepStrictEqual((await clips()).at(-1), ['Bass:Bass Root', 3, 60]); step('clamped to the end of the grid');
  await page.locator('.clip').last().click({ button: 'right' });
  assert.strictEqual((await clips()).length, 2); step('right click deletes');

  // Measure real audio output on the master bus.
  await page.evaluate(() => { window.an = ctx.createAnalyser(); master.connect(an); });
  const level = () => page.evaluate(() => { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); });

  await page.click('#play');
  await page.waitForTimeout(1500);
  assert.match(await page.textContent('#play'), /Pause/);
  let pos = await page.evaluate(() => position());
  assert(pos > 0.5 && pos < 1, 'pos ' + pos);
  let lvl = 0; for (let i = 0; i < 10; i++) { lvl = Math.max(lvl, await level()); await page.waitForTimeout(50); }
  assert(lvl > 0.05, 'silence: ' + lvl); step(`play: playhead ${pos.toFixed(2)} bars, level ${lvl.toFixed(2)}`);
  await page.screenshot({ path: OUT + '/playing.png' });

  await page.keyboard.press('Space');
  const paused = await page.evaluate(() => position());
  await page.waitForTimeout(500);
  assert.strictEqual(await page.evaluate(() => position()), paused); step('space = pause, position kept');

  // Loop: song is 9 bars (bass at 5..9); seek near the end and check it wraps to the start.
  await page.click('#play');
  await page.locator('.ruler').click({ position: { x: 8 * 48 + 10, y: 10 } });
  await page.waitForTimeout(2500);
  pos = await page.evaluate(() => position());
  assert(pos < 1 && await page.evaluate(() => !!playing), 'loop pos ' + pos); step(`loop wraps to the start (pos ${pos.toFixed(2)})`);

  await page.click('#stop');
  assert.strictEqual(await page.evaluate(() => position()), 0); step('stop returns to 0');

  const mute = page.locator('.head.track-row button:text-is("M")').first();
  await mute.click();
  assert.strictEqual(await page.evaluate(() => mixer.tracks[0].vol.gain.value), 0);
  await mute.click(); step('track mute');

  const [dl] = await Promise.all([page.waitForEvent('download'), menu('#export')]);
  const wav = fs.readFileSync(await dl.path());
  const sr = await page.evaluate(() => ctx.sampleRate);
  assert.strictEqual(wav.toString('ascii', 0, 4), 'RIFF');
  assert.strictEqual(wav.length, 44 + (9 * 2 + 2) * sr * 2 * 2); // + 2 s effects tail
  let peak = 0; for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
  assert(peak > 3000, 'export silent'); step(`export WAV ${(wav.length / 1e6).toFixed(1)} MB, 18 s + 2 s tail, peak ${peak}`);
  fs.writeFileSync(OUT + '/export.wav', wav);

  await page.reload();
  await page.waitForSelector('body:not(.loading)');
  assert.strictEqual((await clips()).length, 2);
  assert.strictEqual(await page.locator('.clip').count(), 2); step('project restored after reload');

  // --- import ---
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.setInputFiles('#file', [MEDIA + '/loop.wav', MEDIA + '/voice.m4a', MEDIA + '/bad.wav']);
  await page.waitForFunction(() => document.querySelectorAll('[data-cat=Imported].sample').length === 2);
  await page.waitForTimeout(300);
  assert(dialogs.some(m => m.includes('bad.wav')), 'no error for bad file: ' + dialogs); step('import WAV + M4A, invalid file reported');
  const imp = await page.evaluate(() => Object.values(byId).filter(s => s.cat === 'Imported').map(s => [s.name, s.bars, buffers[s.id].duration]));
  assert(imp.every(([, b, d]) => d === b * 2), JSON.stringify(imp)); step('imports fitted to whole bars: ' + JSON.stringify(imp));
  await drop(page.locator('.sample', { hasText: 'loop' }), 5, 10);
  await drop(sample('Yeah'), 6, 10);
  await page.reload();
  await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.locator('[data-cat=Imported].sample').count(), 2);
  assert((await clips()).some(c => c[0].startsWith('user:') && c[1] === 5)); step('imports and their blocks survive a reload');
  await page.locator('.sample', { hasText: 'loop' }).click({ button: 'right' });
  await page.waitForFunction(() => document.querySelectorAll('[data-cat=Imported].sample').length === 1);
  assert(!(await clips()).some(c => c[1] === 5)); step('deleting an import removes its blocks too');
  await page.reload();
  await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.locator('[data-cat=Imported].sample').count(), 1); step('deletion persists');

  // --- per-clip pitch ---
  await page.evaluate(() => { document.querySelector('#arranger').scrollLeft = 0; });
  await page.locator('.clip[data-cat=Vocal]').first().click();
  await page.locator('.clippanel input[type=range]').fill('7');
  const yeah = () => page.evaluate(() => state.clips.find(c => c.sampleId === 'Vocal:Yeah'));
  assert.strictEqual((await yeah()).pitch, 7);
  assert(await page.locator('.clip[data-cat=Vocal]').first().textContent() === 'Yeah +7');
  await page.evaluate(() => { stop(); play(10); });
  const rate = await page.evaluate(() => playing.sources.map(s => s.playbackRate.value).find(r => r !== 1));
  await page.click('#stop');
  assert(Math.abs(rate - 2 ** (7 / 12)) < 1e-6, String(rate));
  await page.click('#undo');
  assert.strictEqual((await yeah()).pitch, undefined); step('vocal block pitch: +7 semitones, plays higher and faster; undoable');
  await page.locator('.clip[data-cat=Drum]').first().click(); await page.waitForTimeout(400);
  assert(await page.locator('.clippanel').isHidden()); step('no pitch on drum loops (they would go off tempo)');
  // --- microphone (Chrome's fake device: a beep) ---
  if (process.env.B !== 'webkit') {
    await page.click('#rec'); await page.waitForTimeout(1500);
    assert((await page.textContent('#rec')).startsWith('■ Stop'));
    await page.click('#rec');
    await page.waitForFunction(() => Object.values(byId).some(s => s.name === 'Recording 1'));
    const recd = await page.evaluate(() => { const s = Object.values(byId).find(s => s.name === 'Recording 1'); return [s.bpm, s.bars, s.cat]; });
    assert.deepStrictEqual(recd, [null, 1, 'Imported']); step('microphone recording: new sample "Recording 1", valid at any tempo');
    await page.evaluate(() => { window._confirm = confirm; window.confirm = () => true; });
    await page.locator('.sample', { hasText: 'Recording 1' }).click({ button: 'right' });
    await page.evaluate(() => { window.confirm = window._confirm; });
  }

  // --- tempo ---
  const names = () => page.locator('.sample').allTextContents();
  // --- new synths ---
  const synth = await page.evaluate(async () => {
    const rms = b => { const d = b.getChannelData(0); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); };
    const loops = ['Bass:Acid Line', 'Bass:Reese', 'Bass:Organ Bass', 'Synth:Strings', 'Synth:FM Bells', 'Lead:Hoover'].map(id => rms(buffers[id]));
    const insts = ['Acid 303', 'Reese Bass', 'Organ', 'Strings', 'FM Bells', 'Hoover'].filter(i => INSTRUMENTS.includes(i)).length;
    // a tied note slides: the start of the second note differs from the same note played detached
    const mel = tied => ({ inst: 'Acid 303', bars: 1, notes: [{ midi: 45, step: 0, len: 4 }, { midi: 57, step: tied ? 4 : 5, len: 4 }] });
    const [a, b] = await Promise.all([renderMelody(mel(true), 44100, 140), renderMelody(mel(false), 44100, 140)]);
    const at = (buf, s) => buf.getChannelData(0).slice(Math.round(s * 15 / 140 * 44100), Math.round(s * 15 / 140 * 44100) + 2000);
    const diff = at(a, 4).reduce((m, x, i) => Math.max(m, Math.abs(x - at(b, 5)[i])), 0);
    return { loops, insts, diff };
  });
  assert(synth.insts === 6 && synth.loops.every(r => r > 0.02 && r < 0.2) && synth.diff > 0.05, JSON.stringify(synth));
  step('6 new synths (piano roll + loops), levels in line, the 303 slides on tied notes');
  const lv = await page.evaluate(() => SOUNDS.map(s => { const d = buffers[s.id].getChannelData(0); let pk = 0, sq = 0; for (const x of d) { pk = Math.max(pk, Math.abs(x)); sq += x * x; } return [s.id, Math.sqrt(sq / d.length), pk]; }));
  const off = lv.filter(([, rms, pk]) => rms < 0.008 || rms > 0.3 || pk > 1.2);
  assert.deepStrictEqual(off, []); step(`all ${lv.length} built-in sounds audible and not clipping`);
  assert(await page.evaluate(() => ['E-Piano', 'Choir', 'Pluck Bass'].every(i => INSTRUMENTS.includes(i)))); step('3 new piano roll instruments: E-Piano, Choir, Pluck Bass');
  const sampled = await page.evaluate(() => Promise.all(Object.keys(SAMPLED).map(async inst => {
    const b = await renderMelody({ inst, bars: 1, notes: [39, 51, 63, 75, 87].map((midi, i) => ({ midi, step: i * 3, len: 2 })) }, 44100, 140);
    const d = b.getChannelData(0); let pk = 0, sq = 0; for (const x of d) { pk = Math.max(pk, Math.abs(x)); sq += x * x; }
    return [inst, INSTRUMENTS.includes(inst), Math.sqrt(sq / d.length), pk];
  })));
  assert(sampled.length === 21 && sampled.every(([, inList, rms, pk]) => inList && rms > 0.005 && pk < 1.2), JSON.stringify(sampled));
  step('21 Surge instruments in the piano roll, audible from the lowest to the highest retuned note');

  // --- collapsible library ---
  await page.click('#lib-toggle');
  assert(await page.locator('#library').isHidden());
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert(await page.locator('#library').isHidden());
  await page.click('#lib-toggle');
  assert(await page.locator('#library').isVisible()); step('sound sidebar collapses, remembered after reload');
  const hb = await page.locator('.head.track-row').first().boundingBox();
  const nb = await page.locator('.head.track-row .tname').first().boundingBox(), mb = await page.locator('.head.track-row button:text-is("M")').first().boundingBox();
  assert(hb.width <= 191 && mb.y > nb.y + nb.height - 2, JSON.stringify([hb, nb, mb])); step('track heads on two rows, 190 px wide');

  // --- library sections ---
  const packSec = page.locator('details.sub', { hasText: 'Surge Factory' }).first();
  assert(!(await packSec.evaluate(d => d.open)) && await sample('Kick 909ish').isHidden()); step('library: pack samples in closed subsections');
  await packSec.locator('summary').click();
  await page.locator('details.cat[data-cat=Vocal] > summary').click();
  assert(await sample('Yeah').isHidden());
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert(await sample('Kick 909ish').isVisible() && await sample('Yeah').isHidden()); step('open/closed sections remembered after reload');
  await page.locator('details.cat[data-cat=Vocal] > summary').click();
  await drop(sample('voice'), 7, 0); // an import at 120 BPM: must go when switching tempo
  // --- settings: sample packs on/off ---
  await page.click('#settings-open');
  assert.deepStrictEqual(await page.locator('.settings .pack b').allTextContents(), ['Surge Factory', 'Surge Studio']);
  const surgeOn = page.locator('.settings .pack', { hasText: 'Surge Factory' }).locator('input');
  await surgeOn.uncheck();
  assert.strictEqual(await page.locator('.sample').count(), 128 - 11); step('settings: Surge Factory off → its 11 one-shots leave the library');
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.locator('.sample').count(), 128 - 11);
  assert(!(await page.evaluate(() => loadedPacks.has('surge-any')))); step('after reload it stays off and is not loaded');
  await page.click('#settings-open');
  await surgeOn.check();
  await page.waitForFunction(() => document.querySelectorAll('.sample').length === 128 && !document.body.classList.contains('loading'));
  step('back on: loaded on the fly');
  await page.click('.settings >> text=Close');
  await page.evaluate(() => { for (let d = document.querySelector('[data-id="FX:Alarm@any"]').closest('details'); d; d = d.parentElement.closest('details')) d.open = true; });
  await drop(sample('Alarm'), 6, 20);
  await page.click('#settings-open');
  await page.evaluate(() => { window._confirm = confirm; window.confirm = () => false; });
  await surgeOn.click();
  assert(await surgeOn.isChecked() && await sample('Alarm').count() === 1); step('pack used by the project: Cancel keeps it on');
  await page.evaluate(() => { window.confirm = window._confirm; });
  await surgeOn.uncheck();
  assert.strictEqual(await sample('Alarm').count(), 0);
  assert(await page.evaluate(() => state.clips.some(c => c.sampleId === 'FX:Alarm@any') && !!buffers['FX:Alarm@any']));
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert(await page.evaluate(() => state.clips.some(c => c.sampleId === 'FX:Alarm@any') && loadedPacks.has('surge-any')));
  assert.strictEqual(await sample('Alarm').count(), 0); step('off but in use: leaves the library, the block stays and still loads after reload');
  await page.click('#settings-open');
  await surgeOn.check(); await page.waitForSelector('body:not(.loading)');
  await page.click('.settings >> text=Close');
  let t0 = Date.now();
  await page.selectOption('#bpm', '140');
  await page.waitForFunction(() => state.bpm === 140 && !document.body.classList.contains('loading'));
  step(`switch to 140 BPM in ${Date.now() - t0} ms`);
  assert(dialogs.some(m => m.includes('will be removed')), 'no confirm');
  assert(!(await clips()).some(c => c[0].startsWith('user:'))); step('120 BPM import blocks removed after confirm');
  const bs = 240 / 140, info = await page.evaluate(() => ({
    kick: buffers['Drum:Kick 4/4'].duration, arp: buffers['Synth:Trance Arp'].duration, yeah: byId['Vocal:Yeah'].bars }));
  assert(Math.abs(info.kick - bs) < 1e-3 && Math.abs(info.arp - 4 * bs) < 1e-3 && info.yeah === 1, JSON.stringify(info));
  step('at 140: generated and Surge loops re-rendered ' + JSON.stringify(info));
  let n = await names();
  assert(!n.some(x => x.startsWith('voice')) && n.some(x => x.startsWith('Yeah')));
  step(`library at 140: ${n.length} items, the 120 BPM import hidden`);
  await drop(page.getByText('Tech Beat · 1', { exact: true }), 0, 0);
  await page.click('#play'); await page.waitForTimeout(1000);
  const p140 = await page.evaluate(() => position()); await page.click('#stop');
  assert(p140 > 0.45 && p140 < 0.65, 'pos ' + p140); step(`play at 140: 1 s = ${p140.toFixed(2)} bars (expected ~0.55)`);
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.inputValue('#bpm'), '140');
  assert((await clips()).some(c => c[0] === 'Drum:Tech Beat')); step('tempo and blocks restored after reload');
  await page.selectOption('#bpm', '120');
  await page.waitForFunction(() => state.bpm === 120 && !document.body.classList.contains('loading'));
  assert.strictEqual(await page.locator('.sample').count(), 128); step('back to 120 BPM: the import is back (127 + 1)');

  // --- piano roll ---
  await page.click('#roll-open'); await page.mouse.click(5, 400);
  assert(await page.isHidden('.roll')); step('piano roll is a modal: a click on the backdrop closes it');
  await page.click('#roll-open');
  assert(await page.isVisible('.roll'));
  const g = await page.locator('.roll-grid').boundingBox();
  const at = (row, step) => [g.x + step * 22 + 5, g.y + row * 18 + 5];
  const click = (row, step) => page.mouse.click(...at(row, step));
  const notes = () => page.evaluate(() => mel.notes.map(n => [n.midi, n.step, n.len]).sort((a, b) => a[1] - b[1]));
  // scale rows from the top: A5 G5 F5 E5 D5 C5 B4 A4 -> A4 = row 7, C5 = row 5, E5 = row 3
  await click(7, 0); await click(5, 4);
  await page.mouse.move(...at(3, 8)); await page.mouse.down(); await page.mouse.move(...at(3, 11), { steps: 4 }); await page.mouse.up();
  assert.deepStrictEqual(await notes(), [[69, 0, 1], [72, 4, 1], [76, 8, 4]]); step('piano roll: add notes and stretch by dragging');
  await click(5, 4);
  assert.deepStrictEqual(await notes(), [[69, 0, 1], [76, 8, 4]]); step('clicking a note deletes it');
  await page.mouse.click(...at(5, 4), { button: 'right' });
  await page.mouse.click(...at(6, 20), { button: 'right' });
  assert.deepStrictEqual(await notes(), [[69, 0, 1], [76, 8, 4]]); step('right click deletes a note, never adds one');
  assert.strictEqual(await page.locator('.roll-head .chord').count(), 4);
  assert((await page.locator('.roll-head').textContent()).includes('Am'));
  assert(await page.locator('.roll-grid .hl').count() > 0); step('chords and chord notes highlighted');
  await page.uncheck('#r-scale');
  await click(1, 12); // chromatic rows: A5 G#5 -> G#5 = row 1, out of A minor
  assert.strictEqual(await page.locator('.roll-grid .n.out').count(), 1); step('out-of-scale note in red');
  await page.evaluate(() => { window.an = ctx.createAnalyser(); master.connect(an); });
  await page.click('#r-play'); await page.waitForTimeout(800);
  let rl = 0; for (let i = 0; i < 10; i++) { rl = Math.max(rl, await level()); await page.waitForTimeout(50); }
  assert(rl > 0.02, 'roll silent ' + rl); step(`preview plays (level ${rl.toFixed(2)})`);
  const noteW = () => page.locator('.roll-grid .n').first().evaluate(n => n.getBoundingClientRect().width);
  const w0 = await noteW();
  await page.click('#r-zoom-in');
  assert(await noteW() > w0 * 1.2, 'zoom in');
  await page.click('#r-zoom-fit');
  assert(await page.evaluate(() => { const s = document.querySelector('.roll-scroll'); return s.scrollWidth <= s.clientWidth; }), 'fit');
  await page.evaluate(() => rollZoom(22)); step('piano roll zoom: + widens the notes, Fit shows the whole melody');
  await page.fill('#r-name', 'Test');
  await page.click('#r-save');
  await page.waitForSelector('.roll', { state: 'hidden', timeout: 5000 });
  assert((await page.locator('[data-cat=Melodies].sample').allTextContents()).includes('Test · 4')); step('saved to the library: Melodies');
  await drop(page.locator('[data-cat=Melodies].sample', { hasText: 'Test' }), 4, 0);
  assert((await clips()).some(c => c[0].startsWith('Mel:') && c[1] === 4)); step('melody dragged into the arrangement');
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.locator('.clip[data-cat=Melodies]').count(), 1); step('melody and block after reload');
  await page.selectOption('#bpm', '140');
  await page.waitForFunction(() => state.bpm === 140 && !document.body.classList.contains('loading'));
  const md = await page.evaluate(() => buffers['Mel:' + state.melodies.at(-1).id].duration);
  assert(Math.abs(md - 4 * 240 / 140) < 1e-3, 'mel dur ' + md); step('at 140 BPM the melody is re-rendered in time, no block removed');
  assert.strictEqual(await page.locator('.clip[data-cat=Melodies]').count(), 1);
  await page.locator('[data-cat=Melodies].sample', { hasText: 'Test' }).dblclick();
  assert(await page.isVisible('.roll'));
  assert.strictEqual((await notes()).length, 3);
  assert.strictEqual(await page.locator('#r-inst optgroup[label="Surge XT"] option').count(), 21);
  await page.selectOption('#r-inst', 'Trancy'); await page.click('#r-save'); await page.waitForSelector('.roll', { state: 'hidden' });
  assert.strictEqual(await page.evaluate(() => state.melodies.at(-1).inst), 'Trancy'); step('double click: edit and save again, with a Surge instrument from its own group');
  await page.locator('[data-cat=Melodies].sample', { hasText: 'Test' }).click({ button: 'right' });
  assert.strictEqual(await page.locator('[data-cat=Melodies].sample').count(), 8);
  assert.strictEqual(await page.locator('.clip[data-cat=Melodies]').count(), 0); step('right click deletes the melody and its blocks');
  const demo = await page.evaluate(async () => Promise.all(DEMO_MELODIES.map(async m => {
    const b = await renderMelody(m, 44100, 140), d = b.getChannelData(0);
    let pk = 0; for (const x of d) pk = Math.max(pk, Math.abs(x));
    return [m.name, m.notes.every(n => n.midi >= 45 && n.midi <= 81 && n.step + n.len <= 64), +pk.toFixed(2)];
  })));
  assert(demo.every(([, ok, pk]) => ok && pk > 0.05), JSON.stringify(demo)); step('8 demo melodies: notes in range, they play ' + JSON.stringify(demo.map(d => d[2])));
  await page.selectOption('#bpm', '120');
  await page.waitForFunction(() => state.bpm === 120 && !document.body.classList.contains('loading'));

  // --- dynamic tracks ---
  const nTracks = () => page.evaluate(() => [lanes.length, state.names.length, state.vol.length, state.mute.length, state.fx.length, mixer.tracks.length]);
  assert.deepStrictEqual(await nTracks(), [8, 8, 8, 8, 8, 8]);
  assert.strictEqual(await page.locator('.deltrack').count(), 0); step('8 base tracks, not deletable');
  await page.click('.add-track'); await page.click('.add-track');
  assert.deepStrictEqual(await nTracks(), [10, 10, 10, 10, 10, 10]);
  assert.strictEqual(await page.locator('.deltrack').count(), 10); step('add track ×2: 10 tracks, mixer included');
  await page.locator('.tname').nth(9).fill('Pad 2'); await page.locator('.tname').nth(9).press('Enter');
  await drop(sample('Bass Root'), 9, 4);
  await page.evaluate(() => { state.fx[9].rev = 0.5; save(); });
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.deepStrictEqual(await nTracks(), [10, 10, 10, 10, 10, 10]);
  const t9 = await page.evaluate(() => [state.names[9], document.querySelectorAll('.tname')[9].value, state.fx[9].rev, state.clips.filter(c => c.track === 9).length, lanes[9].querySelectorAll('.clip').length]);
  assert.deepStrictEqual(t9, ['Pad 2', 'Pad 2', 0.5, 1, 1]); step('name, effects and block of track 10 saved after reload');
  await page.locator('.deltrack').nth(8).click(); // empty: no question
  const shifted = await page.evaluate(() => [state.names[8], state.fx[8].rev, state.clips.filter(c => c.track === 8).length, lanes.length, mixer.tracks.length]);
  assert.deepStrictEqual(shifted, ['Pad 2', 0.5, 1, 9, 9]); step('delete empty track 9: track 10 moves up with name, effects and blocks');
  await page.evaluate(() => { window.confirm = () => false; });
  await page.locator('.deltrack').nth(8).click();
  assert.strictEqual((await nTracks())[0], 9);
  await page.evaluate(() => { window.confirm = () => true; });
  await page.locator('.deltrack').nth(8).click();
  assert.deepStrictEqual(await nTracks(), [8, 8, 8, 8, 8, 8]);
  assert.strictEqual(await page.evaluate(() => state.clips.filter(c => c.track >= 8).length), 0);
  assert.strictEqual(await page.locator('.deltrack').count(), 0); step('track with blocks: asks first, then deletes it with its blocks');
  await page.evaluate(() => { for (let i = 0; i < 40; i++) addTrack(); });
  assert.deepStrictEqual(await nTracks(), [32, 32, 32, 32, 32, 32]);
  assert(await page.locator('.add-track').isHidden()); step('at most 32 tracks, then the button disappears');

  // --- demo song ---
  const prevN = (await clips()).length;
  t0 = Date.now();
  await menu('#projects-open'); await page.click('#demo-0');
  await page.waitForFunction(() => state.bpm === 140 && state.clips.length > 100 && !document.body.classList.contains('loading'));
  const song = await page.evaluate(() => ({
    n: state.clips.length, end: Core.songBars(state.clips, lenOf),
    overlaps: state.clips.filter(c => Core.overlapping(state.clips, c, lenOf).length).map(c => c.sampleId + '@' + c.bar),
    missing: state.clips.filter(c => !buffers[c.sampleId]).length, rendered: document.querySelectorAll('.clip').length }));
  assert(song.end === 64 && !song.overlaps.length && !song.missing && song.rendered === song.n, JSON.stringify(song));
  assert.deepStrictEqual(await page.evaluate(() => [lanes.length, mixer.tracks.length, state.names[0], state.names[7]]), [8, 8, 'Kick', 'Vocals']);
  assert.deepStrictEqual(await page.evaluate(() => ['Loop 10', 'Loop 2', 'Loop 1'].sort(natural)), ['Loop 1', 'Loop 2', 'Loop 10']);
  step('natural sort: Loop 1, 2 … 10');
  step(`demo song loaded in ${Date.now() - t0} ms: ${song.n} blocks, 64 bars, no overlaps`);
  // --- projects ---
  assert(await page.isDisabled('#undo')); // another project: nothing to undo into
  assert.deepStrictEqual(await page.locator('.projects .pack').count(), 2);
  const openOther = () => page.locator('.projects .pack:not(.current) button:text-is("Open")').first().click();
  await openOther();
  await page.waitForFunction(n => state.bpm === 120 && state.clips.length === n && lanes.length === 32 && !document.body.classList.contains('loading'), prevN);
  await openOther();
  await page.waitForFunction(n => state.bpm === 140 && state.clips.length === n && state.names[0] === 'Kick' && lanes.length === 8 && !document.body.classList.contains('loading'), song.n);
  step('the demo opens as a new project; switching back and forth keeps both, tempo and tracks included');
  await page.locator('.projects .pack.current .pname').fill('My trance'); await page.locator('.projects .pack.current .pname').press('Tab');
  await page.click('.projects >> text=Close');
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.deepStrictEqual(await page.evaluate(() => [state.title, state.clips.length, Object.keys(JSON.parse(localStorage.getItem('glowbeat-projects'))).length]), ['My trance', song.n, 1]);
  assert.strictEqual(await page.textContent('#project-menu > summary'), 'My trance ▾'); step('project renamed, shown in the menu, kept after reload');
  // zoom: whole song in view, back to normal
  await page.click('.zoom >> text=Fit');
  const z = await page.evaluate(() => [BAR_W, document.querySelector('#arranger').clientWidth - HEAD_W, parseFloat(document.querySelector('.clip').style.width)]);
  assert(z[0] * 64 <= z[1] && z[0] * 64 > z[1] * 0.85, JSON.stringify(z));
  await page.click('.zoom >> text=+');
  assert(await page.evaluate(b => BAR_W > b, z[0]));
  await page.evaluate(() => zoomTo(48));
  step(`zoom "Fit": 64 bars in ${z[1]} px (${z[0]} px per bar), + zooms in`);
  assert(await page.locator('.clip.rep').count() > 50 && await page.evaluate(() => !document.querySelector('.clip').classList.contains('rep')));
  step('identical blocks in a row: the name shows only on the first');
  // solo
  const gains = () => page.evaluate(() => mixer.tracks.map(t => +t.vol.gain.value.toFixed(2)));
  await page.locator('.head.track-row button.solo').nth(2).click();
  const g1 = await gains();
  assert(g1[2] > 0 && g1.filter(Boolean).length === 1, JSON.stringify(g1));
  await page.locator('.head.track-row button.solo').nth(2).click();
  assert((await gains()).every(Boolean)); step('Solo: only Bass plays, then all come back');
  // section loop by dragging on the ruler
  await page.evaluate(() => { document.querySelector('#arranger').scrollLeft = 0; });
  const rb = await page.locator('.ruler').boundingBox();
  await page.mouse.move(rb.x + 16 * 48 + 10, rb.y + 10); await page.mouse.down();
  await page.mouse.move(rb.x + 19 * 48 + 10, rb.y + 10, { steps: 5 }); await page.mouse.up();
  assert.deepStrictEqual(await page.evaluate(() => loopRange), [16, 20]);
  assert(await page.locator('.loopband').isVisible());
  await page.click('#play'); await page.waitForTimeout(300);
  const lpos = await page.evaluate(() => position());
  assert(lpos >= 16 && lpos < 20 && (await page.textContent('#pos')) === 'Bar 17', lpos);
  await page.click('#play'); await page.click('#play'); // pause and play again: the section stays
  assert.deepStrictEqual(await page.evaluate(() => loopRange), [16, 20]);
  await page.click('.loop-close');
  assert(await page.evaluate(() => loopRange === null) && await page.locator('.loopband').isHidden());
  await page.click('#stop');
  step('drag on the ruler: repeats only bars 17–20, position "Bar 17", × removes it');
  await page.evaluate(() => { window.an = ctx.createAnalyser(); master.connect(an); });
  // follow: scroll is manual while stopped, follows the playhead while playing
  const scrollX = () => page.evaluate(() => document.querySelector('#arranger').scrollLeft);
  await page.evaluate(() => { document.querySelector('#arranger').scrollLeft = 0; seek(40); });
  await page.waitForTimeout(200);
  assert.strictEqual(await scrollX(), 0);
  await page.evaluate(() => { loopRange = null; play(40); });
  await page.waitForTimeout(300);
  const followed = await scrollX();
  assert(followed > 30 * 48, 'scroll ' + followed);
  assert(await page.evaluate(() => Math.abs(document.querySelector('.head.track-row').getBoundingClientRect().left - document.querySelector('#arranger').getBoundingClientRect().left) < 1), 'track names scrolled away');
  await page.evaluate(() => play(0)); await page.waitForTimeout(300);
  assert.strictEqual(await scrollX(), 0); step(`follows the playhead: bar 41 -> scroll ${followed}px, back to bar 1 -> 0`);
  await page.click('#stop');
  await page.evaluate(() => { document.querySelector('#arranger').scrollLeft = 900; });
  await page.waitForTimeout(200);
  assert.strictEqual(await scrollX(), 900); step('when stopped, scrolling stays manual');
  await page.locator('.ruler').click({ position: { x: 20 * 48 + 10, y: 10 } }); // into drop 1
  await page.click('#play'); await page.waitForTimeout(1200);
  let sl = 0; for (let i = 0; i < 10; i++) { sl = Math.max(sl, await level()); await page.waitForTimeout(50); }
  await page.click('#stop');
  assert(sl > 0.1, 'song silent'); step(`the song plays (level ${sl.toFixed(2)})`);
  const [sdl] = await Promise.all([page.waitForEvent('download'), menu('#export')]);
  const sw = fs.readFileSync(await sdl.path()), ssr = await page.evaluate(() => ctx.sampleRate);
  const secs = (sw.length - 44) / 4 / ssr;
  let clip = 0, tot = 0; for (let i = 44; i < sw.length; i += 2, tot++) if (Math.abs(sw.readInt16LE(i)) >= 32767) clip++;
  assert(Math.abs(secs - (64 * 240 / 140 + 2)) < 0.01, 'secs ' + secs);
  step(`export ${secs.toFixed(1)} s, clipped samples ${(100 * clip / tot).toFixed(3)}%`);
  fs.writeFileSync(OUT + '/demo-song.wav', sw);

  // --- effects ---
  assert.deepStrictEqual(await page.evaluate(() => state.fx), await page.evaluate(() => DEMO_FX.map(f => ({ ...FX_OFF, ...f }))));
  assert.strictEqual(await page.locator('.fxbtn.on').count(), 7); step('demo song: per-track effects loaded (7 tracks with FX)');
  await page.evaluate(() => { loopRange = null; play(20); });
  const ducks = [];
  for (let i = 0; i < 40; i++) { ducks.push(await page.evaluate(() => mixer.tracks[2].duck.gain.value)); await page.waitForTimeout(25); }
  await page.click('#stop');
  assert(Math.min(...ducks) < 0.6 && Math.max(...ducks) > 0.9, JSON.stringify(ducks)); step(`sidechain on the bass: volume between ${Math.min(...ducks).toFixed(2)} and ${Math.max(...ducks).toFixed(2)} on every beat`);
  assert.strictEqual(await page.evaluate(() => mixer.tracks[2].duck.gain.value), 1); step('stop: sidechain released');
  await page.locator('.fxbtn').nth(0).click();
  assert(await page.isVisible('.fxpanel'));
  await page.locator('.fxpanel input[type=range]').first().fill('0.8');
  assert.strictEqual(await page.evaluate(() => [state.fx[0].rev, mixer.tracks[0].rev.gain.value].map(v => v.toFixed(3)).join()), '0.800,0.800');
  await page.mouse.click(5, 700);
  assert(await page.isHidden('.fxpanel')); step('FX panel: track 1 reverb at 0.8, applied at once; clicking outside closes it');
  // reverb tail: a single kick, exported with and without reverb
  const tail = await page.evaluate(async () => {
    const run = async rev => {
      state.fx[0].rev = rev;
      const off = new OfflineAudioContext(2, 3 * 44100, 44100), m = makeMixer(off, off.destination);
      const s = off.createBufferSource(); s.buffer = buffers['Drum:Kick 4/4']; s.connect(m.tracks[0].vol); s.start(0);
      const d = (await off.startRendering()).getChannelData(0).slice(2.2 * 44100);
      return Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length);
    };
    const r = [await run(0), await run(1)]; state.fx[0].rev = 0.8; return r;
  });
  assert(tail[0] < 1e-4 && tail[1] > 1e-3, JSON.stringify(tail)); step(`reverb tail after the sound ends: without ${tail[0].toExponential(1)}, with ${tail[1].toExponential(1)}`);
  await page.screenshot({ path: OUT + '/demo-song.png' });
  // robot: ring modulation by 55 Hz turns a 440 Hz tone into 385 + 495 Hz
  await page.locator('.fxbtn').nth(7).click();
  await page.locator('.fxpanel label', { hasText: 'Robot' }).locator('input').fill('0.5');
  assert.strictEqual(await page.evaluate(() => [state.fx[7].robot, mixer.tracks[7].wet.gain.value]).then(String), '0.5,0.75');
  await page.mouse.click(5, 5);
  const ring = await page.evaluate(async () => {
    const run = async robot => {
      const keep = state.fx[0].robot; state.fx[0] = { ...state.fx[0], robot, rev: 0, del: 0 };
      const off = new OfflineAudioContext(1, 44100, 44100), m = makeMixer(off, off.destination), o = off.createOscillator();
      o.frequency.value = 440; o.connect(m.tracks[0].vol); o.start();
      const d = (await off.startRendering()).getChannelData(0); state.fx[0].robot = keep;
      const at = f => { let re = 0, im = 0; for (let i = 0; i < d.length; i++) { re += d[i] * Math.cos(2 * Math.PI * f * i / 44100); im += d[i] * Math.sin(2 * Math.PI * f * i / 44100); } return Math.hypot(re, im) / d.length; };
      return [at(440), at(385), at(495)].map(x => +x.toFixed(3));
    };
    return [await run(0), await run(1)];
  });
  assert(ring[0][0] > 0.1 && ring[0][1] < 0.01 && ring[1][0] < 0.01 && ring[1][1] > 0.05 && ring[1][2] > 0.05, JSON.stringify(ring));
  step(`Robot effect: 440 Hz becomes 385 + 495 Hz (${JSON.stringify(ring)})`);

  // --- lessons ---
  const nClips = () => page.evaluate(() => state.clips.length);
  const stepDone = () => page.locator('.lesson .why').count();
  await page.evaluate(() => { addTrack(); state.names[8] = 'Extra'; save(); });
  await page.click('#lib-toggle'); // closed: the lesson must reopen it
  await page.click('#lessons-open');
  assert.strictEqual(await page.locator('.lesson:not(.settings) button').count(), 8); // 7 lessons + Close
  await page.click('.lesson >> text=1. The groove');
  await page.waitForFunction(() => state.clips.length === 0 && state.bpm === 140 && lanes.length === 8 && !document.body.classList.contains('loading'));
  assert.strictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('glowbeat-backup')).clips.length), song.n);
  assert(await page.locator('.sample.glow').count() > 5 && await page.locator('.target').count() === 1); assert(await page.locator('#library').isVisible());
  step('lesson 1: project set aside, sounds and area highlighted, sound sidebar reopened');
  await drop(page.locator('[data-id="Drum:Kick 4/4"]'), 0, 16);
  for (let i = 0; i < 7; i++) await page.locator('.clip').last().dblclick();
  assert.strictEqual(await nClips(), 8);
  assert.strictEqual(await stepDone(), 1); step('step done by hand (drag + 7 double clicks to duplicate): green tick');
  await page.click('text=Next →'); await page.click('text=Show me');
  assert.strictEqual(await stepDone(), 1);
  await page.click('text=Next →');
  await drop(page.locator('[data-id="Synth:Pad"]'), 2, 16);
  assert.strictEqual(await stepDone(), 0); step('wrong kind of sound (Pad instead of bass): goal not met');
  await page.click('text=Show me');
  assert.strictEqual(await stepDone(), 1);
  await page.click('text=▶ Listen to the result'); await page.waitForTimeout(1500);
  let lp = await page.evaluate(() => position());
  assert(lp >= 16 && lp < 24, 'loop range pos ' + lp); step(`listen to the result: loops only bars 17–24 (pos ${lp.toFixed(2)})`);
  await page.click('#stop');
  await page.click('text=Next lesson →');
  for (let i = 0; i < 3; i++) { await page.click('text=Show me'); assert.strictEqual(await stepDone(), 1); if (i < 2) await page.click('text=Next →'); }
  step('lesson 2 completed with Show me');
  await page.click('text=Next lesson →');
  for (let i = 0; i < 4; i++) { await page.click('text=Show me'); assert.strictEqual(await stepDone(), 1, 'l3 step ' + i); if (i < 3) await page.click('text=Next →'); }
  const en = await page.evaluate(() => [...document.querySelectorAll('.energy .e')].map(e => parseFloat(e.style.height)));
  assert(en[0] > 0 && en[10] > en[0] && en[20] > en[10] && en[34] > 0 && en[34] < en[20] && en[45] === 0, JSON.stringify(en.slice(0, 48)));
  step(`lesson 3: energy curve intro ${en[0]}% < build ${en[10]}% < drop ${en[20]}% > break ${en[34]}%`);
  await page.screenshot({ path: OUT + '/lesson.png' });
  // lesson 4: effects, by hand through the FX panel
  await page.click('text=Next lesson →');
  assert.deepStrictEqual(await page.evaluate(() => [state.fx.some(f => f.rev || f.del || f.sc), document.querySelectorAll('.fxbtn.glow').length]), [false, 2]);
  for (const t of [2, 3]) { await page.locator('.fxbtn').nth(t).click(); await page.locator('.fxpanel input[type=checkbox]').check(); }
  assert.strictEqual(await stepDone(), 1); step('lesson 4: starts without effects, FX highlighted; sidechain by hand on Bass and Chords');
  await page.click('text=Next →');
  await page.locator('.fxbtn').nth(4).click(); await page.locator('.fxpanel label', { hasText: 'Reverb' }).locator('input').fill('0.4');
  assert.strictEqual(await stepDone(), 1); step('reverb via the slider: goal checked even without other changes');
  await page.mouse.click(5, 5); // close the panel
  await page.click('text=Next →'); await page.click('text=Show me');
  assert(await stepDone() === 1 && await page.evaluate(() => state.fx[5].del > 0)); step('lesson 4 completed (delay with Show me)');
  // lesson 5: tension and release
  await page.click('text=Next lesson →');
  for (let i = 0; i < 3; i++) { await page.click('text=Show me'); assert.strictEqual(await stepDone(), 1, 'l5 step ' + i); if (i < 2) await page.click('text=Next →'); }
  step('lesson 5: riser, snare roll and crash with Show me');
  // lesson 6: variation, the new track by hand
  await page.click('text=Next lesson →');
  await page.click('text=Show me');
  assert(await stepDone() === 1 && await page.evaluate(() => idsAt(2, 24, 31).has('Bass:Acid Line'))); step('lesson 6: bass changed mid-drop (Acid Line)');
  await page.click('text=Next →');
  assert(await page.locator('.add-track.glow').count() === 1); step('"add track" step: the button is highlighted');
  await page.click('.add-track');
  assert.strictEqual(await page.locator('.target').count(), 1);
  await page.locator('#library details.cat[data-cat=Synth] > summary').scrollIntoViewIfNeeded();
  await drop(page.locator('[data-id="Synth:FM Bells"]'), 8, 32);
  assert.strictEqual(await stepDone(), 1);
  step('track added by hand and FM Bells in the break: lesson 6 completed');
  // lesson 7: filter and key
  await page.click('text=Next lesson →');
  assert(await page.locator('.fxbtn.glow').count() === 1); // the Bass track's FX button
  await page.click('text=Show me');
  assert(await stepDone() === 1 && await page.locator('.lane.track-row').nth(2).locator('.curve').count() === 1);
  await page.click('text=Next →'); await page.click('text=Show me');
  assert.strictEqual(await stepDone(), 1); step('lesson 7: filter curves on bass (build-up) and chords (breakdown) with Show me');
  await page.click('text=Next →');
  await page.selectOption('#prog', '2');
  await page.waitForFunction(() => lesson.done && !document.body.classList.contains('loading'));
  assert(await page.locator('text=Next lesson →').count() === 0); step('chords changed by hand: course completed');
  await page.evaluate(() => { window.confirm = () => true; }); // OK: back to the previous project
  await page.click('.lesson >> text=Exit');
  await page.waitForFunction(n => state.clips.length === n && !localStorage.getItem('glowbeat-backup'), song.n);
  await page.waitForFunction(() => !document.body.classList.contains('loading'));
  assert.deepStrictEqual(await page.evaluate(() => [lanes.length, state.names[8], state.names[0], state.prog]), [9, 'Extra', 'Kick', 0]);
  step('exit with OK: the previous project\'s ' + song.n + ' blocks are back, with the extra track and its chords');
  await page.click('#lessons-open'); await page.click('.lesson >> text=6. Variation');
  await page.waitForFunction(() => lesson?.n === 5 && !document.body.classList.contains('loading'));
  const pre = await page.evaluate(() => LESSONS.slice(0, 5).flatMap(l => l.steps).map(st => st.check()));
  assert(pre.every(Boolean), JSON.stringify(pre)); step('lesson 6 opened directly: lessons 1–5 prefilled, effects included');
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  await page.waitForFunction(n => state.clips.length === n && !localStorage.getItem('glowbeat-backup'), song.n);
  step('reload mid-lesson: asks and restores the previous project');

  // saves from the app's former name are moved, then the old storage is removed
  const oldBytes = [...fs.readFileSync(MEDIA + '/loop.wav')];
  await page.evaluate(async bytes => {
    localStorage.setItem('ejay-reloaded', JSON.stringify({ ...state, clips: state.clips.slice(0, 3) }));
    localStorage.setItem('ejay-reloaded-zoom', '60');
    localStorage.setItem('hyperlift-roll-zoom', '30');
    const db = await new Promise(res => { const r = indexedDB.open('ejay-reloaded', 1); r.onupgradeneeded = () => r.result.createObjectStore('samples', { keyPath: 'id' }); r.onsuccess = () => res(r.result); });
    const tx = db.transaction('samples', 'readwrite');
    tx.objectStore('samples').put({ id: 'user:1:old.wav', name: 'old import', bpm: 120, bytes: new Uint8Array(bytes).buffer });
    await new Promise(res => { tx.oncomplete = res; }); db.close();
  }, oldBytes);
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  await page.waitForFunction(async () => !(await indexedDB.databases()).some(d => d.name === 'ejay-reloaded'));
  assert.deepStrictEqual(await page.evaluate(() => [state.clips.length, BAR_W, !!byId['user:1:old.wav'], localStorage.getItem('glowbeat-roll-zoom'), Object.keys(localStorage).filter(k => /^(ejay|hyperlift)/.test(k))]), [3, 60, true, '30', []]);
  step('saves from the old names moved: project, zooms and imports');

  await menu('#projects-open');
  const rows = await page.locator('.projects .pack').count();
  await page.click('#new');
  assert.strictEqual((await clips()).length, 0);
  assert.strictEqual(await page.locator('.projects .pack').count(), rows + 1); step('new project: the previous one is kept in the list');
  await page.locator('.projects .pack:not(.current) button:text-is("Delete")').first().click();
  assert.strictEqual(await page.locator('.projects .pack').count(), rows); step('delete a saved project');
  await page.click('#demo-1');
  await page.waitForFunction(() => state.bpm === 128 && state.clips.length > 100 && !document.body.classList.contains('loading'));
  const acid = await page.evaluate(() => ({ title: state.title, end: Core.songBars(state.clips, lenOf), missing: state.clips.filter(c => !buffers[c.sampleId]).length,
    overlaps: state.clips.filter(c => Core.overlapping(state.clips, c, lenOf).length).map(c => c.sampleId + '@' + c.bar) }));
  assert(acid.title.includes('Acid Night') && acid.end === 64 && !acid.missing && !acid.overlaps.length, JSON.stringify(acid));
  await page.evaluate(() => { window.an = ctx.createAnalyser(); master.connect(an); play(48); }); await page.waitForTimeout(800);
  let al = 0; for (let i = 0; i < 10; i++) { al = Math.max(al, await level()); await page.waitForTimeout(50); }
  await page.click('#stop');
  assert(al > 0.1, 'acid night silent ' + al); step(`second demo "Acid Night": 128 BPM, 64 bars, no overlaps, plays (level ${al.toFixed(2)})`);

  // --- song generator ---
  assert(await page.evaluate(() => GENERATOR_STYLES.every(s => [1, 2, 3].every(n =>
    JSON.stringify(generateSong(n, s, id => byId[id]?.bars)) === JSON.stringify(generateSong(n, s, id => byId[id]?.bars))))), 'same seed, same song');
  const written = await page.evaluate(() => { // 120 songs: every written note in range, in the key, a chord tone on each downbeat
    const OFFS = [0, 2, 3, 5, 7, 8, 10], bad = [], parts = new Set(), ends = new Set();
    let fills = 0;
    for (const style of GENERATOR_STYLES) for (let n = 1; n <= 40; n++) {
      const g = generateSong(n, style, id => byId[id]?.bars);
      ends.add(Math.max(...g.song.flat().flatMap(([id, bars]) => bars.map(b => b + (id.startsWith('Mel:') ? 4 : byId[id].bars)))));
      fills += +g.song[1].some(([id]) => /Tom Fill/.test(id));
      for (const m of g.melodies) {
        parts.add(m.name.split(' · ')[1]);
        const used = g.song.flat().some(([id]) => id === 'Mel:' + m.id);
        const chord = b => [0, 2, 4].map(i => (9 + OFFS[(PROGRESSIONS[g.tracks.prog][b] + i) % 7]) % 12);
        const wrong = m.notes.filter(x => x.step < 0 || x.len < 1 || x.step + x.len > 64 || !OFFS.includes(((x.midi - 9) % 12 + 12) % 12) || x.step % 16 === 0 && !chord(x.step >> 4).includes(x.midi % 12));
        const overlap = m.notes.some((x, i) => m.notes.some((y, j) => i !== j && x.midi === y.midi && y.step < x.step + x.len && x.step < y.step + y.len)); // chords: several pitches at once
        if (wrong.length || overlap || !used || !INSTRUMENTS.includes(m.inst)) bad.push({ style, n, name: m.name, inst: m.inst, wrong, overlap, used });
      }
    }
    return { bad: bad.slice(0, 3), parts: [...parts].sort(), ends: [...ends].sort(), fills };
  });
  assert(!written.bad.length && written.parts.join() === 'Arp,Bass,Chords,Hook,Theme' && written.ends.join() === '48,64' && written.fills > 60, JSON.stringify(written));
  step(`over ${await page.evaluate(() => GENERATOR_STYLES.length) * 40} songs: 48 and 64 bars, drum fills in ${written.fills}; written hook, bass, theme, chords and arp in the key, chord tones on the downbeats, all used`);
  const withMel = await page.evaluate(async () => {
    let n = 1; while (generateSong(n, 'Trance', id => byId[id]?.bars).melodies.length < 4) n++;
    const before = state.melodies.length;
    await loadDemo(generateSong(n, 'Trance', id => byId[id]?.bars));
    const mels = state.clips.filter(c => c.sampleId.startsWith('Mel:') && byId[c.sampleId].name.startsWith('Trance #'));
    return { added: state.melodies.length - before, ids: new Set(mels.map(c => c.sampleId)).size, rendered: mels.every(c => buffers[c.sampleId]?.length > 0), title: state.title };
  });
  assert(withMel.added >= 4 && withMel.ids === withMel.added && withMel.rendered, JSON.stringify(withMel));
  step(`"${withMel.title}": its ${withMel.added} written melodies join the library under new ids and are placed in the song`);
  await menu('#projects-open'); await page.click('#new');
  await page.waitForFunction(() => !state.clips.length && !document.body.classList.contains('loading'));
  await page.evaluate(t => [...document.querySelectorAll('.projects .pack')].find(p => p.querySelector('input').value === t) // the name is an input
    .querySelector('button:last-of-type').click(), withMel.title);
  assert.deepStrictEqual(await page.evaluate(t => [state.melodies.filter(m => m.name.startsWith(t)).length, Object.values(byId).filter(s => s.name.startsWith(t)).length], withMel.title), [0, 0]);
  step('deleting the generated project removes its written melodies, no longer used anywhere');
  for (const style of ['Trance', 'House', 'Acid']) {
    const was = await page.textContent('#project-menu > summary');
    await menu('#projects-open'); await page.selectOption('#gen-style', style); await page.click('#generate');
    await page.waitForFunction(([s, was]) => { const t = document.querySelector('#project-menu > summary').textContent; return t !== was && t.startsWith(s + ' #'); }, [style, was]); // set last by openProject
    const gen = await page.evaluate(() => {
      const on = bar => new Set(state.clips.filter(c => c.bar <= bar && bar < c.bar + lenOf(c)).map(c => c.track)).size;
      const drums = bar => state.clips.some(c => c.track < 2 && c.bar <= bar && bar < c.bar + lenOf(c));
      return { end: Core.songBars(state.clips, lenOf), missing: state.clips.filter(c => !buffers[c.sampleId]).map(c => c.sampleId),
        overlaps: state.clips.filter(c => Core.overlapping(state.clips, c, lenOf).length).map(c => c.sampleId + '@' + c.bar),
        intro: on(1), drop: Math.max(...Array.from({ length: 64 }, (_, b) => on(b))), breakNoDrums: Array.from({ length: 56 }, (_, i) => 8 + i).some(b => !drums(b) && on(b)) };
    });
    assert([48, 64].includes(gen.end) && !gen.missing.length && !gen.overlaps.length && gen.intro < gen.drop && gen.drop >= 6 && gen.breakNoDrums, style + ' ' + JSON.stringify(gen));
  }
  const was = await page.textContent('#project-menu > summary');
  await menu('#projects-open');
  await page.evaluate(() => { const b = document.querySelector('#generate'); b.click(); b.click(); });
  await page.waitForFunction(was => document.querySelector('#project-menu > summary').textContent !== was && !document.body.classList.contains('loading'), was);
  assert.deepStrictEqual(await page.evaluate(() => [undoHist.restoring, opening]), [false, false]); step('double click on Generate: one song, undo still works');
  await page.evaluate(() => play(state.clips.find(c => c.track === 4).bar)); await page.waitForTimeout(800); // the lead: in the drops
  let gl = 0; for (let i = 0; i < 10; i++) { gl = Math.max(gl, await level()); await page.waitForTimeout(50); }
  await page.click('#stop');
  assert(gl > 0.1, 'generated song silent ' + gl); step(`generated songs (trance, house, acid): 48 or 64 bars, no overlaps, nothing missing, sparse intro, full drop, break without drums; same seed same song; plays (level ${gl.toFixed(2)})`);
  await menu('#projects-open'); await page.click('#demo-1'); // the tests below start from Acid Night, in A minor
  await page.waitForFunction(() => document.querySelector('#project-menu > summary').textContent.includes('Acid Night') && !document.body.classList.contains('loading'));

  // --- key and chord progression ---
  const ready = () => page.waitForFunction(() => !document.body.classList.contains('loading'));
  const subHz = () => page.evaluate(() => { // zero crossings of Sub Bass (a sine on each bar's root) in its first bar
    const b = buffers['Bass:Sub Bass'], d = b.getChannelData(0), a = Math.round(b.sampleRate * 0.2), e = Math.round(b.sampleRate * 0.7);
    let z = 0; for (let i = a + 1; i < e; i++) if (d[i - 1] < 0 && d[i] >= 0) z++;
    return z / ((e - a) / b.sampleRate);
  });
  assert(Math.abs(await subHz() - 110) < 3);
  await page.selectOption('#key', '3'); await page.waitForFunction(() => state.key === 3); await ready();
  assert(Math.abs(await subHz() - 130.8) < 3, 'C minor root');
  await page.selectOption('#prog', '3'); await page.waitForFunction(() => state.prog === 3); await ready();
  const harm = await page.evaluate(() => [CHORD_NAMES.join(' '), document.querySelector('#prog option').textContent, Math.round(mixer.carrier.frequency.value * 10) / 10]);
  assert.deepStrictEqual(harm, ['Ab Bb Cm Cm', 'Cm Ab Eb Bb', 65.4]);
  assert(Math.abs(await subHz() - 103.8) < 3, 'Ab root'); step('key C minor, chords Ab Bb Cm Cm: loops re-rendered on the new roots, robot on C');
  await page.click('#undo'); await page.waitForFunction(() => state.prog === 0); await ready();
  await page.click('#redo'); await page.waitForFunction(() => state.prog === 3); await ready(); step('key and chords: undo and redo');
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.deepStrictEqual([await page.inputValue('#key'), await page.inputValue('#prog')], ['3', '3']);
  await page.click('#roll-open');
  assert.deepStrictEqual([await page.locator('.roll-keys .key').first().textContent(), await page.locator('.roll-head .chord').first().textContent()], ['C6', '1 · Ab']);
  assert(await page.isHidden('#r-fit')); // a new melody is written over the project's chords
  await page.mouse.click(5, 400); step('kept after reload; the piano roll names notes and chords in C minor');
  await page.evaluate(() => openRoll(state.melodies.find(m => m.id === 4))); // Demo · Theme, written over Am-F-C-G
  assert(await page.isVisible('#r-fit'));
  await page.click('#r-fit');
  assert.deepStrictEqual(await page.evaluate(() => [mel.notes[0].midi, mel.prog, mel.notes.every(n => n.midi >= 45 && n.midi <= 81)]), [65, 3, true]);
  assert(await page.isHidden('#r-fit'));
  await page.click('#r-close'); step('Fit to chords: a melody written over Am-F-C-G moved onto Ab Bb Cm Cm (A becomes F over the F chord)');
  // MIDI keyboard, step entry: the messages a device sends (no real device here); the project is in C minor
  await page.click('#roll-open');
  await page.evaluate(() => {
    rq('#r-midi-box').hidden = rq('.roll-cursor').hidden = false; // as with a keyboard connected
    for (const d of [[0x90, 63, 100], [0x90, 67, 90], [0x80, 63, 0], [0x90, 67, 0], [0x90, 70, 80], [0x80, 70, 0], [0x90, 100, 80], [0x80, 100, 0]]) midiMessage(d);
  });
  const midi = await page.evaluate(() => [mel.notes.map(n => [n.midi, n.step, n.len]).sort((a, b) => a[1] - b[1] || a[0] - b[0]), stepAt, noteName(60)]);
  assert.deepStrictEqual(midi, [[[60, 0, 2], [64, 0, 2], [67, 2, 2], [73, 4, 2]], 6, 'Eb4']);
  step('MIDI keyboard: Eb+G held together = a chord, then Bb, a too-high E moved down into range; each 1/8, the cursor follows');
  await page.keyboard.press('ArrowLeft');
  assert.strictEqual(await page.evaluate(() => stepAt), 4);
  await page.locator('.roll-head .chord').nth(2).click();
  assert.strictEqual(await page.evaluate(() => stepAt), 32);
  if (process.env.B === 'webkit') { // Safari has no Web MIDI: the button explains instead
    await page.click('#r-midi');
    assert((await page.textContent('#r-midi-status')).includes('Chrome, Edge and Firefox'));
  }
  await page.click('#r-close'); step('cursor: ← moves back one step, a click on bar 3 jumps there');

  // --- project files ---
  const [pf] = await Promise.all([page.waitForEvent('download'), menu('#save-file')]);
  const saved = JSON.parse(fs.readFileSync(await pf.path(), 'utf8'));
  const nSaved = await page.evaluate(() => state.clips.length);
  assert(pf.suggestedFilename().endsWith('.glowbeat.json') && saved.glowbeat === 1 && saved.key === 3 && saved.prog === 3 && saved.clips.length === nSaved
    && saved.melodies.map(m => m.id).join() === '7,8', JSON.stringify({ ...saved, clips: saved.clips.length }));
  step(`save to file: ${nSaved} blocks, key, chords and the 2 melodies used`);
  saved.title = 'From a file'; saved.melodies[0].name = 'Shared riff'; // a melody this browser does not have, with a user melody's id (Date.now())
  for (const c of saved.clips) if (c.sampleId === 'Mel:' + saved.melodies[0].id) c.sampleId = 'Mel:1765432100000';
  saved.melodies[0].id = 1765432100000;
  saved.clips.push({ sampleId: 'user:1:mine.wav', track: 0, bar: 0 }, { sampleId: 5, track: 0, bar: 1 }, { sampleId: 'Drum:Kick 4/4', track: 99, bar: 0 });
  const file = path.join(OUT, 'shared.glowbeat.json'); fs.writeFileSync(file, JSON.stringify(saved));
  const mels0 = await page.evaluate(() => state.melodies.length);
  dialogs.length = 0;
  let [fc] = await Promise.all([page.waitForEvent('filechooser'), menu('#open-file')]);
  await fc.setFiles(file);
  await page.waitForFunction(() => state.title === 'From a file'); await ready();
  const opened = await page.evaluate(() => ({ n: state.clips.length, key: state.key, prog: state.prog, mels: state.melodies.length,
    riff: state.clips.some(c => c.sampleId === 'Mel:' + state.melodies.find(m => m.name === 'Shared riff')?.id) }));
  assert.deepStrictEqual(opened, { n: nSaved, key: 3, prog: 3, mels: mels0 + 1, riff: true });
  assert(dialogs.some(m => m.includes('1 blocks use sounds this browser does not have')), dialogs.join());
  step('open file: a new project; new melody added, the identical one reused; unknown and invalid blocks left out');
  fs.writeFileSync(path.join(OUT, 'bad.json'), '{"clips": "nope"}');
  [fc] = await Promise.all([page.waitForEvent('filechooser'), menu('#open-file')]);
  await fc.setFiles(path.join(OUT, 'bad.json')); await page.waitForTimeout(300);
  assert(dialogs.some(m => m.includes('is not a Glowbeat project')) && await page.evaluate(() => state.title) === 'From a file'); step('a file that is not a project: refused, nothing changes');

  // --- share link ---
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window._copied = t; } }, configurable: true }));
  await menu('#share');
  const link = await (await page.waitForFunction(() => window._copied)).jsonValue();
  assert(link.startsWith('https://maku85.github.io/glow-beat/#p=') && link.length < 8000, link.slice(0, 80));
  const pid0 = await page.evaluate(() => state.pid);
  dialogs.length = 0;
  await page.goto('about:blank'); await page.goto(APP + link.slice(link.indexOf('#')));
  await page.waitForFunction(p => state.pid !== p && state.title === 'From a file', pid0); await ready();
  const shared = await page.evaluate(() => [state.clips.length, state.key, state.prog, state.melodies.length, location.hash]);
  assert.deepStrictEqual(shared, [nSaved, 3, 3, mels0 + 1, '']);
  assert(dialogs.some(m => m.startsWith('Open the shared project "From a file"')));
  step(`share link (${link.length} characters): opened after asking, as a new project; melodies not duplicated`);

  // --- filter curve ---
  await page.evaluate(() => { document.querySelector('#arranger').scrollLeft = 0; });
  await page.locator('.fxbtn').nth(2).click(); await page.click('#curve-edit');
  assert(await page.isVisible('.curvebar') && await page.locator('.curve.edit').count() === 1);
  const lane2 = page.locator('.lane.track-row').nth(2);
  await lane2.scrollIntoViewIfNeeded();
  const lb = await lane2.boundingBox(), bw = await page.evaluate(() => BAR_W);
  const pt = (bar, v) => [lb.x + bar * bw + (bar ? 0 : 2), lb.y + (1 - v) * lb.height];
  await page.mouse.click(...pt(0, 0.1)); await page.mouse.click(...pt(8, 0.95));
  await page.mouse.move(...pt(8, 0.95)); await page.mouse.down(); await page.mouse.move(...pt(12, 1), { steps: 5 }); await page.mouse.up();
  const cut = await page.evaluate(() => state.fx[2].cut);
  assert(cut.length === 2 && cut[0][0] === 0 && Math.abs(cut[0][1] - 0.1) < 0.06 && cut[1][0] === 12 && cut[1][1] > 0.94, JSON.stringify(cut));
  step('filter curve: click adds points on bar lines, drag moves them ' + JSON.stringify(cut));
  const bright = await page.evaluate(async () => { // noise through the track: muffled at bar 0, open at bar 12
    const sr = 22050, bs = barSec(), off = new OfflineAudioContext(1, Math.ceil(13 * bs * sr), sr), m = makeMixer(off, off.destination);
    const n = off.createBuffer(1, off.length, sr), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = off.createBufferSource(); s.buffer = n; s.connect(m.tracks[2].vol); s.start(0);
    scheduleFilter(m, 0, 13, 0, bs);
    const o = (await off.startRendering()).getChannelData(0);
    const at = bar => { const a = Math.round(bar * bs * sr), b = a + Math.round(0.3 * sr); let e = 0, dd = 0; for (let i = a + 1; i < b; i++) { e += o[i] ** 2; dd += (o[i] - o[i - 1]) ** 2; } return Math.sqrt(dd / e); };
    return [at(0.1), at(6), at(12.1)].map(x => +x.toFixed(2));
  });
  assert(bright[0] < 0.2 && bright[1] > bright[0] && bright[2] > bright[1] && bright[2] > 0.8, JSON.stringify(bright));
  step('the filter follows the curve in the audio (brightness ' + bright.join(' → ') + ')');
  await page.locator('.cpt').first().click({ button: 'right' });
  assert.strictEqual(await page.evaluate(() => state.fx[2].cut.length), 1);
  await page.click('#undo'); await page.waitForFunction(() => state.fx[2].cut.length === 2); step('right click deletes a point; undo brings it back');
  await page.click('#curve-done');
  assert(await page.isHidden('.curvebar') && await page.locator('.lane.track-row').nth(2).locator('.curve:not(.edit)').count() === 1
    && await page.locator('.fxbtn').nth(2).evaluate(b => b.classList.contains('on')));
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.evaluate(() => state.fx[2].cut.length), 2); step('Done: the curve stays drawn on the track and is saved');
  assert.deepStrictEqual(await page.evaluate(() => readProject({ glowbeat: 1, clips: [], fx: [{ cut: [[4, 0.5], [4, 0.9], [70, 1], [2, 'x'], [1, 2], 'no'] }] }).fx[0].cut), [[1, 1], [4, 0.5]]);
  step('curves from files and links: one point per bar, in range, sorted');

  assert.deepStrictEqual(errors.filter(e => !/decode|Unable to decode/i.test(e)), []); step('no JS errors in the console');
  await browser.close();
})().catch(e => { console.error('✗', e.message, e.stack.split('\n').find(l => l.includes('e2e.js'))); process.exit(1); });
