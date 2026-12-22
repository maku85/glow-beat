const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1400, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    assert.strictEqual(await page.locator('#gen-style option[value="Techno Bounce"]').count(), 0);
    const result = await page.evaluate(() => {
      const bad = [], tempos = new Set(), lengths = new Set();
      // Optional Surge sounds and vocals are excluded from the available library.
      const lib = id => id.startsWith('Vocal:') || id.includes(':Studio ') || byId[id]?.pack || /Tech Beat|Tech Kick/.test(id) ? undefined : byId[id]?.bars;
      for (let seed = 1; seed <= 80; seed++) {
        const g = generateSong(seed, 'Stutter House', lib), notes = Object.fromEntries(g.melodies.map(m => ['Mel:' + m.id, m]));
        if (JSON.stringify(g) !== JSON.stringify(generateSong(seed, 'Stutter House', lib))) bad.push('seed');
        tempos.add(g.bpm);
        if (!g.melodies.some(m => m.name.endsWith(' · Hook')) || !g.melodies.some(m => m.name.endsWith(' · Bass'))) bad.push('parts');
        const end = [];
        g.song.forEach(parts => {
          const used = new Set();
          for (const [id, bars] of parts) for (const bar of bars) {
            const len = notes[id]?.bars ?? lib(id);
            if (!len || bar < 0 || bar + len > 64) bad.push('missing');
            for (let b = bar; b < bar + len; b++) { if (used.has(b)) bad.push('overlap'); used.add(b); }
            end.push(bar + len);
          }
        });
        lengths.add(Math.max(...end));
        for (const m of g.melodies) for (const n of m.notes) {
          if (n.midi < 45 || n.midi > 81 || n.len < 1 || n.step + n.len > 64) bad.push('note');
        }
      }
      return { bad, tempos: [...tempos].sort(), lengths: [...lengths].sort() };
    });
    assert.deepStrictEqual(result, { bad: [], tempos: [124, 128], lengths: [48, 64] });
    await page.click('#project-menu > summary'); await page.click('#projects-open');
    await page.selectOption('#gen-style', 'Stutter House'); await page.click('#generate');
    await page.waitForFunction(() => !opening && state.title.startsWith('Stutter House') && !document.body.classList.contains('loading'));
    assert([124, 128].includes(await page.evaluate(() => state.bpm)));
    await page.evaluate(() => { projectsPanel.hidden = true; play(16); });
    await page.waitForFunction(() => parseFloat(document.querySelector('#meter i').style.height) > 1);
    await page.evaluate(() => stop(0));
    const vocal = await page.evaluate(() => {
      const id = 'Vocal:Stutter Everybody', data = buffers[id].getChannelData(0), step = ctx.sampleRate * barSec() / 16;
      const rms = (a, b) => { const part = data.slice(Math.round(a * step), Math.round(b * step)); return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length); };
      return { duration: buffers[id].duration, expected: barSec() * 4, sound: rms(0.1, 0.6), gap: rms(3, 3.8) };
    });
    assert(Math.abs(vocal.duration - vocal.expected) < 0.001 && vocal.sound > 0.001 && vocal.gap < 0.0001);
    assert(await page.evaluate(() => state.melodies.some(m => m.inst === 'Stutter Keys')));
    assert(await page.evaluate(() => state.clips.some(c => c.sampleId.startsWith('Vocal:Stutter '))));
    await page.evaluate(() => setBpm(state.bpm === 124 ? 128 : 124));
    assert(await page.evaluate(() => Math.abs(buffers['Vocal:Stutter Everybody'].duration - barSec() * 4) < 0.001));

    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(() => exportWav());
    const download = await downloadPromise;
    const out = path.resolve(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
    const wav = path.join(out, 'stutter-house.wav'); await download.saveAs(wav);
    const bytes = fs.readFileSync(wav); let clipped = 0, peak = 0;
    for (let i = 44; i < bytes.length; i += 2) { const sample = Math.abs(bytes.readInt16LE(i)); peak = Math.max(peak, sample); if (sample >= 32767) clipped++; }
    assert(peak > 1000 && clipped / ((bytes.length - 44) / 2) < 0.001, 'WAV levels');
    await page.reload(); await page.waitForSelector('body:not(.loading)');
    assert((await page.locator('#project-menu summary').textContent()).startsWith('Stutter House'));
    assert.deepStrictEqual(errors, []);
    console.log('ok: 80 seeded songs without optional packs, 124/128 BPM, 48/64 bars, UI generation, playback, WAV levels and reload');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
