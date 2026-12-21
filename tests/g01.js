const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 700 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    await page.evaluate(() => {
      state.clips = Array.from({ length: 32 }, (_, i) => ({ id: i + 1, track: 0, bar: i, sampleId: 'Drum:Kick 4/4' }));
      state.clips.push({ id: 33, track: 1, bar: 0, sampleId: 'Vocal:Yeah', pitch: 7 });
      renderClips();
    });
    const kick = page.locator('.clip').first(), tooltip = page.locator('#clip-details');
    await kick.hover();
    assert(await tooltip.isVisible());
    assert((await tooltip.textContent()).includes('Kick 4/4'));
    assert((await tooltip.textContent()).includes('1 bar · 2.00 s · Pitch 0 semitones'));
    await kick.focus();
    await page.keyboard.press('Escape');
    assert(await tooltip.isHidden());
    await kick.blur();
    await kick.focus();
    assert(await tooltip.isVisible());
    await page.evaluate(() => { arranger.scrollLeft = 10 * BAR_W + 15; });
    await page.waitForFunction(() => document.querySelectorAll('.clip[data-cat=Drum]')[10].classList.contains('rep') === false);
    assert(await page.locator('.clip[data-cat=Drum]').nth(11).evaluate(n => n.classList.contains('rep')));
    assert(await page.locator('.clip[data-cat=Drum]').nth(10).locator('.clip-label').isVisible());
    await page.evaluate(() => { arranger.scrollLeft = 0; });
    const vocal = page.locator('.clip[data-cat=Vocal]');
    await vocal.tap();
    await page.waitForTimeout(600);
    assert(await tooltip.isVisible());
    assert((await tooltip.textContent()).includes('Pitch +7 semitones'));
    assert(await page.locator('.clippanel').isHidden());
    await vocal.tap();
    await page.waitForTimeout(600);
    assert(await page.locator('.clippanel').isVisible());
    assert.deepStrictEqual(errors, []);
    console.log('ok: hover, focus, Escape, scrolling repeated clips, touch details and pitch');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
