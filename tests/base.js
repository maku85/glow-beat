const pw = require('playwright-core');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
// The published version: only the files listed in sw.js (what the Pages workflow publishes), served over http
// as on GitHub Pages, where the app is installable and works offline. npm run e2e:base
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out', 'base');
const FILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/FILES = (\[[^\]]*\])/)[1]);
fs.rmSync(OUT, { recursive: true, force: true });
for (const f of [...FILES, 'sw.js']) { fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f)); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(OUT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!file.startsWith(OUT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
}).listen(0);
const SITE = `http://localhost:${/** @type {import('net').AddressInfo} */ (server.address()).port}/`;

(async () => {
  const browser = process.env.B === 'webkit' ? await pw.webkit.launch() : await pw.chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 700 } });
  const page = await context.newPage();
  const errors = [];
  page.on('response', r => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`)); // a file missing from sw.js FILES
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_FILE_NOT_FOUND|not allowed to load local resource/i.test(m.text()) && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  const step = n => console.log('✓', n);

  await page.goto(SITE);
  await page.waitForSelector('body:not(.loading)', { timeout: 10000 });
  assert.strictEqual(await page.locator('.sample').count(), 107);
  assert.strictEqual(await page.evaluate(() => INSTRUMENTS.filter(i => SAMPLED[i]).length), 13);
  assert.strictEqual(await page.locator('.sample[data-cat=Vocal]').count(), 10); step('base version: 66 built-in sounds + 12 Surge loops + 10 vocals + 11 Surge one-shots + 8 melodies, 13 Surge instruments');
  await page.click('#settings-open');
  assert((await page.locator('.settings .pack', { hasText: 'Surge Factory' }).textContent()).includes('surge-synthesizer.github.io'));
  await page.click('.settings >> text=Close'); step('settings: the Surge pack shows its credit');
  assert(await page.locator('.errors').count() === 0, 'warning banner shown'); step('no warning banner for the missing local assets');

  for (const [i, bpm] of [[0, 140], [1, 128]]) {
    await page.click('#project-menu > summary'); await page.click('#projects-open'); await page.click('#demo-' + i);
    await page.waitForFunction(b => state.bpm === b && state.clips.length > 100 && !document.body.classList.contains('loading'), bpm);
    const r = await page.evaluate(() => ({ missing: state.clips.filter(c => !byId[c.sampleId]).length, vocals: state.clips.filter(c => c.track === 7).length, end: Core.songBars(state.clips, lenOf) }));
    assert(!r.missing && r.vocals >= 6 && r.end === 64, JSON.stringify(r));
    await page.click('.projects >> text=Close');
    step(`demo ${i + 1} opens at ${bpm} BPM with its vocals, 64 bars`);
  }
  await page.evaluate(() => { window.an = ctx.createAnalyser(); master.connect(an); play(48); });
  await page.waitForTimeout(800);
  const lvl = await page.evaluate(() => { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); });
  await page.click('#stop');
  assert(lvl > 0.05, 'silent ' + lvl); step(`it plays (level ${lvl.toFixed(2)})`);

  await page.setInputFiles('#file', [path.join(__dirname, 'media/loop.wav')]);
  await page.waitForFunction(() => document.querySelectorAll('[data-cat=Imported].sample').length === 1);
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert.strictEqual(await page.locator('[data-cat=Imported].sample').count(), 1); step('own samples: imported and kept in this browser after reload');

  await page.click('#lessons-open'); await page.click('.lesson >> text=1. The groove');
  await page.waitForFunction(() => state.bpm === 140 && !document.body.classList.contains('loading'));
  await page.click('text=Show me');
  assert.strictEqual(await page.locator('.lesson .why').count(), 1); step('lessons work with the built-in sounds');

  // installable and offline
  const manifest = await page.evaluate(async () => (await fetch(/** @type {HTMLLinkElement} */ (document.querySelector('link[rel=manifest]')).href)).json());
  assert.strictEqual(manifest.icons.length, 3);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('body:not(.loading)');
  assert(await page.evaluate(() => !!navigator.serviceWorker.controller)); step('manifest and service worker active');
  const library = () => page.evaluate(() => [...document.querySelectorAll('.sample')].map(n => n.dataset.id).join());
  const online = await library();
  await context.setOffline(true);
  await page.reload(); await page.waitForSelector('body:not(.loading)', { timeout: 15000 });
  assert(await library() === online && await page.evaluate(() => INSTRUMENTS.filter(i => SAMPLED[i]).length) === 13);
  await context.setOffline(false);
  errors.splice(0, Infinity, ...errors.filter(e => !/ERR_INTERNET_DISCONNECTED|offline|network/i.test(e)));
  step('offline: the app loads from the cache, same library and instruments as online');

  assert.deepStrictEqual(errors, []); step('no JS errors in the console');
  await browser.close(); server.close();
})().catch(e => { console.error('✗', e.message, e.stack.split('\n').find(l => l.includes('base.js'))); process.exit(1); });
