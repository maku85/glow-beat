const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    await page.evaluate(() => openRoll({ id: null, name: 'Harmony checks', inst: 'Supersaw', bars: 8, notes: [
      { midi: 69, step: 0, len: 2 }, { midi: 72, step: 32, len: 2 },
      { midi: 67, step: 36, len: 2 }, { midi: 68, step: 34, len: 2 },
    ] }));
    await page.uncheck('#r-scale');
    assert.strictEqual(await page.locator('.n.root').count(), 2); // C chord is inverted: G is the bass, C is the root
    assert.strictEqual(await page.locator('.n.chord-tone').count(), 1);
    assert.strictEqual(await page.locator('.n.out').textContent(), '!');
    assert((await page.locator('.n.root').last().getAttribute('aria-label')).includes('C5 · Chord root'));
    assert.strictEqual(await page.locator('.n.out').evaluate(n => getComputedStyle(n).borderStyle), 'dashed');
    assert((await page.locator('.n.out').evaluate(n => getComputedStyle(n).backgroundImage)).includes('repeating-linear-gradient'));
    await page.uncheck('#r-chords');
    assert.strictEqual(await page.locator('.hl, .n.root, .n.chord-tone').count(), 0);
    assert.strictEqual(await page.locator('.n.out').count(), 1);
    await page.check('#r-chords');
    await page.setViewportSize({ width: 800, height: 650 });
    const key = page.locator('.roll-keys .key').filter({ hasText: /^C5$/ });
    const before = await key.boundingBox();
    await page.evaluate(() => { const s = rq('.roll-scroll'); s.scrollLeft = 360; s.scrollTop = 120; });
    const after = await key.boundingBox();
    assert(Math.abs(before.x - after.x) < 1);
    assert.strictEqual(await key.evaluate(n => getComputedStyle(n).display), 'block');
    assert(after.y >= (await page.locator('.roll-scroll').boundingBox()).y);
    const gridBox = await page.locator('.roll-grid').boundingBox();
    assert(Math.abs(after.y - (gridBox.y + 9 * 18)) < 1); // C5 row stays aligned
    await page.addStyleTag({ content: '.roll-box { filter: grayscale(1); }' });
    fs.mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
    await page.screenshot({ path: path.resolve(__dirname, 'out/g07-grayscale.png') });
    // Replace the striped G#4 with A4 on the same step.
    await page.mouse.click(gridBox.x + 34 * 22 + 4, gridBox.y + 13 * 18 + 5);
    await page.mouse.click(gridBox.x + 34 * 22 + 4, gridBox.y + 12 * 18 + 5);
    assert.strictEqual(await page.locator('.n.out').count(), 0);
    assert(await page.evaluate(() => mel.notes.some(n => n.midi === 69 && n.step === 34)));
    await page.evaluate(() => { setHarmony(3, 3); state.key = 3; state.prog = 3; draw(); });
    assert((await page.locator('.n.root').filter({ hasText: '◆' }).last().getAttribute('aria-label')).includes('C5'));
    assert.deepStrictEqual(errors, []);
    console.log('ok: inverted roots, chord tones, out-of-scale patterns, chord toggle, sticky names at 800px, grayscale correction and transposition');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
