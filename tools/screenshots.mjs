// Renders the README screenshots (docs/*.png) and the link preview (og.png):  node tools/screenshots.mjs
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
// With upng-js (npm install) the pictures are saved in 256 colours, about a third of the size.
let UPNG = null;
try { UPNG = require('upng-js'); } catch { console.log('no upng-js: saving the pictures full size'); }
async function save(page, name) {
  let png = await page.screenshot();
  if (UPNG) { const img = UPNG.decode(png); png = Buffer.from(UPNG.encode([UPNG.toRGBA8(img)[0]], img.width, img.height, 256)); }
  await writeFile(join(root, name), png);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let body;
  try { body = await readFile(join(root, path === '/' ? 'index.html' : path)); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' });
  res.end(body);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await pw.chromium.launch();
await mkdir(join(root, 'docs'), { recursive: true });
const BOARD = +(process.env.BOARD ?? 53), CARD = +(process.env.CARD ?? 68);

async function open(viewport, deviceScaleFactor, save = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.addInitScript(s => localStorage.setItem('hang-time.v1', JSON.stringify(s)), { met: Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map(k => [k, 1])), sound: false, ...save });
  await page.goto(base);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  return page;
}
const won = async (page, n) => { await page.evaluate(n => { hangTime.openBoard(n); hangTime.hang(hangTime.state.board.sol); hangTime.press(); }, n); await page.waitForFunction(() => hangTime.state.phase === 'won', null, { timeout: 30000 }); await page.waitForTimeout(700); };
const phone = { width: 390, height: 760 };
{
  const page = await open(phone, 2);
  await won(page, BOARD);
  await save(page, 'docs/phone-board.png');
  await page.context().close();
}
{
  const page = await open(phone, 2);
  await page.evaluate(() => hangTime.openFree());
  await page.tap('#drip'); await page.waitForTimeout(4300);
  await save(page, 'docs/phone-free.png');
  await page.context().close();
}
{
  const got = {}; [7, 7, 5, 7, 3, 7, 6, 7, 7, 1, 7, 4, 7, 7, 2, 7, 7, 3].forEach((g, i) => { got[i + 1] = g; });
  const day = { '2027-01-04': { done: true, got: 7 }, '2027-01-05': { done: true, got: 3 }, '2027-01-07': { done: true, got: 7 }, '2027-01-08': { done: true, got: 1 } };
  const page = await open(phone, 2, { got, day, at: 19 });
  await page.clock.setFixedTime(new Date('2027-01-10T10:00:00')); // a Sunday, with a week of days behind it
  await page.tap('#menu'); await page.evaluate(() => { document.getElementById('sheet').scrollTop = 0; });
  await save(page, 'docs/phone-boards.png');
  await page.context().close();
}
// The link preview: the name and one line, and a finished run off the real board.
{
  const page = await open({ width: 900, height: 1400 }, 1);
  await won(page, CARD);
  const shot = await page.evaluate(() => { hangTime.painter.resize(780, 1200, 1); document.getElementById('result').hidden = true; dispatchEvent(new Event('resize')); return hangTime.painter.cv.toDataURL('image/png'); });
  const font = async f => `data:font/woff2;base64,${(await readFile(join(root, 'fonts', f))).toString('base64')}`;
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<style>
    @font-face { font-family: Dela; src: url(${await font('dela-gothic-one.woff2')}); } @font-face { font-family: Barlow; font-weight: 600; src: url(${await font('barlow-600.woff2')}); }
    body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: linear-gradient(180deg, #bd3c2e, #a32a20 40%, #7f1d15); color: #fbeccb; position: relative; }
    h1 { position: absolute; left: 64px; top: 168px; margin: 0; font: 400 108px/1 Dela; text-shadow: 0 5px 0 rgba(60, 6, 0, .5); }
    p { position: absolute; left: 68px; top: 416px; margin: 0; width: 470px; font: 600 33px/1.3 Barlow; text-wrap: balance; }
    img { position: absolute; right: 46px; top: -${process.env.CROP ?? 166}px; width: 560px; border-radius: 10px; box-shadow: 0 14px 40px rgba(40, 4, 0, .6); }
  </style><h1>Hang<br>Time</h1><p>Hang tools on a peg board to steer a ball bearing into a coffee can.</p><img src="${shot}">`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  await save(page, 'og.png');
  await page.context().close();
}
await browser.close();
server.close();
console.log('screenshots written');
