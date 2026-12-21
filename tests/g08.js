const { chromium } = require('playwright-core');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../index.html'));
    await page.waitForSelector('body:not(.loading)');
    fs.mkdirSync(path.resolve(__dirname, 'out'), { recursive: true });
    const check = async selector => {
      const problems = await page.locator(selector).evaluateAll(nodes => nodes.filter(n => n.getClientRects().length).flatMap(n => {
        const r = n.getBoundingClientRect();
        if (r.x < -1 || r.y < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || n.scrollWidth > n.clientWidth + 2)
          return [{ id: n.id || n.textContent, rect: [r.x, r.y, r.width, r.height], scroll: [n.scrollWidth, n.clientWidth] }];
        return [];
      }));
      assert.deepStrictEqual(problems, []);
    };
    assert.strictEqual(await page.locator('header .ui-icon').count(), 5);
    assert.strictEqual(await page.locator('#settings-open').textContent(), 'Settings');
    await check('header button, header summary, #deck button, #deck select');
    await page.screenshot({ path: path.resolve(__dirname, 'out/g08-desktop.png') });
    await page.evaluate(() => { state.title = 'W'.repeat(40); markTitle(); });
    // 1280 × 720 at 125% browser zoom has a 1024 × 576 CSS viewport.
    await page.setViewportSize({ width: 1024, height: 576 });
    await check('header button, header summary, #deck button, #deck select');
    await page.click('#project-menu > summary');
    await check('#project-menu button');
    await page.click('#project-menu > summary');
    await page.screenshot({ path: path.resolve(__dirname, 'out/g08-zoom125.png') });
    await page.click('#roll-open');
    assert(await page.locator('#r-fit').isHidden());
    await check('.roll-bar button, .roll-bar select, .roll-bar > input');
    assert.strictEqual(await page.locator('#r-midi .ui-icon').count(), 1);
    await page.screenshot({ path: path.resolve(__dirname, 'out/g08-roll-zoom125.png') });
    await page.click('#r-close');
    // Also check enlarged elements without relying on viewport media queries.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => { document.documentElement.style.zoom = '1.25'; });
    await check('header button, header summary, #deck button, #deck select');
    await page.click('#settings-open');
    assert(await page.locator('.settings').last().isVisible());
    assert.deepStrictEqual(errors, []);
    console.log('ok: SVG labels, 1280x720, 125% effective viewport, long titles, project menu, piano roll and CSS zoom');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
