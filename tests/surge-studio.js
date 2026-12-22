const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    const checks = await page.evaluate(async () => {
      const level = b => { const d = b.getChannelData(0); let pk = 0, sq = 0; for (const x of d) { pk = Math.max(pk, Math.abs(x)); sq += x*x; } return { rms: Math.sqrt(sq/d.length), pk }; };
      const instruments = [];
      for (const inst of INSTRUMENTS.filter(n => n.startsWith('Surge '))) {
        const b = await renderMelody({ inst, bars: 1, notes: [39,51,63,75,87].map((midi,i) => ({ midi, step: i*3, len: 2 })) }, 44100, 140);
        instruments.push({ inst, ...level(b) });
      }
      const loops = [], names = SOUNDS.filter(s => s.name.startsWith('Studio '));
      for (const bpm of [90,124,140]) {
        const rendered = await renderSounds(ctx.sampleRate, bpm);
        for (const s of names) loops.push({ id: s.id, bpm, ...level(rendered[s.id]), duration: rendered[s.id].duration, expected: s.bars*240/bpm });
      }
      const chosen = new Set();
      for (const style of GENERATOR_STYLES) for (let seed=1;seed<=30;seed++) {
        const g = generateSong(seed, style, id => byId[id]?.bars);
        for (const m of g.melodies) if (m.inst.startsWith('Surge ')) chosen.add(style);
      }
      return { instruments, loops, chosen: [...chosen], hits: Object.keys(byId).filter(id => id.startsWith('Drum:Studio ') && id.endsWith('@any')).length };
    });

    assert.strictEqual(checks.instruments.length,8);
    assert(checks.instruments.every(x => x.rms>0.005 && x.pk<1.2));
    assert.strictEqual(checks.loops.length,33);
    assert(checks.loops.every(x => x.rms>0.008 && x.rms<0.3 && x.pk<1.2 && Math.abs(x.duration-x.expected)<0.001));
    assert.strictEqual(checks.hits,4); assert.strictEqual(checks.chosen.length,5);
    await page.click('#settings-open');
    const pack = page.locator('.settings .pack', { hasText: 'Surge Studio' });
    assert(await pack.isVisible());
    await pack.locator('input').uncheck();
    assert.strictEqual(await page.locator('.sample[data-id$="@any"]').filter({hasText:'Studio'}).count(),0);
    await pack.locator('input').check();
    assert.deepStrictEqual(errors,[]);
    console.log('ok: Surge instruments, 11 adaptive loops at three tempos, levels, generator palettes and pack toggle');
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1; });
