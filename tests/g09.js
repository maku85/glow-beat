const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    await page.evaluate(() => { state.clips = [{ id: 1, track: 0, bar: 0, sampleId: 'Drum:Kick 4/4' }]; renderClips(); save(); });
    await page.click('#play');
    await page.waitForTimeout(300);
    const start = await page.locator('#playhead').evaluate(n => n.style.left);
    await page.waitForTimeout(300);
    assert.notStrictEqual(await page.locator('#playhead').evaluate(n => n.style.left), start);
    assert((await page.locator('#play').textContent()).includes('Pause'));
    assert.strictEqual(await page.evaluate(() => document.body.style.getPropertyValue('--pulse')), '0');
    assert.strictEqual(await page.locator('.beats .on').count(), 0);
    assert.strictEqual(await page.locator('#play').evaluate(n => getComputedStyle(n).boxShadow), 'none');
    assert(await page.locator('#meter').isVisible());
    await page.waitForFunction(() => parseFloat(document.querySelector('#meter i').style.height) > 0);
    const frame = await page.locator('#spectrum').evaluate(n => n.toDataURL());
    await page.waitForTimeout(200);
    assert.strictEqual(await page.locator('#spectrum').evaluate(n => n.toDataURL()), frame);
    await page.locator('#spectrum-toggle').focus(); await page.keyboard.press('Enter');
    assert(await page.locator('#spectrum').isHidden());
    assert.strictEqual(await page.locator('#spectrum-toggle').getAttribute('aria-expanded'), 'false');
    assert(await page.locator('#meter').isVisible());
    await page.reload(); await page.waitForSelector('body:not(.loading)');
    assert(await page.locator('#spectrum').isHidden());
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert(await page.locator('#spectrum').isHidden()); // preference remains independent
    await page.click('#spectrum-toggle');
    assert(await page.locator('#spectrum').isVisible());
    await page.click('#play');
    await page.waitForFunction(() => document.body.style.getPropertyValue('--pulse') !== '0');
    const activeFrame = await page.locator('#spectrum').evaluate(n => n.toDataURL());
    await page.waitForTimeout(250);
    assert.notStrictEqual(await page.locator('#spectrum').evaluate(n => n.toDataURL()), activeFrame);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.body.style.getPropertyValue('--pulse') === '0');
    assert(await page.locator('#playhead').isVisible());
    assert.deepStrictEqual(errors, []);
    console.log('ok: reduced motion, moving playhead, live meter, paused spectrum, keyboard collapse, reload and live preference changes');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
