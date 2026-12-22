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
    const result = await page.evaluate(() => {
      const bad = [], tempos = new Set(), lengths = new Set();
      const lib = id => id.startsWith('Vocal:') || id.includes(':Studio ') || byId[id]?.pack ? undefined : byId[id]?.bars;
      for (let seed = 1; seed <= 80; seed++) {
        const g = generateSong(seed, 'Melodic EDM', lib), melodies = Object.fromEntries(g.melodies.map(m => ['Mel:' + m.id, m]));
        if (JSON.stringify(g) !== JSON.stringify(generateSong(seed, 'Melodic EDM', lib))) bad.push('seed');
        tempos.add(g.bpm);
        for (const part of ['Hook', 'Bass', 'Chords', 'Theme']) if (!g.melodies.some(m => m.name.endsWith(' · ' + part))) bad.push('parts');
        const end = [];
        g.song.forEach(parts => {
          const used = new Set();
          for (const [id, bars] of parts) for (const bar of bars) {
            const len = melodies[id]?.bars ?? lib(id);
            if (!len || bar < 0 || bar + len > 64) bad.push('missing');
            for (let b = bar; b < bar + len; b++) { if (used.has(b)) bad.push('overlap'); used.add(b); }
            end.push(bar + len);
          }
        });
        lengths.add(Math.max(...end));
        for (const m of g.melodies) for (const n of m.notes) {
          if (n.midi < 45 || n.midi > 81 || n.len < 1 || n.step + n.len > 64) bad.push('note');
        }
        if (!g.song[0].some(([id]) => ['Drum:Melodic Beat', 'Drum:Studio Melodic Beat'].includes(id)) || g.song[7].length) bad.push('arrangement');
      }
      return { bad, tempos: [...tempos].sort((a, b) => a - b), lengths: [...lengths].sort() };
    });
    assert.deepStrictEqual(result, { bad: [], tempos: [90, 100], lengths: [48, 64] });
    await page.click('#project-menu > summary'); await page.click('#projects-open');
    await page.selectOption('#gen-style', 'Melodic EDM'); await page.click('#generate');
    await page.waitForFunction(() => !opening && state.title.startsWith('Melodic EDM') && !document.body.classList.contains('loading'));
    assert([90, 100].includes(await page.evaluate(() => state.bpm)));
    assert(await page.evaluate(() => state.melodies.some(m => m.name.endsWith(' · Theme') && ['E-Piano', 'Surge Soft EP'].includes(m.inst))));
    await page.evaluate(() => { projectsPanel.hidden = true; play(16); });
    await page.waitForFunction(() => parseFloat(document.querySelector('#meter i').style.height) > 1);
    await page.evaluate(() => stop(0));
    const downloadPromise = page.waitForEvent('download');
    await page.evaluate(() => exportWav());
    const download = await downloadPromise;
    const out = path.resolve(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
    const wav = path.join(out, 'melodic-edm.wav'); await download.saveAs(wav);
    const bytes = fs.readFileSync(wav); let clipped = 0, peak = 0;
    for (let i = 44; i < bytes.length; i += 2) { const sample = Math.abs(bytes.readInt16LE(i)); peak = Math.max(peak, sample); if (sample >= 32767) clipped++; }
    assert(peak > 1000 && clipped / ((bytes.length - 44) / 2) < 0.001, 'WAV levels');
    await page.evaluate(() => openRoll(state.melodies.find(m => m.name.endsWith(' · Hook'))));
    assert(await page.locator('.roll-grid .n').count() > 0);
    await page.click('#r-close');
    await page.reload(); await page.waitForSelector('body:not(.loading)');
    assert((await page.locator('#project-menu summary').textContent()).startsWith('Melodic EDM'));
    assert.deepStrictEqual(errors, []);
    console.log('ok: 80 seeded Melodic EDM songs, original editable parts, arrangement, playback, WAV levels and reload');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
