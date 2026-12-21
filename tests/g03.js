const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    await page.evaluate(() => {
      zoomTo(48);
      state.clips = [
        { id: 1, sampleId: 'Drum:Kick 4/4', track: 0, bar: 4 },
        { id: 2, sampleId: 'Drum:Kick 4/4', track: 0, bar: 5 },
        { id: 3, sampleId: 'Bass:Bass Root', track: 1, bar: 4 },
      ];
      nextId = 4; renderClips(); resetHistory();
    });
    const before = await page.evaluate(() => JSON.stringify(state));
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    const bass = page.locator('.sample[data-id="Bass:Bass Root"]');
    await bass.dispatchEvent('dragstart', { dataTransfer: transfer });
    const over = async (track, bar) => {
      const lane = page.locator('.lane.track-row').nth(track), box = await lane.boundingBox();
      await lane.dispatchEvent('dragover', { dataTransfer: transfer, clientX: box.x + bar * 48 + 4, clientY: box.y + 20 });
    };
    await over(0, 3);
    assert.strictEqual(await page.locator('.drop-preview').count(), 1);
    assert.strictEqual(await page.locator('.drop-replaced').count(), 2);
    assert((await page.locator('.drop-status').textContent()).includes('Bars 4–7 · 4 bars · Replaces 2 clips'));
    assert.strictEqual(await page.evaluate(() => JSON.stringify(state)), before);
    fs.mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
    await page.screenshot({ path: path.resolve(__dirname, 'out/g03.png') });
    await over(0, 6);
    assert.strictEqual(await page.locator('.drop-replaced').count(), 0); // touching the end is allowed
    await over(0, 3);
    const lane = page.locator('.lane.track-row').first(), box = await lane.boundingBox();
    await lane.dispatchEvent('drop', { dataTransfer: transfer, clientX: box.x + 3 * 48 + 4, clientY: box.y + 20 });
    assert.deepStrictEqual(await page.evaluate(() => state.clips.map(c => [c.id, c.track, c.bar])), [[3, 1, 4], [4, 0, 3]]);
    assert.strictEqual(await page.locator('.drop-preview, .drop-replaced').count(), 0);
    assert(await page.locator('.drop-status').isHidden());
    await page.evaluate(() => undo());
    const source = page.locator('.clip[data-id="3"]'), sourceBox = await source.boundingBox();
    await source.dispatchEvent('dragstart', { dataTransfer: transfer, clientX: sourceBox.x + 48 + 4 });
    await over(1, 5); // grab offset of one bar, stays at bar 4
    assert.strictEqual(await page.locator('.drop-preview').evaluate(n => n.style.left), '192px');
    assert.strictEqual(await page.locator('.drop-replaced').count(), 0); // never replace the source itself
    await over(0, 63);
    assert.strictEqual(await page.locator('.drop-preview').evaluate(n => n.style.left), '2880px'); // clamped to 60
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator('.drop-preview, .drop-replaced, .lane.over').count(), 0);
    assert.strictEqual(await page.evaluate(() => JSON.stringify(state)), before);
    await bass.dispatchEvent('dragstart', { dataTransfer: transfer });
    await over(0, 4);
    await page.locator('header').dispatchEvent('dragover', { dataTransfer: transfer });
    assert.strictEqual(await page.locator('.drop-preview, .drop-replaced').count(), 0);
    await bass.dispatchEvent('dragend', { dataTransfer: transfer });
    assert.strictEqual(await page.evaluate(() => dragging), null);
    // Real browser drag-and-drop follows the same placement path.
    await bass.dragTo(page.locator('.lane.track-row').first(), { targetPosition: { x: 8 * 48 + 4, y: 20 } });
    assert(await page.evaluate(() => state.clips.some(c => c.track === 0 && c.bar === 8 && c.sampleId === 'Bass:Bass Root')));
    assert.strictEqual(await page.locator('.drop-preview, .drop-replaced').count(), 0);
    assert.deepStrictEqual(errors, []);
    console.log('ok: preview, replacement stripes, non-mutating hover, drop, undo, source offset, end clamp, cancel and real drag');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
