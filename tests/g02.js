const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
require('fs').mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 700 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    await page.evaluate(() => { zoomTo(48); setLoop(null); });
    const ruler = await page.locator('.ruler').boundingBox();
    const y = ruler.y + 13;
    await page.mouse.move(ruler.x + 8 * 48 + 4, y);
    await page.mouse.down();
    await page.mouse.move(ruler.x + 15 * 48 + 4, y, { steps: 8 });
    await page.mouse.up();
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [8, 16]);
    const drag = async (selector, bar) => {
      const box = await page.locator(selector).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(ruler.x + bar * 48, y, { steps: 8 });
      await page.mouse.up();
    };
    await drag('.loop-handle.start', 6);
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [6, 16]);
    await drag('.loop-handle.end', 18);
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [6, 18]);
    await page.locator('.loop-handle.end').focus();
    await page.keyboard.press('ArrowLeft');
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [6, 17]);
    await page.keyboard.press('Home');
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [6, 7]);
    await page.locator('.loop-handle.start').focus();
    await page.keyboard.press('End');
    assert.deepStrictEqual(await page.evaluate(() => loopRange), [6, 7]);
    await page.evaluate(() => {
      state.clips = [{ id: 1, track: 0, bar: 0, sampleId: 'Drum:Kick 4/4' }];
      renderClips(); setLoop([0, 8]); play();
    });
    await page.locator('.loop-handle.end').focus();
    await page.keyboard.press('ArrowLeft');
    assert.deepStrictEqual(await page.evaluate(() => [loopRange, playing.a, playing.len]), [[0, 7], 0, 7]);
    await page.evaluate(() => { stop(0); zoomTo(10); setLoop([8, 16]); });
    const alignment = await page.evaluate(() => ['.ruler', '.energy', '.lane:not(.ruler):not(.energy):not(.add-lane)'].map(sel => {
      const n = document.querySelector(sel), box = n.getBoundingClientRect();
      return { x: box.x, width: box.width, grid: getComputedStyle(n, '::after').backgroundSize };
    }));
    assert.deepStrictEqual(alignment[0], alignment[1]);
    assert.deepStrictEqual(alignment[0], alignment[2]);
    assert(alignment[0].grid.includes('80px') && alignment[0].grid.includes('40px'));
    assert.strictEqual(await page.locator('.ruler .phrase').nth(1).textContent(), '9');
    await page.screenshot({ path: path.resolve(__dirname, 'out/g02.png') });
    await page.locator('.loop-close').tap();
    assert.strictEqual(await page.evaluate(() => loopRange), null);
    assert.deepStrictEqual(errors, []);
    console.log('ok: ruler selection, both handles, keyboard limits, aligned 4/8-bar lines at minimum zoom, touch close');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
