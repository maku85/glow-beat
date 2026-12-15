// Renders icon.svg to the PNG icons the web app manifest and iOS need:  node tools/make-icons.js
// Needs Chrome (playwright-core drives it). Full-square variants: iOS and Android mask the corners themselves.
const pw = require('playwright-core');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
const square = svg.replace('rx="14" ', '');
// maskable: Android may cut everything outside the central 80% circle, so the drawing shrinks
const maskable = square.replace('<g fill="none"', '<g transform="translate(32 32) scale(.72) translate(-32 -32)" fill="none"');
const icons = [['icon-192.png', svg, 192], ['icon-512.png', svg, 512], ['maskable-512.png', maskable, 512], ['apple-touch-icon.png', square, 180]];

(async () => {
  const browser = await pw.chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  fs.mkdirSync(path.join(root, 'icons'), { recursive: true });
  for (const [file, src, size] of icons) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<body style="margin:0;background:transparent"><img width="${size}" height="${size}" src="data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}"></body>`);
    await page.screenshot({ path: path.join(root, 'icons', file), omitBackground: true });
    console.log('icons/' + file);
  }
  await browser.close();
})();
