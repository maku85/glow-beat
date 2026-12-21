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
      state.clips = [{ id: 1, track: 0, bar: 0, sampleId: 'Drum:Kick 4/4' }];
      renderClips(); resetHistory();
    });
    const heads = page.locator('.head.track-row'), lanes = page.locator('.lane.track-row');
    const mute = heads.nth(0).locator('.mute'), solo = heads.nth(1).locator('.solo');
    await mute.focus();
    assert(await heads.nth(0).evaluate(n => n.classList.contains('track-selected')));
    await page.keyboard.press('Space');
    assert.strictEqual(await mute.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(await page.evaluate(() => playing), null);
    assert.strictEqual(await heads.nth(0).locator('.tname').evaluate(n => getComputedStyle(n).textDecorationLine), 'line-through');
    await solo.focus(); await page.keyboard.press('Space');
    assert.strictEqual(await solo.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(await solo.evaluate(n => getComputedStyle(n).borderStyle), 'double');
    assert((await lanes.nth(0).getAttribute('aria-label')).includes('Excluded by solo'));
    await heads.nth(2).locator('.fxbtn').focus(); await page.keyboard.press('Enter');
    assert(await page.locator('.fxpanel input').first().evaluate(n => n === document.activeElement));
    await page.locator('.fxpanel input[type=range]').first().fill('0.4');
    const fx = heads.nth(2).locator('.fxbtn');
    assert((await fx.getAttribute('aria-label')).includes('active'));
    assert.strictEqual(await fx.evaluate(n => getComputedStyle(n, '::after').width), '5px');
    await page.keyboard.press('Escape');
    assert(await fx.evaluate(n => n === document.activeElement));
    await page.keyboard.press('Enter');
    await page.locator('#curve-edit').focus(); await page.keyboard.press('Enter');
    assert(await heads.nth(2).evaluate(n => n.classList.contains('track-editing')));
    assert((await heads.nth(2).locator('.track-marker').textContent()).includes('✎'));
    assert.strictEqual(await lanes.nth(2).evaluate(n => getComputedStyle(n).outlineStyle), 'dashed');
    assert(await page.locator('#curve-done').evaluate(n => n === document.activeElement));
    await page.addStyleTag({ content: 'body { filter: grayscale(1); }' });
    fs.mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
    await page.screenshot({ path: path.resolve(__dirname, 'out/g04-grayscale.png') });
    await page.keyboard.press('Enter');
    assert.strictEqual(await page.locator('.track-editing').count(), 0);
    assert(await fx.evaluate(n => n === document.activeElement));
    await page.evaluate(() => undo());
    assert.strictEqual(await page.locator('.mute').first().getAttribute('aria-pressed'), 'true');
    assert.strictEqual(await heads.nth(1).locator('.solo').getAttribute('aria-pressed'), 'false'); // track restore resets listening solo
    await page.reload(); await page.waitForSelector('body:not(.loading)');
    assert.strictEqual(await page.locator('.mute').first().getAttribute('aria-pressed'), 'true');
    assert.strictEqual(await page.locator('.track-editing, .track-selected').count(), 0);
    assert.deepStrictEqual(errors, []);
    console.log('ok: keyboard selection, mute, solo, FX, edit state, grayscale styles, focus return, undo and reload');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
