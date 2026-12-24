// Uses the app in Chromium through the real page:  node test/e2e.mjs  (needs Playwright)
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { SET } from '../js/boards.js';
import { DAILY, DAY_ONE } from '../js/daily.js';
import { unpack } from '../js/code.js';
import { TUNES } from '../js/tunes.js';
import { RING } from '../js/sim.js';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
// The server answers the way GitHub Pages does: a browser may keep each file for ten minutes, and asks again by its
// ETag. `net` is the connection: 'up', 'down' (the server drops every connection), 'stalled' (a train, a captive
// wifi: it takes each request and holds on to it), 'files stalled' (it answers for a page, then holds on to the files
// the page loads) or 'scripts stalled' (it holds on to the scripts only). With `release` set it serves the next
// release (see the end); with `release` 'files', a next release that changes the css and js but not index.html.
let net = 'up', release = false;
const held = [];
let lastAsked = 0;
const server = createServer((req, res) => {
  lastAsked = Date.now();
  const path = new URL(req.url, 'http://x').pathname;
  if (net === 'down') { req.socket.destroy(); return; }
  if (net === 'stalled' || (net === 'files stalled' && !/(\/|\.html)$/.test(path)) || (net === 'scripts stalled' && path.endsWith('.js'))) {
    held.push([req, res]);
    return;
  }
  serve(req, res);
}).listen(0);
async function serve(req, res) {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  let body;
  try { body = await readFile(join(root, path)); } catch { res.writeHead(404); res.end(); return; }
  if (release && path === '/sw.js') body = Buffer.from(String(body).replace(/const FILES = '[0-9a-f]*'/, "const FILES = 'next'"));
  else if (release && /\.(css|js)$/.test(path)) body = Buffer.concat([body, Buffer.from('\n/* the next release */\n')]);
  if (release === true && path === '/index.html') body = Buffer.concat([body, Buffer.from('<!-- the next release -->\n')]);
  const etag = `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;
  const head = { etag, 'cache-control': 'max-age=600', 'content-type': TYPES[extname(path)] || 'text/html' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return; }
  res.writeHead(200, head);
  res.end(body);
}
const base = `http://localhost:${server.address().port}/`;
// The connection comes back: the held requests are answered (as things are now, before `release` next changes).
// It also waits until the page has stopped asking, so nothing it had queued up lands in the next check.
const unstall = async () => {
  net = 'up';
  await Promise.all(held.splice(0).map(([req, res]) => serve(req, res)));
  for (const end = Date.now() + 10000; Date.now() - lastAsked < 500 && Date.now() < end;) await new Promise(r => setTimeout(r, 100));
};
// Waits for ok() to come true, for up to ms, or fails saying what didn't happen.
const until = async (ok, ms, what) => {
  for (const end = Date.now() + ms; !(await ok());) { assert.ok(Date.now() < end, what); await new Promise(r => setTimeout(r, 100)); }
};

const browser = await pw.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', e => problems.push(e.message));
page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
page.on('requestfailed', r => problems.push('failed: ' + r.url()));
page.on('request', r => { if (!r.url().startsWith(base)) problems.push('left the site: ' + r.url()); });

await page.goto(base);
await page.evaluate(() => document.fonts.ready);

// ---- Playing it, with a finger ----
const cdp = await ctx.newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
const at = (x, y) => page.evaluate(([x, y]) => { const b = document.getElementById('wall').getBoundingClientRect(), k = b.width / 12.84; return [b.left + (x + 0.42) * k, b.top + (y + 1.3) * k]; }, [x, y]);
const state = () => page.evaluate(() => { const s = hangTime.state; return { mode: s.mode, id: s.id, phase: s.phase, up: s.up.map(t => ({ ...t })), sel: s.sel?.k ?? null, bag: [...s.board.bag], sol: s.board.sol.map(t => ({ ...t })), say: document.getElementById('say').textContent, got: s.save.got }; });
const middle = async sel => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
async function swipe(from, to, steps = 8) {
  await touch('touchStart', ...from);
  for (let i = 1; i <= steps; i++) await touch('touchMove', from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
  await page.waitForTimeout(120); // let go at rest, as a hand does: Chromium reads a sudden stop as a flick, and eats the next tap
  await touch('touchMove', to[0], to[1] + 1);
  await touch('touchEnd');
  await page.waitForTimeout(60);
}
const landed = () => page.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 });
const breath = (p = page) => p.waitForTimeout(400); // a tap in the same breath as the last one does nothing: see soon() in js/app.js

// Board 1 does what it says: drag the wrench up onto its outline, let go, tap Drop, and it's in. The wrench comes out of
// the drawer sloping the other way.
let s = await state();
assert.deepEqual([s.mode, s.id, s.up.length, s.say], ['board', '1', 0, 'Drag the wrench up onto its outline, then tap Drop.']);
const want = s.sol[0];
// A finger holds a tool from the drawer by its middle, and a hole and a half below it. A wrench's middle is 1.5 along
// from its hook.
const middleOfWrench = t => { const [x, y] = RING[t.r], l = Math.hypot(x, y); return [t.c + 0.5 + 1.5 * x / l, t.row + 0.5 + 1.5 * y / l]; };
{ const [x, y] = middleOfWrench(want); await swipe(await middle('#drawer button'), await at(x, y + 1.5)); }
s = await state();
assert.deepEqual(s.up, [want], 'on its outline, and swung to match');
assert.equal(s.sel, 'wrench', 'and selected');
assert.equal(await page.locator('#drawer button.out').count(), 1, 'the drawer is empty');
await page.tap('#drop');
assert.equal((await state()).phase, 'run');
await landed();
s = await state();
assert.equal(s.phase, 'won');
assert.equal(s.got[1], 7, 'with all three washers');
assert.match(await page.locator('#result').innerText(), /In the can, washers and all/);
// Done again, it says how many drops the first time took.
await breath(); await page.tap('#result .plain'); await breath(); await page.tap('#drop'); await landed();
assert.match(await page.locator('#result p').innerText(), /^Drop 2\. First time: drop 1\.$/);
await page.tap('#menu'); assert.match(await page.locator('.tags button').first().getAttribute('aria-label'), /first time on drop 1$/); await page.tap('.close');
await breath(); await page.tap('#result .big');
s = await state();
assert.deepEqual([s.id, s.phase], ['2', 'hang']);

// Nothing hung: it lands on the bench, and says so, with a chalk line left behind.
await breath(); await page.tap('#drop');
await landed();
s = await state();
assert.equal(s.phase, 'hang');
assert.ok(s.say.length > 10, 'it says what happened');
assert.ok(await page.evaluate(() => hangTime.state.chalk.length > 20), 'the chalk line is there');

// Tap a tool on the wall to select it, and again to swing it one hole on; drag it back to the drawer to take it down.
await page.evaluate(() => hangTime.hang([{ ...hangTime.state.board.sol[0], c: 4, row: 6, r: 1, f: 0 }]));
const on = await at(6, 7);
await touch('touchStart', ...on); await touch('touchEnd'); await page.waitForTimeout(60);
assert.equal((await state()).up[0].r, 1); assert.ok((await state()).sel);
await touch('touchStart', ...on); await touch('touchEnd'); await page.waitForTimeout(60);
assert.equal((await state()).up[0].r, 2, 'a second tap swings it');
await swipe(on, await middle('#drawer'));
assert.equal((await state()).up.length, 0, 'dragged back to the drawer');

// The keyboard can do all of it.
await page.focus('#drawer button'); await page.keyboard.press('Enter');
s = await state(); assert.equal(s.up.length, 1, 'Enter hangs a tool');
await page.focus('#wall'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('r');
const k = await state(); assert.equal(k.up[0].c, s.up[0].c + 1); assert.notEqual(k.up[0].r, s.up[0].r);
await page.keyboard.press('Delete'); assert.equal((await state()).up.length, 0);

// The outline button paints one tool's place at a time.
const lines = await page.evaluate(() => hangTime.state.save.lines[2] ?? 0);
await page.tap('#hint');
assert.equal(await page.evaluate(() => hangTime.state.save.lines[2]), lines + 1);

// What's hanging is still there after a reload.
await page.evaluate(() => hangTime.hang([{ ...hangTime.state.board.sol[0], c: 4, row: 6, r: 1, f: 0 }]));
await page.reload(); await page.waitForFunction(() => window.hangTime);
s = await state(); assert.deepEqual([s.id, s.up.length, s.up[0].c], ['2', 1, 4]);

// A save from the first release opens with every washer it had. A board that has been remade since is bare: no tools and
// no outlines from the old one, and it's the first drop again.
{
  const old = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
  const p = await old.newPage(), first = await readFile(join(root, 'test/save-first-release.json'), 'utf8'), was = JSON.parse(first);
  p.on('pageerror', e => problems.push(e.message));
  await p.goto(base + 'icon.svg'); await p.evaluate(s => localStorage.setItem('hang-time.v1', s), first);
  await p.goto(base); await p.waitForFunction(() => window.hangTime);
  const kept = () => p.evaluate(() => JSON.parse(localStorage.getItem('hang-time.v1')));
  assert.deepEqual((await kept()).got, was.got, 'the washers'); assert.equal((await kept()).set, SET);
  assert.deepEqual(await p.evaluate(() => [hangTime.state.id, hangTime.state.up.length, hangTime.state.save.lines[13]]), ['13', 1, 2], 'board 13 as it was left');
  await p.evaluate(() => hangTime.openBoard(20));
  assert.deepEqual(await p.evaluate(() => [hangTime.state.up.length, hangTime.state.save.lines[20] ?? 0]), [0, 0], 'board 20 is a new one');
  await p.evaluate(() => { hangTime.hang(hangTime.state.board.sol); hangTime.press(); });
  await p.waitForFunction(() => hangTime.state.phase === 'won', null, { timeout: 25000 });
  assert.match(await p.locator('#result p').innerText(), /^First drop\./);
  await p.reload(); await p.waitForFunction(() => window.hangTime);
  assert.deepEqual((await kept()).got, { ...was.got, 20: 7 });
  await old.close();
}

// ---- What's kept ----
// A browser of its own, with a save in it (or the text of one). `before` runs before the game does, on every page.
const KEY = 'hang-time.v1';
async function visit(save, { url = base, before, ...options } = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block', ...options });
  if (save) await c.addInitScript(([k, s]) => { if (!sessionStorage.there && !localStorage.getItem(k)) localStorage.setItem(k, s); sessionStorage.there = 1; }, [KEY, typeof save === 'string' ? save : JSON.stringify(save)]);
  if (before) await c.addInitScript(before);
  return another(c, url);
}
async function another(c, url = base) { // one more copy of the game in the same browser
  const p = await c.newPage();
  p.on('pageerror', e => problems.push(e.message));
  await p.goto(url); await p.waitForFunction(() => window.hangTime);
  return p;
}
async function finger(p) { // a finger on that page: at() is a place on the wall, in holes
  const c = await p.context().newCDPSession(p);
  const send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
  const at = (x, y) => p.evaluate(([x, y]) => { const b = document.getElementById('wall').getBoundingClientRect(), k = b.width / 12.84; return [b.left + (x + 0.42) * k, b.top + (y + 1.3) * k]; }, [x, y]);
  const middle = async sel => { const b = await p.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const reach = async (from, to, steps = 8) => { await send('touchStart', ...from); for (let i = 1; i <= steps; i++) await send('touchMove', from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps); }; // and not let go yet
  const drag = async (from, to) => { await reach(from, to); await p.waitForTimeout(120); await send('touchMove', to[0], to[1] + 1); await send('touchEnd'); await p.waitForTimeout(60); };
  const tap = async (x, y) => { await send('touchStart', x, y); await send('touchEnd'); await p.waitForTimeout(60); };
  return { send, at, middle, reach, drag, tap };
}
const wallLink = code => '#w=' + encodeURIComponent(code);
const follow = (p, hash) => p.evaluate(h => new Promise(done => { addEventListener('hashchange', () => done(), { once: true }); location.hash = h; }), hash); // tapped, with the game open
const inFree = p => p.evaluate(() => { const s = hangTime.state, shows = id => !document.getElementById(id).hidden; return { id: s.id, up: s.up.map(t => t.k).join(), words: shows('say') ? document.getElementById('say').textContent : '', buttons: shows('loose') }; });
const redrawn = p => p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); // to the size the screen is now
const keptIn = p => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
// For `before`: the frames wait to be run by hand, so what's on screen at any moment is known. step(n) runs n of them, a
// sixtieth of a second apart (or ms), and run() the rest of the drop, and says how many that took.
const byHand = () => {
  let queue = [], now = 0;
  window.requestAnimationFrame = f => queue.push(f);
  window.step = (n = 1, ms = 1000 / 60) => { while (n-- > 0) { now += ms; for (const f of queue.splice(0)) f(now); } return queue.length; };
  window.run = ms => { let n = 0; for (; hangTime.state.phase === 'run' && n < 2000; n++) window.step(1, ms); return n; };
};
async function win(p, n) { // board n with its own answer, or whatever's open
  await p.evaluate(n => { if (n) hangTime.openBoard(n); hangTime.hang(hangTime.state.board.sol); hangTime.press(); }, n);
  await p.waitForFunction(() => hangTime.state.phase === 'won', null, { timeout: 25000 });
  await breath(p);
}

// An old iPhone's browser has no roundRect and doesn't know dvh. Taking those away here is as near as this gets to one.
{
  const p = await visit({ at: 1, met: { free: 1 } }, { before: () => { delete CanvasRenderingContext2D.prototype.roundRect; } });
  await win(p, 1); assert.equal(await p.isVisible('#result'), true); await p.tap('#menu'); await p.tap('.close');
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang(['saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map((k, i) => ({ k, c: 2 + (i % 2) * 6, row: 1 + i * 2, r: 0, f: 0 }))); }); await redrawn(p);
  const drawn = await p.evaluate(() => { const c = document.getElementById('wall'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i + 3]) n++; return n / (d.length / 40); }); assert.ok(drawn > 0.95, `${drawn} of the wall is drawn`);
  await p.context().close();
  const css = await readFile(join(root, 'css/app.css'), 'utf8'); for (const [, before, value] of css.matchAll(/([^;{]*;)?\s*height: ([^;]*dvh[^;]*);/g)) assert.equal(before?.trim(), `height: ${value.replaceAll('dvh', 'vh')};`, 'a height in dvh has the same in vh before it');
}

// The sound starts from a key as well as from a finger, comes back after a phone call has taken it, and sleeps while the page
// is out of sight. The call is made up here: 'interrupted' is Safari's word for it.
{
  const p = await visit({ at: 2, got: { 1: 7 }, met: { wrench: 1 } }, { before: () => {
    window.asked = []; const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor() { super(); asked.push('made'); } get state() { return window.call ? 'interrupted' : super.state; } resume() { asked.push('resume'); window.call = false; return super.resume(); } suspend() { asked.push('suspend'); return super.suspend(); } };
  } });
  const asked = async f => { await p.evaluate(() => { window.asked.length = 0; }); await f(); return p.evaluate(() => window.asked.join()); }, hide = yes => p.evaluate(yes => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => yes }); document.dispatchEvent(new Event('visibilitychange')); }, yes);
  await p.focus('#drawer button'); assert.match(await asked(() => p.keyboard.press('Enter')), /^made/);
  await p.waitForTimeout(300); assert.equal(await asked(() => p.keyboard.press('ArrowRight')), '', 'it’s running');
  await p.evaluate(() => { window.call = true; }); assert.equal(await asked(() => p.tap('#drop')), 'resume'); await breath(p); await p.tap('#drop');
  assert.equal(await asked(() => hide(true)), 'suspend'); assert.equal(await asked(() => hide(false)), 'resume');
  await p.context().close();
  const q = await visit(null, { before: () => { window.made = 0; const AC = window.AudioContext; window.AudioContext = class extends AC { constructor() { super(); window.made++; } }; } });
  await q.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); assert.equal(await q.evaluate(() => window.made), 0, 'not before the first tap');
  await q.context().close();
}

// Two wrenches struck in the same frame are both heard, each at its own place in the frame, and so are two balls that meet.
{
  const p = await visit({ at: 'free', met: { free: 1 } }, { before: `(${byHand})(); window.struck = []; { const set = AudioParam.prototype.setValueAtTime; AudioParam.prototype.setValueAtTime = function (v, t) { if (v > 20) struck.push([Math.round(v), t]); return set.call(this, v, t); }; }` });
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 1, row: 9, r: 0, f: 0, s: 0 }, { k: 'wrench', c: 7, row: 9, r: 0, f: 0, s: 4 }])); await p.tap('#wall', { position: { x: 5, y: 60 } });
  const struck = places => p.evaluate(places => { hangTime.state.balls.length = 0; for (const at of places) { hangTime.press(); Object.assign(hangTime.state.balls.at(-1), at); } window.struck.length = 0; for (let i = 0; i < 40 && !window.struck.length; i++) step(); return window.struck.slice(); }, places);
  const both = await struck([{ x: 2.5, y: 6.12 }, { x: 8.5, y: 6.22 }]), at = hz => both.find(([f]) => f === hz)?.[1]; assert.ok(at(784) && at(440), `both: ${both}`); assert.ok(at(784) > at(440) && at(784) - at(440) < 1 / 60, 'the higher ball a moment later');
  const met = await struck([{ x: 5, y: 5, vx: 3 }, { x: 6.5, y: 5, vx: -3 }]); assert.ok(met.length && !met.some(([f]) => f === 659), `two balls: ${met}`);
  // In the can: the rattle and two notes where that's a win, and one beat on the lowest wrench's note in Free hang, where it comes round all the time.
  const inCan = () => p.evaluate(() => { const { x, y } = hangTime.state.board.can, b = hangTime.state.balls.at(-1); Object.assign(b, { x, y: y - 0.9, vx: 0, vy: 6 }); struck.length = 0; for (let i = 0; i < 20 && b.state !== 'can'; i++) step(); const all = struck.map(([f]) => f); return [b.state, ...[440, 620, 523, 784].map(f => all.filter(x => x === f).length)].join(); });
  await p.evaluate(() => { hangTime.state.balls.length = 0; hangTime.hang([]); hangTime.press(); step(); }); assert.equal(await inCan(), 'can,1,0,0,0');
  await p.evaluate(() => { hangTime.openBoard(2); hangTime.hang([]); hangTime.press(); step(); }); assert.equal(await inCan(), 'can,0,3,1,1', 'on a board');
  await p.context().close();
}

// Free hang is an instrument, so there a wrench says its own note, once, each time it's hung, moved, swung or picked. Nothing
// else does, and nothing on a board.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2||||', met: { free: 1, wrench: 1 } }, { before: () => { window.notes = []; const set = AudioParam.prototype.setValueAtTime; AudioParam.prototype.setValueAtTime = function (v, t) { if ([784, 659, 587, 523, 440].includes(Math.round(v))) notes.push(Math.round(v)); return set.call(this, v, t); }; } }), hand = await finger(p);
  const heard = async f => { await p.evaluate(() => { notes.length = 0; }); await f(); return p.evaluate(() => notes.join()); }, key = k => () => p.keyboard.press(k), tile = n => p.locator('#drawer button').nth(n);
  assert.equal(await heard(() => tile(0).tap()), '784', 'the 10 mm'); assert.equal(await heard(() => tile(3).tap()), '523', 'the 17 mm'); assert.equal(await heard(() => p.evaluate(() => document.querySelector('#drawer [data-k="saw"]').click())), '', 'a handsaw'); await p.keyboard.press('Delete');
  await p.focus('#wall'); for (const [k, note] of [[']', '784'], [']', '523'], ['r', '523'], ['ArrowDown', '523'], [']', ''], [']', ''], [']', '784'], ['Delete', '']]) assert.equal(await heard(key(k)), note, `${k}: ${note}`);
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 3, row: 6, r: 0, f: 0, s: 4 }])); const on = await hand.at(5, 6.5);
  assert.equal(await heard(() => hand.tap(...on)), '440', 'a tap picks it'); assert.equal(await heard(() => hand.tap(...on)), '440', 'and swings it'); assert.equal(await heard(() => hand.drag(on, [on[0], on[1] + 90])), '440', 'dragged');
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 3, row: 6, r: 0, f: 0, s: 4 }])); await hand.tap(...on); const [hx, hy] = await hand.at(3.5 + 5.5, 6.5); assert.equal(await heard(() => hand.drag([hx, hy], [hx - 40, hy + 100])), '440', 'round by the handle'); assert.ok(await p.evaluate(() => hangTime.state.up[0].r > 1));
  await p.evaluate(() => hangTime.openBoard(1)); await p.focus('#drawer button'); assert.equal(await heard(async () => { for (const k of ['Enter', 'r', 'ArrowDown', ']']) await p.keyboard.press(k); }), '', 'on a board'); assert.equal(await p.evaluate(() => hangTime.state.sel?.k), 'wrench');
  await p.context().close();
}

// Measured, since nobody hears it: five wrenches at once don't crackle, the can is the loudest thing there is, and through
// something like a phone's speaker, which has nothing under 350 Hz, a refusal and a miss can still be heard beside a wrench.
{
  const p = await visit(), level = f => p.evaluate(async f => { // decibels: the peak, and the loudest tenth of a second on the phone
    const RATE = 48000, listen = async make => { const O = new OfflineAudioContext(1, RATE * 2, RATE); Object.defineProperty(O, 'state', { get: () => 'running' }); await make(O); return (await O.startRendering()).getChannelData(0); };
    const heard = await listen(async O => { window.AudioContext = function () { return O; }; const snd = await import('./js/sound.js?' + Math.random()); snd.wake(); O.suspend(0.5).then(() => { (0, eval)(f)(snd); O.resume(); }); }); // not at the very start: a compressor takes a moment to open
    const phone = await listen(O => { const b = O.createBuffer(1, heard.length, RATE), s = O.createBufferSource(); b.copyToChannel(heard, 0); s.buffer = b; let end = s; for (let i = 0; i < 2; i++) { const h = O.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = 350; end = end.connect(h); } end.connect(O.destination); s.start(); });
    let most = 0; for (let i = 0; i + 4800 < phone.length; i += 480) { let e = 0; for (let j = i; j < i + 4800; j++) e += phone[j] ** 2; most = Math.max(most, e / 4800); }
    return [20 * Math.log10(heard.reduce((a, v) => Math.max(a, Math.abs(v)), 0)), 10 * Math.log10(most)];
  }, f);
  const [five] = await level('s => { for (let i = 0; i < 5; i++) s.hit("steel", 17, { s: i }, i); }'); assert.ok(five < -1, `five wrenches peak at ${five} dBFS`);
  const [, wrench] = await level('s => s.hit("steel", 7, { s: 1 }, 0)'), [, says] = await level('s => s.note(1)'), [, beat] = await level('s => s.tonk()'), [, hard] = await level('s => s.hit("steel", 14, { s: 1 }, 0)'), [, can] = await level('s => s.landed(false)'), [, no] = await level('s => s.nope()'), [, bench] = await level('s => s.hit("pine", 24, null, -3)');
  assert.ok(can > hard && no > wrench - 16 && bench > wrench - 6, JSON.stringify({ wrench, hard, can, no, bench })); assert.ok(says < wrench && says > wrench - 6 && beat < wrench - 4, JSON.stringify({ wrench, says, beat })); // and Free hang's own two, under the tune
  await p.context().close();
}

// Two copies open at once, the installed one and a tab: a tap in the one that's behind takes nothing away.
{
  const a = await visit(); await win(a, 1);
  const b = await another(a.context());
  await a.bringToFront(); await win(a, 2); await win(a, 3);
  await b.bringToFront(); await b.tap('#sound');
  assert.deepEqual((await keptIn(b)).got, { 1: 7, 2: 7, 3: 7 }, 'the washers won in the other copy');
  assert.deepEqual(await b.evaluate(() => [hangTime.state.save.got[3], hangTime.state.save.sound]), [7, false]);
  // What's hanging is as it was last left, in both.
  await b.evaluate(() => { hangTime.openBoard(3); hangTime.hang([]); });
  await a.bringToFront(); await a.evaluate(() => { hangTime.openBoard(3); });
  await b.bringToFront(); await b.evaluate(() => hangTime.hang(hangTime.state.board.sol));
  await a.waitForFunction(() => hangTime.state.up.length === 1);
  await a.bringToFront(); await a.tap('#sound');
  assert.ok((await keptIn(a)).up[3].length > 3, 'the other copy’s tools are still up');
  await a.context().close();
}

// A save with something wrong in it still opens. One that can't be read at all is put by, not written over.
for (const [bad, id] of [['{"at":13,"got":null,"up":null,"lines":null,"drops":null,"met":null,"day":null}', '13'], ['{"at":13,"got":{"1":7},"up":{"13":5}}', '13'], ['{"at":13.5,"got":{"1":7}}', '14'], ['{"at":13,"got":{"1":7,"2":', '1']]) {
  const p = await visit(bad);
  assert.equal(await p.evaluate(() => hangTime.state.id), id, bad);
  await p.tap('#drop'); assert.equal(await p.evaluate(() => hangTime.state.phase), 'run'); await breath(p); await p.tap('#drop');
  await p.tap('#menu'); assert.equal(await p.isVisible('#sheet .card'), true);
  assert.equal(await p.evaluate(k => localStorage.getItem(k), KEY + '.damaged'), id === '1' ? bad : null);
  await p.context().close();
}

// What was won is kept twice: a save that lost its end, or that a tab of the first release has written over with what it knew,
// opens with all of its washers and its days.
for (const how of ['cut in half', 'written over']) {
  const p = await visit(); for (const n of [1, 2, 3]) await win(p, n); await p.evaluate(() => hangTime.openDay()); await win(p); const was = await keptIn(p); assert.deepEqual(was.got, { 1: 7, 2: 7, 3: 7 });
  await p.evaluate(([k, how]) => { const s = localStorage.getItem(k), { got, day, won, set, last, ...old } = JSON.parse(s); localStorage.setItem(k, how === 'cut in half' ? s.slice(0, s.length / 2) : JSON.stringify({ ...old, at: 2, got: { 1: 7 }, day: {} })); }, [KEY, how]);
  await p.reload(); await p.waitForFunction(() => window.hangTime); const now = await keptIn(p); assert.deepEqual([now.got, now.won, now.day], [was.got, was.won, was.day], how);
  await p.context().close();
}

// The whole game as one HTML file (tools/build.mjs) plays the same and keeps the same: what was won, and a wall that has been
// changed more than once.
{
  execSync(`"${process.execPath}" tools/build.mjs`, { cwd: root });
  const p = await visit(null, { url: pathToFileURL(join(root, 'dist/hang-time.html')).href }); await win(p, 1); await p.evaluate(() => hangTime.openBoard(2)); await p.tap('#drawer button');
  const now = () => p.evaluate(() => [hangTime.state.up.map(t => t.r).join(), JSON.stringify(hangTime.state.save.got), Object.keys(localStorage).sort().join()]), hung = await now(); for (let i = 0; i < 2; i++) await p.tap('[data-do="on"]');
  const was = await now(); assert.notEqual(was[0], hung[0]); assert.deepEqual(was.slice(1), ['{"1":7}', `${KEY},${KEY}.won`]);
  await p.reload(); await p.waitForFunction(() => window.hangTime); await p.evaluate(() => hangTime.openBoard(2)); assert.deepEqual(await now(), was, 'opened again');
  await p.context().close();
}

// Where nothing can be kept, it plays, and says so once.
for (const before of [() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }, () => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } }); }]) {
  const p = await visit(null, { before });
  const said = () => p.locator('#say').innerText(), lost = /^This browser isn’t keeping your boards, so they’ll be gone when you close it\.$/;
  assert.doesNotMatch(await said(), lost);
  await win(p, 1); await p.tap('#result .big'); assert.match(await said(), lost);
  await win(p, 2); await p.tap('#result .big'); assert.doesNotMatch(await said(), lost);
  await p.context().close();
}

// An outline holds a tool: what's let go on it takes its place and its swing.
{
  const p = await visit({ at: 3, got: { 1: 7, 2: 7 }, lines: { 1: 1, 3: 1 }, met: { wrench: 1 } }), hand = await finger(p), { at: spot, drag } = hand, tile = () => hand.middle('#drawer button');
  const up = () => p.evaluate(() => hangTime.state.up.map(t => ({ ...t }))), [line] = await p.evaluate(() => hangTime.state.board.sol), [mx, my] = middleOfWrench(line);
  // Over it by the middle, though the hook is at the other end of it; a hole and a bit away; and by the hook.
  for (const [dx, dy] of [[0, 0], [1.1, 0.9], [-1, 1]]) { await p.evaluate(() => hangTime.hang([])); await drag(await tile(), await spot(mx + dx, my + dy + 1.5)); assert.deepEqual(await up(), [line], `let go ${dx}, ${dy} off`); }
  // From further off it goes where it was put, at its own swing.
  await p.evaluate(() => hangTime.openBoard(3)); await p.evaluate(() => hangTime.hang([])); await drag(await tile(), await spot(mx, my + 4.5)); assert.notDeepEqual(await up(), [line]);
  // One that's up already can be tried a hole over. On the outline's own hole it takes the swing. (It rises a hole and a
  // half above the finger as it's pulled away.)
  await p.evaluate(l => hangTime.hang([{ ...l, row: l.row + 5 }]), line); const grab = async t => spot(...middleOfWrench(t));
  let [t] = await up(); await drag(await grab(t), await spot(middleOfWrench(line)[0], middleOfWrench(line)[1] + 1 + 1.5)); [t] = await up(); assert.deepEqual([t.c, t.row, t.r], [line.c, line.row + 1, line.r]);
  await p.evaluate(l => hangTime.hang([{ ...l, row: l.row + 4, r: (l.r + 23) % 24 }]), line); [t] = await up(); const [gx, gy] = middleOfWrench(t); await drag(await spot(gx, gy), await spot(gx, gy - 4 + 1.5)); assert.deepEqual(await up(), [line]);
  // A tap in the drawer hangs it there too, and so does Enter.
  await p.evaluate(() => hangTime.hang([])); await p.tap('#drawer button'); assert.deepEqual(await up(), [line]);
  await p.evaluate(() => hangTime.hang([])); await p.focus('#drawer button'); await p.keyboard.press('Enter'); assert.deepEqual(await up(), [line]);
  // Board 1, with the wrench swung off its outline or hung somewhere else, says what to do about it.
  const miss = async list => { await p.evaluate(l => { hangTime.hang(l); hangTime.press(); }, list); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); return p.locator('#say').innerText(); };
  await p.evaluate(() => { delete hangTime.state.save.got[1]; hangTime.openBoard(1); }); const [one] = await p.evaluate(() => hangTime.state.board.sol);
  assert.equal(await miss([{ ...one, r: 1 }]), 'Tap the wrench, then pull the yellow handle until it fills the outline.');
  for (const list of [[], [{ ...one, row: one.row + 1, r: 1 }]]) assert.equal(await miss(list), 'Drag the wrench up onto its outline, then tap Drop.');
  // The washers are explained on the first card with one missing, and only there.
  const spoil = n => p.evaluate(n => { hangTime.state.board.washers.splice(0, n, ...Array(n).fill([11.5, 0.5])); }, n), card = () => p.locator('#result p').innerText();
  await p.evaluate(() => { hangTime.state.save.got = { 1: 7 }; hangTime.openBoard(2); }); assert.equal(await p.locator('#say').innerText(), 'Pull the yellow handle, or tap the tool again, to swing it.');
  await spoil(2); await win(p); assert.match(await card(), /drop\. Two washers still up there\. They’re extras\. The outlines go past all three\.$/i);
  await p.evaluate(() => hangTime.openBoard(3)); await spoil(1); await win(p); assert.match(await card(), /\. One washer still up there\.$/, 'one has been painted here');
  await p.context().close();
}

// The outline button doesn't spend a tap on a tool that's hung right already, though it may be turned and flipped so that it
// only comes to the same. Its outline is painted along with the next one that isn't.
{
  const p = await visit({ at: 24, got: { 23: 7 }, met: { wrench: 1, saw: 1, elbow: 1 } }), sol = await p.evaluate(() => hangTime.state.board.sol.map(t => ({ ...t })));
  assert.deepEqual(sol.map(t => t.k), ['saw', 'elbow', 'saw']); assert.equal(sol[1].f, 1); const same = { ...sol[1], r: (sol[1].r + 6) % 24, f: 0 };
  const tap = async (n, list) => { await p.evaluate(([n, l]) => { hangTime.state.save.lines[24] = n; hangTime.hang(l); }, [n, list]); await p.tap('#hint'); return p.evaluate(() => [document.getElementById('say').textContent, hangTime.state.save.lines[24]]); };
  for (const [had, hung, now, said] of [
    [0, [], 1, 'handsaw'], [0, [sol[0]], 2, 'pipe elbow'], [0, [sol[0], sol[1]], 3, 'handsaw'], [0, [sol[0], same], 3, 'handsaw'], [1, [sol[1]], 3, 'handsaw'],
    [0, [sol[1]], 1, 'handsaw'], [0, [{ ...sol[0], r: (sol[0].r + 1) % 24 }], 1, 'handsaw'], [0, [sol[0], { ...same, f: 1 }], 2, 'pipe elbow'], [0, sol, 1, 'handsaw'], [2, sol, 3, 'handsaw'],
  ]) assert.deepEqual(await tap(had, hung), [`Painted an outline for the ${said}.`, now], JSON.stringify([had, hung]));
  assert.deepEqual(await tap(3, sol), ['Every tool has its outline now.', 3]);
  await p.context().close();
}

// Near the frame a tool slides in to the nearest place it fits. Where another tool is in the way it goes back, and Free
// hang says why.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2||||', met: { free: 1 } }), hand = await finger(p), up = () => p.evaluate(() => hangTime.state.up.map(t => [t.k, t.c, t.row].join()));
  const pull = async (kind, x, y) => { await p.evaluate(k => document.querySelector(`#drawer [data-k="${k}"]`).scrollIntoView({ inline: 'center', block: 'nearest' }), kind); await p.waitForTimeout(80); await hand.drag(await hand.middle(`#drawer [data-k="${kind}"]`), await hand.at(x, y)); };
  for (const kind of ['saw', 'hammer', 'elbow', 'gun']) for (const [x, y] of [[11.5, 8], [0.5, 8], [6, 0.5], [12.2, 9], [6, -1]]) {
    await p.evaluate(() => hangTime.hang([])); await pull(kind, x, y);
    assert.equal((await up()).length, 1, `the ${kind} let go at ${x}, ${y}`);
  }
  await p.evaluate(() => hangTime.hang([2, 4, 6, 8, 10].flatMap(c => [3, 5, 7, 9, 11].map(row => ({ k: 'tape', c, row, r: 0, f: 0 }))))); const full = await up(); assert.equal(full.length, 25);
  await pull('wrench', 6, 9); assert.deepEqual(await up(), full); assert.equal((await inFree(p)).words, 'Something’s already hanging there.');
  await p.context().close();
}

// Every kind of tool can be dragged out onto the wall in Free hang, and balls keep coming.
await page.evaluate(() => { hangTime.openFree(); hangTime.hang([]); });
for (const kind of ['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer']) {
  await page.evaluate(k => { hangTime.hang([]); document.querySelector(`#drawer [data-k="${k}"]`).scrollIntoView({ inline: 'center', block: 'nearest' }); }, kind);
  await page.waitForTimeout(80);
  await swipe(await middle(`#drawer [data-k="${kind}"]`), await at(5.5, 9));
  assert.deepEqual((await state()).up.map(t => t.k), [kind], `${kind} out of the drawer`);
}
await page.evaluate(() => { hangTime.openFree(); hangTime.hang(hangTime.state.up.slice(0, 2)); });
await page.evaluate(() => { document.getElementById('beat').value = 0.4; });
await page.tap('#drip'); await page.waitForTimeout(1500);
assert.ok(await page.evaluate(() => hangTime.state.balls.length) >= 2, 'several balls at once');
await page.tap('#drip');

// While balls are falling in Free hang they meet what's to be seen: nothing where a tool was that's in the hand, a tool that's
// being turned at the angle it has now, and however a drag ends, the wall as it is. A hammer nobody touched swings on from
// where it is, and one that's held by its handle waits.
{
  const p = await visit({ at: 'free', free: '5.5|11,16.2||||', met: { free: 1 } }, { before: byHand, deviceScaleFactor: 1 }), hand = await finger(p);
  const hang = list => p.evaluate(l => { hangTime.hang(l); hangTime.press(); step(); }, list), wrench = { k: 'wrench', c: 3, row: 8, r: 0, f: 0, s: 4 }, held = () => p.evaluate(() => hangTime.state.held);
  const matches = () => p.evaluate(async () => { const { World } = await import('./js/sim.js'), { world, up, board } = hangTime.state, what = w => JSON.stringify([w.groups, w.hammers.map(h => [h.px, h.py, h.m, h.segs]), w.magnets, w.guns]); return what(world) === what(new World({ tools: up, can: board.can })); });
  const falls = () => p.evaluate(() => { const b = hangTime.state.balls.at(-1); let up = 0; while (b.state === 'fall' && b.y < 11) { step(); up = Math.min(up, b.vy); } return [Math.abs(b.x - 5.5) < 0.01, up < -1, b.x > 7].join(); }); // straight down, back up again, off to the right
  await hang([wrench]); assert.equal(await falls(), 'true,true,false', 'off the wrench, straight back up');
  await hang([wrench]); await hand.reach(await hand.at(5, 8.5), await hand.at(9, 13)); assert.equal(await held(), true); assert.equal(await falls(), 'true,false,false', 'through the place it was in'); await hand.send('touchEnd'); assert.equal(await held(), false); assert.equal(await matches(), true);
  // Every way a drag can end.
  for (const kind of ['wrench', 'gun', 'magnet', 'hammer']) for (const [how, end] of Object.entries({ 'let go': () => hand.send('touchEnd'), 'Esc': async () => { await p.keyboard.press('Escape'); await hand.send('touchEnd'); }, 'cancelled': () => hand.send('touchCancel'), 'into the drawer': null, 'where it can’t hang': null })) {
    await hang([{ ...wrench, k: kind }, { k: 'tape', c: 9, row: 4, r: 0, f: 0 }]); await hand.reach(await hand.at(3.6, 8.5), how === 'into the drawer' ? await hand.middle('#drawer') : how === 'where it can’t hang' ? await hand.at(9.5, 4.5 + 1.5) : await hand.at(4, 12)); assert.deepEqual([await held(), await matches()], [true, false], `${kind}, held`);
    await (end ?? (() => hand.send('touchEnd')))(); await until(async () => !(await held()), 3000, `${kind}, ${how}: still in the hand`); assert.deepEqual([await held(), await matches(), await p.evaluate(() => hangTime.state.up.length)], [false, true, how === 'into the drawer' ? 1 : 2], `${kind}, ${how}`);
  }
  // By the handle.
  await hang([wrench]); await hand.tap(...await hand.at(5, 8.5)); const turn = async (from, to) => { const [cx, cy] = await hand.at(3.5, 8.5), [x, y] = await hand.at(3.5 + 5.5, 8.5), l = x - cx; if (!from) await hand.send('touchStart', x, y); for (let i = 1; i <= 6; i++) { const a = (from + (to - from) * i / 6) * Math.PI / 180; await hand.send('touchMove', cx + l * Math.cos(a), cy + l * Math.sin(a)); } };
  await turn(0, 27); assert.deepEqual([await held(), await p.evaluate(() => hangTime.state.up[0].r > 0), await matches()], [true, true, true]); await p.evaluate(() => { hangTime.press(); }); assert.match(await falls(), /^false,.*,true$/, 'off down the slope, while it’s held'); await hand.send('touchCancel'); await until(async () => !(await held()), 3000, 'the handle: still in the hand'); assert.deepEqual([await p.evaluate(() => hangTime.state.up[0].r), await matches()], [0, true]);
  // Hammers, with the balls going on.
  const lie = () => p.evaluate(() => { const { x, y } = hangTime.state.world.hammers[0]; return Math.round(Math.atan2(y, x) * 180 / Math.PI); }), near = async (was, what) => { const now = await lie(); assert.ok(Math.abs(now - was) < 12, `${what}: ${was} and then ${now} degrees`); };
  await p.evaluate(() => { hangTime.hang([{ k: 'wrench', c: 6, row: 10, r: 1, f: 0 }, { k: 'hammer', c: 1, row: 3, r: 0, f: 0 }]); document.getElementById('drip').click(); step(900); const P = hangTime.painter, tool = P.tool; P.tool = function (t, o) { if (t.k === 'hammer') window.drawn = o.dir; return tool.call(this, t, o); }; });
  const down = await lie(); assert.ok(Math.abs(down - 90) < 25, `it hangs down: ${down}`);
  await p.focus('#wall'); await p.keyboard.press(']'); await p.keyboard.press('r'); await p.evaluate(() => step()); await near(down, 'after the wrench was swung');
  let was = await lie(); await p.keyboard.press('Control+z'); await p.evaluate(() => step()); await near(was, 'after Undo');
  was = await lie(); await hand.reach(await hand.at(11, 15.6), await hand.at(7, 15.6)); await p.evaluate(() => step()); assert.ok(await p.evaluate(() => hangTime.state.board.can.x) < 9); await near(was, 'after the can slid'); await hand.send('touchEnd');
  was = await lie(); await hand.reach(await hand.at(8, 10.9), await hand.at(9, 6)); await p.evaluate(() => step()); await near(was, 'with the wrench in the hand'); assert.ok(await p.evaluate(() => { const h = hangTime.state.world.hammers[0]; return drawn[0] === h.x && drawn[1] === h.y; }), 'and drawn there'); await hand.send('touchCancel');
  await hand.tap(...await hand.at(3, 3.5)); assert.equal(await p.evaluate(() => hangTime.state.sel?.k), 'hammer'); const [hx, hy] = await hand.at(1.5 + 4.35, 3.5); await hand.send('touchStart', hx, hy); await hand.send('touchMove', hx, hy + 6); await p.evaluate(() => step(20)); assert.equal(await lie(), 0, 'held up'); await hand.send('touchEnd'); await p.evaluate(() => step(20)); assert.ok(await lie() > 15, 'and let go');
  await p.context().close();
}

// Somebody's wall, from a link, has a place of its own: their own wall is never touched, and a reload comes back to the
// one that was sent.
{
  const p = await visit();
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang(hangTime.state.up.slice(0, 5)); });
  const own = (await keptIn(p)).free;
  await p.goto('about:blank'); await p.goto(base + wallLink('5.5|2,16.2|||t4720,m8300|')); await p.waitForFunction(() => window.hangTime);
  assert.deepEqual(await inFree(p), { id: 'guest', up: 'tape,magnet', words: 'Somebody sent you this wall. Press Keep dropping to hear it. Yours is still in Free hang.', buttons: false });
  await p.waitForFunction(() => document.getElementById('say').hidden, null, { timeout: 9000 });
  assert.equal((await inFree(p)).buttons, true, 'and then the buttons are back');
  await p.reload(); await p.waitForFunction(() => window.hangTime);
  assert.deepEqual([(await inFree(p)).id, (await inFree(p)).up], ['guest', 'tape,magnet'], 'a reload loses nothing');
  await p.evaluate(() => hangTime.hang(hangTime.state.up.slice(1)));
  await p.tap('#menu'); assert.deepEqual(await p.locator('.card b').allInnerTexts(), ['Board 1', 'Today’s board', 'Free hang', 'The wall you were sent']);
  await p.tap('.card >> text=Free hang'); assert.deepEqual([(await inFree(p)).id, (await inFree(p)).up.split(',').length], ['free', 5]);
  await p.reload(); await p.waitForFunction(() => window.hangTime);
  const now = await keptIn(p); assert.deepEqual([now.free, now.guest, now.at], [own, '5.5|2,16.2|||m8300|', 'free'], 'their own wall is as it was');
  // Tapped with the game open: over a ball on its way down, and over the list, which Back would have closed.
  await p.evaluate(() => { hangTime.openBoard(2); hangTime.press(); }); assert.equal(await p.evaluate(() => hangTime.state.phase), 'run');
  await follow(p, wallLink('5.5|2,16.2|||t4720|'));
  assert.deepEqual([(await inFree(p)).id, (await inFree(p)).up, await p.evaluate(() => [hangTime.state.phase, hangTime.state.balls.length, location.hash].join())], ['guest', 'tape', 'hang,0,']);
  await p.evaluate(() => hangTime.openBoard(2)); await p.tap('#menu');
  await follow(p, wallLink('5.5|2,16.2|||m8300|'));
  assert.deepEqual([await p.isVisible('#sheet'), (await inFree(p)).up, await p.evaluate(() => document.getElementById('app').inert)], [false, 'magnet', false]);
  await p.tap('#menu'); assert.equal(await p.isVisible('#sheet'), true); await p.goBack(); assert.equal(await p.isVisible('#sheet'), false, 'Back still closes the list');
  // A link that lost its end opens what's left of it, or their own wall when nothing is. Shelves don't come in links.
  for (const cut of ['#w=hello', '#w=%E0%A4%A', '#w=', '#w=5.5%7C2%2C16', wallLink('5.5|2,16.2|||||'), wallLink('5.5|2,16.2|||b2503,p2500|')]) {
    await follow(p, cut); const f = await inFree(p);
    assert.deepEqual([f.id, f.up.split(',').length, f.words], ['free', 5, 'That link was cut short, so here’s your own wall.'], cut);
  }
  assert.equal((await keptIn(p)).guest, '5.5|2,16.2|||m8300|');
  await follow(p, wallLink('5.5|2,16.2|||t4720,m8300|').slice(0, -1)); // in the middle of the last |
  assert.deepEqual([(await inFree(p)).up, (await inFree(p)).words], ['tape,magnet', 'That link was cut short, so some of this wall may be missing.']);
  // Free hang says why something can't be done.
  await p.evaluate(() => { hangTime.openFree(); document.querySelector('#drawer button').click(); }); await p.waitForTimeout(50);
  for (let i = 0; i < 40 && (await inFree(p)).words === ''; i++) await p.evaluate(() => document.querySelector('#drawer [data-k="saw"]').click());
  assert.equal((await inFree(p)).words, 'There’s no room for it.');
  await p.context().close();
}

// Undo takes back whatever was done to the wall, a step at a time, and with Shift the keys do it again.
{
  const p = await visit({ at: 2, got: { 1: 7 }, met: { free: 1 } }), wall = () => p.evaluate(() => hangTime.state.up.map(t => [t.k, t.c, t.row, t.r].join()).join(' '));
  const steps = () => p.evaluate(() => [...hangTime.state.steps, document.getElementById('undo').disabled].join());
  assert.equal(await steps(), '0,0,true');
  const seen = [await wall()], did = async () => { const w = await wall(); assert.notEqual(w, seen.at(-1)); seen.push(w); };
  await p.focus('#drawer button'); await p.keyboard.press('Enter'); await did();
  await p.focus('#wall'); await p.keyboard.press('ArrowRight'); await did(); await p.keyboard.press('r'); await did(); await p.tap('[data-do="on"]'); await did(); await p.tap('[data-do="down"]'); await did();
  assert.equal(await steps(), '5,0,false');
  await p.tap('#undo'); assert.equal(await wall(), seen[4]);
  for (const i of [3, 2, 1, 0, 0]) { await p.keyboard.press('Control+z'); assert.equal(await wall(), seen[i]); }
  assert.equal(await steps(), '0,5,true');
  for (const i of [1, 2, 3]) { await p.keyboard.press('Control+Shift+z'); assert.equal(await wall(), seen[i]); }
  assert.equal((await keptIn(p)).up[2], await p.evaluate(() => hangTime.state.save.up[2])); assert.ok((await keptIn(p)).up[2], 'what undo leaves is what’s kept');
  await p.tap('#drawer button'); await p.keyboard.press('e'); assert.equal((await steps()).slice(0, 4), '4,0,', 'something new, so nothing to do again');
  // It stops a run, and takes the card away after a win. Not while a tool is in the hand.
  await p.tap('#drop'); assert.equal(await p.evaluate(() => hangTime.state.phase), 'run'); await p.tap('#undo'); assert.equal(await p.evaluate(() => hangTime.state.phase), 'hang');
  await win(p); const won = await wall(); await p.tap('#undo'); assert.notEqual(await wall(), won); assert.equal(await p.isVisible('#result'), false);
  const [x, y] = await p.evaluate(() => { hangTime.hang([{ k: 'wrench', c: 4, row: 6, r: 0, f: 0 }]); const b = document.getElementById('wall').getBoundingClientRect(), k = b.width / 12.84; return [b.left + (5.5 + 0.42) * k, b.top + (6.5 + 1.3) * k]; }), held = await steps();
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + 60, { steps: 4 }); await p.keyboard.press('Control+z'); assert.equal(await steps(), held); await p.mouse.up();
  // Another board starts with nothing to undo.
  await p.evaluate(() => hangTime.openBoard(1)); assert.equal(await steps(), '0,0,true');
  // Free hang: Clear can be taken back, and so can the tin and the can.
  await p.evaluate(() => hangTime.openFree()); const full = await wall();
  await p.tap('#clear'); assert.equal(await wall(), ''); await p.tap('#undo'); assert.equal(await wall(), full);
  assert.equal(await p.evaluate(() => hangTime.state.up.length), 7); await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await wall(), full, 'and it’s still there after a reload');
  const pull = async (x0, y0, x1) => { const at = await p.evaluate(xs => { const b = document.getElementById('wall').getBoundingClientRect(), k = b.width / 12.84; return xs.map(([x, y]) => [b.left + (x + 0.42) * k, b.top + (y + 1.3) * k]); }, [[x0, y0], [x1, y0]]); await p.mouse.move(...at[0]); await p.mouse.down(); await p.mouse.move(...at[1], { steps: 5 }); await p.mouse.up(); };
  const ends = () => p.evaluate(() => [hangTime.state.board.drop, hangTime.state.board.can.x].join());
  const first = await ends(); await pull(3.5, -0.8, 6.5); await pull(9, 15.6, 10.5); const then = await ends(); assert.notEqual(first.split(',')[0], then.split(',')[0]); assert.notEqual(first.split(',')[1], then.split(',')[1]);
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); assert.equal(await ends(), first);
  // A long session on a wall of their own: the list stops at two hundred, and the save is no bigger for it.
  await p.evaluate(() => hangTime.hang(hangTime.state.up.slice(1)));
  const size = () => p.evaluate(k => localStorage.getItem(k).length, KEY), before = await size();
  for (let round = 0; round < 3; round++) {
    await p.evaluate(() => { for (let i = 0; i < 250; i++) hangTime.hang(hangTime.state.up.map((t, j) => (j ? t : { ...t, r: (t.r + 1) % 24 }))); });
    assert.equal(await steps(), '200,0,false');
    await p.evaluate(() => { for (let i = 0; i < 250; i++) document.getElementById('undo').click(); }); assert.equal(await steps(), '0,200,true');
  }
  assert.ok(Math.abs(await size() - before) < 8, `the save went from ${before} to ${await size()}`);
  await p.context().close();
}

// With nothing hanging in Free hang there's a button for the wall it starts with, and it goes on to the next built-in tune, round
// and round, while one of those is up as it came. A wall of their own has Share there instead. An empty wall is left empty.
{
  const own = '5.5|10,16.2|||t4720,w65404||0.9', empty = '5.5|10,16.2|||||0.9', [first, second] = TUNES.map(t => t[1]), kept = async () => { const s = await keptIn(p); return s.at === 'free' ? [s.free, s.tune].join('+') : s.guest; };
  const p = await visit({ at: 'free', free: own, freeAt: 5, met: { free: 1 } }, { permissions: ['clipboard-read', 'clipboard-write'] });
  const button = () => p.evaluate(() => { const t = document.getElementById('tune'), s = [...document.querySelectorAll('#loose > *')].filter(e => e.offsetWidth).map(e => e.id || e.className); return [s.join(), t.offsetWidth ? t.innerText.replace(/\s+/, ' ') : '', t.offsetWidth ? t.getAttribute('aria-label') : '', document.getElementById('clear').disabled ? 'nothing to clear' : ''].join(' | '); });
  const mine = 'drip,beat,share,clear |  |  | ', bare = 'drip,beat,tune,clear | First wall | First wall, the one Free hang starts with | nothing to clear', on = n => `drip,beat,tune,clear | Next tune | Next tune: ${TUNES[(n + 1) % TUNES.length][0]} | `, matches = () => p.evaluate(() => hangTime.state.world.tools.length === hangTime.state.up.length && hangTime.state.world.tools.every((t, i) => t === hangTime.state.up[i]));
  assert.equal(await button(), mine); await p.tap('#clear'); await p.tap('#clear', { force: true }); assert.deepEqual([await kept(), await button()], [empty + '+', bare], 'two taps clear it');
  await p.reload(); await p.waitForFunction(() => window.hangTime); assert.deepEqual([await kept(), await button()], [empty + '+', bare], 'and it stays empty'); const { freeAt } = await keptIn(p); assert.ok(freeAt > 5);
  // Each of them comes with its own tin, can and time. Their own wall is as it was, empty, with the time it was cleared at.
  for (let n = 0; n <= TUNES.length; n++) {
    await p.tap('#tune'); const code = TUNES[n % TUNES.length][1], { drop, can, beat, sol } = unpack(code); assert.deepEqual([await kept(), (await keptIn(p)).freeAt, await button()], [`${empty}+${code}`, freeAt, on(n % TUNES.length)]);
    assert.deepEqual(await p.evaluate(() => { const { board, up, steps } = hangTime.state; return [board.drop, board.can.x, +document.getElementById('beat').value, document.getElementById('secs').textContent, up.length, steps[0]]; }), [drop, can.x, beat, beat.toFixed(1) + ' s', sol.length, n + 1]); assert.match(await p.locator('#status').textContent(), new RegExp(`^${TUNES[n % TUNES.length][0]}\\. \\d+ tools up\\.`));
  }
  await p.reload(); await p.waitForFunction(() => window.hangTime); assert.deepEqual([await p.evaluate(() => hangTime.state.up.length), await button()], [unpack(first).sol.length, on(0)], 'it’s up again the next time'); await p.tap('#tune'); assert.equal(await button(), on(1)); await p.tap('#undo'); assert.deepEqual([await kept(), await button()], [`${empty}+${first}`, on(0)], 'one step back');
  // Whatever is done to one makes it theirs: a tool, the speed, the tin. Undone, it's the tune again, and what they had made isn't kept as if it were up.
  for (const change of [() => p.tap('#drawer button').then(() => p.keyboard.press('Escape')), () => p.locator('#beat').fill('0.7'), async () => { const f = await finger(p); await f.drag(await f.at(unpack(first).drop, -0.8), await f.at(6, -0.8)); }]) {
    await change(); const s = await keptIn(p); assert.deepEqual([s.tune, unpack(s.free).sol.length >= unpack(first).sol.length, s.freeAt > freeAt, await button()], ['', true, true, mine]);
    await p.tap('#undo'); const t = await keptIn(p); assert.deepEqual([t.tune, unpack(t.free).sol.length, await button()], [first, 0, on(0)]);
  }
  // By the keys, with balls falling: the focus stays there, what's in the air fades without a sound, and a new ball starts the next one.
  await p.tap('#clear'); await p.tap('#drip'); await p.focus('#tune'); await p.keyboard.press('Enter'); assert.deepEqual([(await keptIn(p)).tune, await matches()], [first, true]); await p.waitForFunction(() => hangTime.state.balls.length > 0); await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(() => { const was = hangTime.state.balls.map(b => b); document.getElementById('tune').click(); return [was.length > 0, was.every(b => b.state !== 'fall'), hangTime.state.balls.length >= was.length, document.activeElement.id, document.getElementById('drip').getAttribute('aria-pressed')]; }), [true, true, true, 'tune', 'true']); assert.equal(await p.evaluate(async () => { document.getElementById('tune').click(); for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); document.getElementById('undo').click(); return hangTime.state.balls.filter(b => b.state === 'fall').length; }), 1, 'at once, and not when the last one’s would have come'); assert.equal(await matches(), true); await p.waitForFunction(() => hangTime.state.balls.length > 0 && hangTime.state.balls.every(b => b.state !== 'out')); assert.equal((await keptIn(p)).tune, second);
  await p.focus('#clear'); await p.keyboard.press('Enter'); assert.deepEqual([await p.evaluate(() => document.activeElement.id), await button()], ['tune', bare]); await p.keyboard.press('Control+z'); assert.equal(await button(), on(1)); for (let i = 0; i < 2; i++) await p.keyboard.press('Control+z'); await p.tap('#drip');
  // It never takes down what somebody has hung, not even in another tab a moment ago.
  await p.evaluate(([k, wall]) => { const s = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...s, free: wall, freeAt: Date.now() + 1000, tune: '' })); document.getElementById('tune').click(); }, [KEY, own]); assert.deepEqual([await kept(), await button(), await p.evaluate(() => hangTime.state.up.length)], [own + '+', mine, 2]);
  await p.focus('#clear'); await p.keyboard.press('Enter'); await p.keyboard.press('Control+z'); assert.deepEqual([await button(), await p.evaluate(() => document.activeElement.id)], [mine, 'share'], 'for the keys too, one button stands in for the other');
  // One that was sent, emptied, has them in its own place. What goes with a link says to listen.
  const copied = async () => { await p.evaluate(() => navigator.clipboard.writeText('')); await p.tap('#share'); await p.waitForFunction(() => document.getElementById('share').textContent === 'Copied'); return (await p.evaluate(() => navigator.clipboard.readText())).split('\n')[0]; };
  assert.equal(await copied(), 'A wall I hung in Hang Time. Press Keep dropping and listen:'); await follow(p, wallLink('5.5|2,16.2|||t4720|')); await p.waitForFunction(() => document.getElementById('say').hidden, null, { timeout: 9000 }); assert.equal(await copied(), 'A wall in Hang Time. Press Keep dropping and listen:');
  await p.tap('#clear'); assert.equal(await button(), bare); await p.tap('#tune'); assert.deepEqual([(await keptIn(p)).guest, (await keptIn(p)).free, (await keptIn(p)).tune], [first, own, '']); await p.tap('#undo'); assert.equal((await keptIn(p)).guest, '5.5|2,16.2||||');
  await p.context().close();
  const q = await visit(null, { url: base + wallLink('5.5|2,16.2|||t4720|') }); assert.equal((await inFree(q)).words, 'Somebody sent you this wall. Press Keep dropping to hear it.', 'somebody with no wall of their own'); await q.context().close();
}

// Whatever else is opened, the game knows which board they were on.
{
  const got = Object.fromEntries([...Array(36).keys()].map(i => [i + 1, 7])), cards = p => p.locator('.card b').allInnerTexts();
  const p = await visit({ at: 1, got }), here = () => p.locator('.tags .here').allInnerTexts();
  await p.evaluate(() => hangTime.openBoard(33)); await p.tap('#menu'); assert.deepEqual([(await here()).join().trim(), (await cards(p))[0]], ['33', 'Today’s board']); await p.tap('.close');
  for (const other of ['openDay', 'openFree']) {
    await p.evaluate(f => hangTime[f](), other); await p.reload(); await p.waitForFunction(() => window.hangTime);
    await p.tap('#menu'); assert.deepEqual([(await here()).join().trim(), (await cards(p))[0]], ['33', 'Board 33'], other);
    assert.equal(await p.evaluate(() => { const b = document.querySelector('.card').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), true, 'in sight');
    await p.tap('.card'); assert.equal(await p.evaluate(() => hangTime.state.id), '33');
  }
  // After the day's board, with every washer in, the way back is on the card. With some missing it's another go.
  await p.evaluate(() => hangTime.openDay()); await win(p); assert.equal(await p.locator('#result .plain').innerText(), 'Back to board 33');
  for (const [width, height] of [[390, 844], [360, 640], [320, 568], [844, 390]]) { // the card is as tall as what's in it
    await p.setViewportSize({ width, height });
    assert.equal(await p.evaluate(() => { const r = document.getElementById('result'), box = r.getBoundingClientRect(), go = r.querySelector('.go').getBoundingClientRect(); return r.scrollHeight <= r.clientHeight && go.bottom < box.bottom && go.right < box.right && box.top > 0; }), true, `the card at ${width} by ${height}`);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.tap('#result .plain'); assert.deepEqual(await p.evaluate(() => [hangTime.state.mode, hangTime.state.id]), ['board', '33']);
  await p.context().close();
  // When the last one is done and the next isn't, it's the next one: board 3, the list, the day's board, and on to 4. The list
  // still puts its line round the board that's open.
  const r = await visit({ at: 3, last: 3, got: { 1: 7, 2: 7 }, met: { wrench: 1 } }), opens = () => r.evaluate(() => hangTime.state.id); await win(r, 3); await r.tap('#menu'); assert.equal((await r.locator('.tags .here').innerText()).trim(), '3');
  await r.tap('.card >> text=Today’s board'); await win(r); assert.equal(await r.locator('#result .plain').innerText(), 'On to board 4'); await r.tap('#menu'); assert.deepEqual([(await cards(r))[0], (await r.locator('.tags .here').innerText()).trim()], ['Board 4', '4']); await r.tap('.close');
  await r.tap('#result .plain'); assert.equal(await opens(), '4'); await r.evaluate(() => hangTime.openDay()); await win(r); assert.equal(await r.locator('#result .plain').innerText(), 'Back to board 4', 'been there, and not done'); await r.tap('#result .plain'); assert.equal(await opens(), '4');
  await r.evaluate(() => { hangTime.state.save.got[80] = 7; hangTime.openBoard(80); hangTime.openDay(); }); await win(r); assert.equal(await r.locator('#result .plain').innerText(), 'Back to board 80', 'nothing after that'); await r.context().close();
  // A save from before this was kept, left on the day's board: the first one that isn't done, after the furthest.
  const q = await visit({ at: 'day', got: { 1: 7, 2: 7, 5: 3 } }); await q.tap('#menu'); assert.equal((await cards(q))[0], 'Board 6'); await q.tap('.card'); assert.equal(await q.evaluate(() => hangTime.state.id), '6');
  await q.context().close();
}

// The day's board, with the clock moved.
{
  const met = Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map(k => [k, 1])), p = await visit({ at: 'day', last: 2, got: { 1: 7, 2: 7 }, met }, { permissions: ['clipboard-read', 'clipboard-write'] });
  const clock = (day, time = '10:00') => p.clock.setFixedTime(new Date(`2027-01-${day}T${time}:00`));
  const looked = () => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); const s = hangTime.state; return [s.mode, s.id, document.getElementById('say').textContent].join(' | '); });
  const spoil = n => p.evaluate(n => { hangTime.state.board.washers.splice(0, n, ...Array(n).fill([11.5, 0.5])); }, n); // out of reach
  const card = () => p.locator('#result p').innerText(), today = async () => { await p.tap('#menu'); const t = await p.locator('.card', { hasText: 'Today’s board' }).locator('span').innerText(); await p.tap('.close'); return t; };
  const shared = async (button = '#result .big') => { await p.evaluate(() => navigator.clipboard.writeText('')); await p.tap(button); await p.waitForFunction(q => document.querySelector(q).textContent === 'Copied', button); return p.evaluate(() => navigator.clipboard.readText()); };
  const site = '\nhttps://hang-time.junkdrawer.works/#day=2027-01-', strip = () => p.evaluate(() => [...document.querySelectorAll('#strip > *')].filter(e => !e.hidden).map(e => e.textContent).join(' | '));
  // What Share says: the drops and the washers are the same run's, or it says that they aren't. Outlines count if they
  // were up by then.
  await clock('05'); await p.evaluate(() => hangTime.openDay()); await spoil(1); await win(p);
  assert.equal(await card(), 'First drop. The outlines go past all three.'); assert.equal(await p.locator('#result .plain').innerText(), 'Try for more');
  assert.equal(await shared(), 'Hang Time, Tuesday Jan 5: 🟡🟡⚪ in 1 drop' + site + '05');
  await p.tap('#result .plain'); await p.evaluate(() => { hangTime.openDay(); hangTime.hang([]); hangTime.press(); }); await p.waitForFunction(() => hangTime.state.phase === 'hang', null, { timeout: 25000 });
  await p.tap('#hint'); await win(p); assert.equal(await card(), 'Drop 3. Three washers, up from two.'); assert.equal(await shared(), 'Hang Time, Tuesday Jan 5: in the can on drop 1, 🟡🟡🟡 on drop 3, with 1 outline' + site + '05');
  await clock('06'); await p.evaluate(() => hangTime.openDay()); await p.tap('#hint'); await p.tap('#hint'); await win(p);
  assert.equal(await card(), 'First drop. 2 days running. There’s a new one tomorrow.'); assert.equal(await shared(), 'Hang Time, Wednesday Jan 6: 🟡🟡🟡 in 1 drop, with 2 outlines' + site + '06');
  await p.evaluate(() => { hangTime.openDay(); }); await win(p); assert.match(await shared(), /🟡🟡🟡 in 1 drop, with 2 outlines/);
  // Done, and left open past midnight: the next day's board, and the days so far while it's still to do.
  await clock('07', '08:00'); assert.equal(await looked(), 'day | 2027-01-07 | Everyone gets this board today.');
  assert.match(await today(), /January 7\. 2 days running\. Today’s is waiting\.$/);
  // Not done: it stays, and says so, once. A win counts for its own day.
  await clock('08', '00:10'); assert.equal(await looked(), 'day | 2027-01-07 | This is yesterday’s board. Today’s is in the list.');
  await p.evaluate(() => hangTime.press()); await p.evaluate(() => hangTime.press()); assert.equal(await looked(), 'day | 2027-01-07 | Stopped. The chalk line is how far it got.');
  await win(p); assert.match(await card(), /^Drop 2\. 3 days running\. Today’s board is up\.$/); assert.equal(await p.locator('#result .plain').innerText(), 'Today’s board');
  await p.tap('#result .plain'); assert.equal(await p.evaluate(() => hangTime.state.id), '2027-01-08');
  // In the middle of a run, or two days on.
  await p.evaluate(() => hangTime.press()); await clock('10'); assert.match(await looked(), /^day \| 2027-01-08 \| $/);
  await p.evaluate(() => hangTime.press()); assert.equal(await looked(), 'day | 2027-01-08 | This is Jan 8’s board. Today’s is in the list.');
  assert.match(await today(), /January 10\. A new one every day/);
  // A dot on the tag from the third finished board, until the day's board has been opened.
  const dot = () => p.isVisible('#fresh');
  await p.evaluate(() => hangTime.openBoard(3)); assert.equal(await dot(), false, 'two boards done'); await win(p); assert.equal(await dot(), true);
  await p.evaluate(() => hangTime.openBoard(4)); assert.equal(await dot(), true); await p.tap('#menu'); await p.tap('.card'); assert.deepEqual([await p.evaluate(() => hangTime.state.id), await dot()], ['2027-01-10', false]);
  await p.evaluate(() => hangTime.openBoard(4)); await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await dot(), false);
  await clock('11'); await looked(); assert.equal(await dot(), true, 'a new day');
  // The address Share gives opens today's board, on a first visit too. When it was for a day that isn't in the list, by the
  // clock where it was sent or because it's old, it says so. An address that makes no sense is today's as well.
  const opened = async hash => { await p.evaluate(() => hangTime.openBoard(4)); await follow(p, hash); const s = await p.evaluate(() => [hangTime.state.id, location.hash, document.getElementById('say').textContent]); assert.deepEqual(s.slice(0, 2), ['2027-01-11', ''], hash); return s[2]; };
  for (const hash of ['#day', '#day=2027-01-11', '#day=', '#day=x', '#day=2027-02-31', '#day=2027-13-01', '#day=1999-01-01', '#day=2027-01-10x']) assert.equal(await opened(hash), 'Everyone gets this board today.', hash);
  assert.equal(await opened('#day=2027-01-03'), 'That link was for Jan 3’s board. This is today’s.', 'too long ago to be in the list'); assert.equal(await opened('#day=2027-01-12'), 'That link was for Jan 12’s board. This is today’s.', 'a day early');
  // A tool that's new is still introduced, after the first miss or the next time.
  const unmet = () => p.evaluate(() => { hangTime.state.save.met = {}; }), say = () => p.locator('#say').innerText(); await unmet(); await follow(p, '#day=2027-01-12'); assert.match(await say(), /^That link was/); assert.deepEqual(await p.evaluate(() => hangTime.state.save.met), {});
  await follow(p, '#day'); assert.match(await say(), /^(Wrench|Handsaw|Funnel|Elbow|Tape|Magnet|Heat gun|Hammer)\. /); await p.evaluate(m => { hangTime.state.save.met = m; }, met);
  // A day that's done has Share beside the words, with the card gone and after a reload, and it says the same.
  await p.evaluate(() => hangTime.openDay()); assert.equal(await strip(), 'Everyone gets this board today.', 'not done yet'); await spoil(1); await win(p); const text = await shared(); assert.equal(text, 'Hang Time, Monday Jan 11: 🟡🟡⚪ in 1 drop' + site + '11');
  await p.tap('#result .plain'); assert.equal(await strip(), 'The chalk line is the run that worked. | Share'); assert.equal(await shared('#tellday button'), text);
  await p.evaluate(() => hangTime.press()); assert.equal(await strip(), '', 'not during a run'); await p.evaluate(() => hangTime.press()); await breath(p); await p.tap('#drawer button'); assert.equal(await p.isVisible('#tellday'), false, 'nor with a tool selected');
  await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await strip(), 'You’ve had this one. One washer still up there. | Share'); assert.equal(await shared('#tellday button'), text);
  await p.waitForFunction(() => document.querySelector('#tellday button').textContent === 'Share'); await win(p); await p.evaluate(() => hangTime.openDay()); assert.equal(await strip(), 'You’ve had this one, washers and all. | Share');
  // Where it can't be copied there's a box in its place, until something else is opened.
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); }); await p.tap('#tellday button'); assert.match(await p.locator('#tellday .copy').inputValue(), /^Hang Time, Monday Jan 11: .*#day=2027-01-11$/); assert.equal(await p.isVisible('#say'), false, 'where the words were');
  await p.evaluate(() => hangTime.openBoard(4)); assert.equal(await p.locator('.copy').count(), 0); await p.evaluate(() => hangTime.openDay()); assert.equal(await strip(), 'You’ve had this one, washers and all. | Share');
  await p.context().close();
  const q = await visit(null, { url: base + '#day' }); assert.equal(await q.evaluate(() => hangTime.state.mode), 'day');
  await q.reload(); await q.waitForFunction(() => window.hangTime); await q.tap('#menu'); assert.match(await q.locator('.card').first().innerText(), /^Board 1\s+The first one\. Start here\.$/);
  await q.context().close();
}

// The days before today's hang under its card in the list, for a week, and can still be played: late. The washers count, the
// days running don't, only today's can be shared, and nothing of one day ends up in another, whenever midnight comes.
{
  const met = Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map(k => [k, 1])), p = await visit({ at: 'day', last: 2, got: { 1: 7, 2: 7 }, met }), clock = (day, time = '10:00') => p.clock.setFixedTime(new Date(`${day}T${time}:00`)), list = () => p.tap('#menu');
  const close = async () => { await p.tap('.close'); await p.waitForTimeout(60); }, tags = async () => { await list(); const all = await p.evaluate(() => [...document.querySelectorAll('.week button')].map(b => b.getAttribute('aria-label') + (b.classList.contains('done') ? ' [gold]' : '') + (b.classList.contains('here') ? ' [here]' : ''))); await close(); return all; }, pick = async name => { await list(); await p.tap(`.week button[aria-label^="${name}"]`); await breath(p); };
  const now = () => p.evaluate(() => [hangTime.state.mode, hangTime.state.id, document.getElementById('where').textContent, document.getElementById('say').textContent].join(' | ')), day = async key => (await keptIn(p)).day[key], card = () => p.evaluate(() => [...document.querySelectorAll('#result h2, #result p, #result .go button')].map(e => e.textContent)), today = async () => { await list(); const t = await p.locator('.card', { hasText: 'Today’s board' }).locator('span').innerText(); await close(); return t; };
  const spoil = n => p.evaluate(n => { hangTime.state.board.washers.splice(0, n, ...Array(n).fill([11.5, 0.5])); }, n), looked = () => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }), theirs = async key => assert.deepEqual(await p.evaluate(() => [hangTime.state.board.drop, ...hangTime.state.board.bag]), (b => [b.drop, ...b.bag])(unpack(DAILY[Math.round((Date.parse(key) - Date.parse(DAY_ONE)) / 864e5)])), `${key} has its own board`);
  // There's nothing before the first day, one day on the second, and never more than a week of them.
  await clock('2026-12-24'); await p.reload(); await p.waitForFunction(() => window.hangTime); await list(); assert.equal(await p.locator('.week').count(), 0); await close(); await clock('2026-12-23'); assert.deepEqual(await tags(), []); await clock('2026-12-25'); assert.deepEqual(await tags(), ['Thursday, December 24 [here]']); await p.evaluate(() => hangTime.openBoard(2));
  await clock('2027-01-05'); assert.deepEqual(await tags(), ['Tuesday, December 29', 'Wednesday, December 30', 'Thursday, December 31', 'Friday, January 1', 'Saturday, January 2', 'Sunday, January 3', 'Monday, January 4']);
  // The 3rd and the 5th are done on their days. The 4th, done late, is gold and has its washers, and doesn't join them up.
  await clock('2027-01-03'); await p.evaluate(() => hangTime.openDay()); await win(p); await clock('2027-01-05'); await p.evaluate(() => hangTime.openDay()); await win(p); assert.equal((await card())[1], 'First drop. There’s a new one tomorrow.');
  await pick('Monday, January 4'); assert.equal(await now(), 'day | 2027-01-04 | Jan 4 | This was yesterday’s board. Its washers count, but it’s too late for days running.'); await theirs('2027-01-04'); assert.deepEqual((await tags()).slice(-2), ['Sunday, January 3, done, 3 of 3 washers [gold]', 'Monday, January 4 [here]']);
  await p.tap('#hint'); await spoil(1); await win(p); assert.deepEqual(await card(), ['In the can.', 'First drop. One washer still up there.', 'On to board 3', 'Try for more'], 'today’s is done already'); await p.tap('#result .plain'); assert.equal(await p.isVisible('#tellday'), false, 'nothing to share');
  assert.deepEqual(await day('2027-01-04'), { late: true, done: true, drops: 1, got: await p.evaluate(() => hangTime.state.save.day['2027-01-04'].got), best: 1, lines: 1 }); assert.equal((await tags()).at(-1), 'Monday, January 4, done, 2 of 3 washers [gold] [here]'); assert.equal(await today(), 'Tuesday, January 5. Done in 1 drop.', 'no days running');
  await p.evaluate(() => hangTime.openDay()); assert.equal(await p.isVisible('#tellday'), true, 'today’s can be shared'); await win(p); assert.equal((await card())[1], 'Drop 2. There’s a new one tomorrow.');
  // Won again late it's a better run, and still late. One that was done on its day stays that, however late it's played again.
  await pick('Monday, January 4'); await win(p); assert.equal((await card())[1], 'Drop 2. Three washers, up from two.'); assert.deepEqual([(await day('2027-01-04')).late, (await day('2027-01-04')).got], [true, 7]);
  await pick('Sunday, January 3'); assert.match(await now(), /\| You’ve had this one, washers and all\.$/); assert.equal(await p.isVisible('#tellday'), false); await win(p); assert.equal((await day('2027-01-03')).late, undefined); await clock('2027-01-06'); await p.evaluate(() => hangTime.openDay()); await win(p); assert.equal((await card())[1], 'First drop. 2 days running. There’s a new one tomorrow.', 'the 5th and the 6th');
  // A reload comes back to the late one with what was hanging, and with today's still to do the card leads there.
  await clock('2027-01-07'); await pick('Friday, January 1'); assert.match(await now(), /^day \| 2027-01-01 \| Jan 1 \| This was Jan 1’s board\. /); await p.evaluate(() => hangTime.hang(hangTime.state.board.sol.slice(0, 1))); await p.reload(); await p.waitForFunction(() => window.hangTime); assert.match(await now(), /^day \| 2027-01-01 \| Jan 1 \| This was/); assert.equal(await p.evaluate(() => hangTime.state.up.length), 1);
  await win(p); assert.deepEqual((await card()).slice(2), ['Today’s board', 'On to board 3']); await p.tap('#result .big'); assert.match(await now(), /^day \| 2027-01-07 \|/); assert.equal((await keptIn(p)).at, 'day'); await theirs('2027-01-07');
  // Midnight, with a late one open: it stays, and is as late as before; done, it makes way for the new day's. What is done on
  // today's then counts for today.
  await pick('Saturday, January 2'); await clock('2027-01-08', '00:05'); await looked(); assert.match(await now(), /^day \| 2027-01-02 \| Jan 2 \| This is Jan 2’s board\. Today’s is in the list\.$/); await win(p); assert.deepEqual((await card()).slice(1, 3), ['First drop.', 'Today’s board']); assert.deepEqual([(await day('2027-01-02')).late, await day('2027-01-08'), (await day('2027-01-07')).done], [true, undefined, undefined]);
  await clock('2027-01-09', '00:05'); await looked(); assert.match(await now(), /^day \| 2027-01-09 \| Jan 9 \| /); assert.deepEqual(await day('2027-01-09'), {}); await win(p); assert.deepEqual((await card()).slice(1, 3), ['First drop. There’s a new one tomorrow.', 'Share']); assert.equal((await day('2027-01-09')).late, undefined);
  // Off the end of the week with it open, it's still the one that's on the wall, but a reload is today's.
  await pick('Sunday, January 3'); await clock('2027-01-12'); await looked(); assert.match(await now(), /^day \| 2027-01-12 /, 'that one was done'); await pick('Tuesday, January 5'); await p.evaluate(() => { delete hangTime.state.save.day['2027-01-05'].done; hangTime.openDay('2027-01-05'); }); await clock('2027-01-13'); await looked(); assert.match(await now(), /^day \| 2027-01-05 /); await p.reload(); await p.waitForFunction(() => window.hangTime); assert.match(await now(), /^day \| 2027-01-13 /);
  // Opened on its day and finished after midnight, it's that day's. Left open for longer than that, it's late.
  await clock('2027-01-14', '23:55'); await p.evaluate(() => hangTime.openDay()); await clock('2027-01-15', '00:10'); await win(p); assert.deepEqual([(await card()).slice(1, 3), (await day('2027-01-14')).late], [['First drop. Today’s board is up.', 'Share'], undefined]);
  await p.evaluate(() => hangTime.openDay()); await clock('2027-01-17'); await win(p); assert.deepEqual([(await card()).slice(1, 3), (await day('2027-01-15')).late], [['First drop.', 'Today’s board'], true]);
  // A link for one of these days opens that day's board, late, and says which it is. One for a day that's too long ago, or
  // hasn't come yet, opens today's.
  for (const [n, id, said] of [[16, 16, 'This was yesterday’s board. Its washers count, but it’s too late for days running.'], [10, 10, 'This was Jan 10’s board. Its washers count, but it’s too late for days running.'], [14, 14, 'You’ve had this one, washers and all.'], ['09', 17, 'That link was for Jan 9’s board. This is today’s.'], [18, 17, 'That link was for Jan 18’s board. This is today’s.'], [17, 17, 'Everyone gets this board today.']]) { await p.evaluate(() => hangTime.openBoard(1)); await follow(p, `#day=2027-01-${n}`); const [, day, , words] = (await now()).split(' | '); assert.deepEqual([day, words], [`2027-01-${id}`, said], `a link for the ${n}th`); }
  // Done late where it was the next day already, and once more after flying back to where it's still that day: it isn't late.
  await clock('2027-01-18'); await pick('Sunday, January 17'); await win(p); assert.equal((await day('2027-01-17')).late, true); await clock('2027-01-17', '15:00'); await p.evaluate(() => hangTime.openDay()); assert.equal((await day('2027-01-17')).late, true); await win(p); assert.deepEqual([(await day('2027-01-17')).late, (await card())[2]], [undefined, 'Share']); await clock('2027-01-18'); await pick('Sunday, January 17'); await win(p); assert.equal((await day('2027-01-17')).late, undefined);
  await p.context().close();
  // Somebody whose first board is a late one: today's next, and then board 1.
  const q = await visit({ met }); await q.clock.setFixedTime(new Date('2027-01-05T10:00:00')); await q.evaluate(() => hangTime.openDay('2027-01-04')); assert.match(await q.locator('#say').innerText(), /^Drag the tools? up onto the wall, then tap Drop\. /); await win(q); assert.deepEqual(await q.locator('#result .go button').allInnerTexts(), ['Today’s board', 'Board 1']); await q.tap('#result .big'); await win(q); await q.evaluate(() => hangTime.openDay('2027-01-04')); await win(q); assert.deepEqual(await q.locator('#result .go button').allInnerTexts(), ['Board 1', 'Again']);
  // The tags are easy to hit and stay beside each other on every screen, under the card they belong to.
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1280, 800]]) {
    await q.setViewportSize({ width, height }); await q.evaluate(() => hangTime.openFree()); await q.tap('#menu');
    const m = await q.evaluate(() => { const box = e => e.getBoundingClientRect(), all = [...document.querySelectorAll('.week button')].map(box), card = box(document.querySelector('.today .card')); return { wide: Math.min(...all.map((r, i) => (all[i + 1]?.left ?? r.right + 6) - r.left)), high: Math.min(...all.map(r => r.height)), rows: new Set(all.map(r => Math.round(r.top))).size, under: all[0].top - card.bottom, off: Math.max(...all.map(r => r.right)) - innerWidth, spills: [...document.querySelectorAll('.week button')].some(b => b.scrollWidth > b.clientWidth + 1) }; });
    assert.ok(m.wide >= 40 && m.high >= 44 && m.rows === 1 && m.under > 0 && m.under < 14 && m.off < 0 && !m.spills, `the days at ${width} by ${height}: ${JSON.stringify(m)}`); await q.tap('.close'); await q.waitForTimeout(60);
  }
  await q.context().close();
}

// Somebody who comes by a day's link and has never seen the game is told what to do, whichever day it was for. The day's tools
// are introduced after that, and the card leads to board 1, with a washer missing too, for as long as no board is done.
{
  const on = day => `{ const D = Date, t = new D('${day}T10:00').getTime(); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }; }`, how = 'Drag the tools up onto the wall, then tap Drop. The ball goes in the can.';
  const days = n => DAILY.findIndex((c, i) => i > 8 && unpack(c).bag.length === n), dated = i => new Date(Date.parse(DAY_ONE + 'T00:00Z') + i * 864e5).toJSON().slice(0, 10), say = p => p.locator('#say').innerText();
  for (const [hash, day] of [['#day', dated(days(3))], ['#day=2026-12-25', dated(days(2))]]) {
    const p = await visit(null, { url: base + hash, before: on(day) }); assert.equal(await p.evaluate(() => hangTime.state.id), day); assert.equal(await say(p), how); assert.deepEqual(await p.evaluate(() => hangTime.state.save.met), {});
    await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await say(p), how, 'and again, until something has gone in');
    await p.evaluate(() => { hangTime.state.board.can = { x: hangTime.state.board.drop > 6 ? 1 : 11, y: 16.2 }; hangTime.press(); }); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); assert.match(await say(p), /^(Wrench|Handsaw|Funnel|Elbow|Tape|Magnet|Heat gun|Hammer)\. /);
    await p.evaluate(() => { hangTime.openDay(); hangTime.state.board.washers.splice(0, 1, [11.5, 0.5]); }); await win(p); assert.deepEqual(await p.locator('#result .go button').allInnerTexts(), ['Share', 'Board 1']);
    await p.tap('#result .plain'); assert.equal(await p.evaluate(() => hangTime.state.id), '1'); await p.evaluate(() => hangTime.openDay()); assert.match(await say(p), /^You’ve had this one\./, 'told once');
    await win(p); assert.equal(await p.locator('#result .plain').innerText(), 'Board 1'); await win(p, 1); await p.evaluate(() => hangTime.openDay()); await win(p); assert.notEqual(await p.locator('#result .plain').innerText(), 'Board 1');
    await p.context().close();
  }
}

// The time between balls goes with a wall: kept, undone, and sent in a link, with the seconds beside the slider.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2|||w35d00,w65404|' }), beat = () => p.evaluate(() => [document.getElementById('beat').value, document.getElementById('secs').textContent, hangTime.state.save[hangTime.state.id].split('|')[6]].join());
  assert.equal(await beat(), '1.6,1.6 s,');
  await p.locator('#beat').fill('0.9'); assert.equal(await beat(), '0.9,0.9 s,0.9');
  await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await beat(), '0.9,0.9 s,0.9');
  await p.locator('#beat').fill('2'); await p.tap('#undo'); assert.equal(await beat(), '0.9,0.9 s,0.9');
  await follow(p, wallLink('5.5|2,16.2|||t4720,m8300||2.2')); assert.equal(await beat(), '2.2,2.2 s,2.2');
  await follow(p, wallLink('5.5|2,16.2|||t4720,m8300|')); assert.equal(await beat(), '1.6,1.6 s,', 'a link from before keeps the usual time');
  await p.evaluate(() => hangTime.openFree()); assert.equal(await beat(), '0.9,0.9 s,0.9');
  await p.context().close();
}

// With a finger the slider moves one tenth of a second for every nine pixels, from the first of them, and on past its ends. The
// seconds stand large above it meanwhile. A tap is one tenth, towards the finger, and each go is one step to undo.
for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
  const p = await visit({ at: 'free', free: '3.5|9,16.2|||w35d00|', met: { free: 1 } }, { viewport: { width, height } }), hand = await finger(p), r = await p.locator('#beat').boundingBox(), size = `${width} by ${height}`;
  const now = () => p.evaluate(() => { const b = document.getElementById('beat'), g = document.getElementById('big'); return [b.value, b.getAttribute('aria-valuetext'), document.getElementById('secs').textContent, g.offsetWidth ? g.textContent : '', hangTime.state.steps[0], hangTime.state.save.free.split('|')[6] ?? ''].join(); });
  const x = r.x + r.width / 2, y = r.y + r.height / 2, to = async px => { await hand.send('touchMove', x + px, y); return +(await now()).split(',')[0]; };
  await hand.send('touchStart', x, y); assert.equal(await now(), '1.6,1.6 seconds,1.6 s,1.6 s,0,', size + ': nothing yet, wherever on it the finger came down'); assert.equal(await p.evaluate(() => hangTime.state.held), true, 'so nothing from another tab or device changes it meanwhile');
  const g = await p.locator('#big').boundingBox(); assert.ok(g.height > 30 && g.y >= 0 && g.x >= 0 && g.x + g.width <= width && g.y + g.height < y - 20, `${size}: ${JSON.stringify(g)}`);
  const slow = []; for (let px = 1; px <= 27; px++) slow.push(await to(px)); assert.deepEqual([slow[3], slow[8], slow[17], slow[26]], [1.6, 1.5, 1.4, 1.3], `${size}: ${slow}`); assert.ok(slow.every((v, i) => !i || slow[i - 1] - v < 0.11), 'a slow push goes in tenths, with no jump');
  assert.deepEqual([await to(108), await to(150), await to(0), await to(-72), await to(-160)], [0.4, 0.4, 1.6, 2.4, 2.4], size + ': past its ends'); assert.equal(await to(-45), 2.1); await hand.send('touchEnd'); await p.waitForTimeout(60);
  assert.equal(await now(), '2.1,2.1 seconds,2.1 s,2.1 s,1,2.1', size + ': let go, it’s kept'); await p.waitForTimeout(800); assert.equal(await now(), '2.1,2.1 seconds,2.1 s,,1,2.1');
  await hand.tap(r.x + r.width - 2, y); assert.match(await now(), /^2,2.0 seconds,/, 'a tap to the right'); await hand.tap(r.x + 2, y); await hand.tap(r.x + 2, y); assert.equal(await now(), '2.2,2.2 seconds,2.2 s,2.2 s,4,2.2', 'and two to the left');
  // Taken away from the finger, or called off with a key, it goes back to what it was.
  await hand.send('touchStart', x, y); await to(60); await hand.send('touchCancel'); await p.waitForTimeout(60); assert.equal(await now(), '2.2,2.2 seconds,2.2 s,,4,2.2');
  await hand.send('touchStart', x, y); await to(60); await p.keyboard.press('Escape'); assert.equal((await now()).slice(0, 3), '2.2'); await to(90); await hand.send('touchEnd'); await p.waitForTimeout(60); assert.equal(await now(), '2.2,2.2 seconds,2.2 s,,4,2.2');
  await p.tap('#undo'); assert.equal((await now()).slice(0, 3), '2.1'); await p.context().close();
}
// The keys and a mouse have it as the browser makes it.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2|||w35d00|', met: { free: 1 } }, { viewport: { width: 1280, height: 800 }, hasTouch: false }), r = await p.locator('#beat').boundingBox(), now = () => p.evaluate(() => [document.getElementById('beat').value, document.getElementById('big').offsetWidth, hangTime.state.steps[0]].join());
  await p.focus('#beat'); for (const [key, value] of [['ArrowUp', '1.7,0,1'], ['ArrowDown', '1.6,0,2'], ['ArrowLeft', '1.7,0,3'], ['ArrowRight', '1.6,0,4'], ['Home', '0.4,0,5'], ['End', '2.4,0,6']]) { await p.keyboard.press(key); assert.equal(await now(), value, key); }
  await p.mouse.move(r.x + 12, r.y + r.height / 2); await p.mouse.down(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 }); assert.equal((await now()).slice(0, 5), '1.4,0', 'where the mouse is'); await p.mouse.up(); assert.equal(await now(), '1.4,0,7'); await p.context().close();
}

// The card comes up most of a second after the ball has gone in. Whatever is done in between, the win is kept, and nothing
// that was touched ends up in the hand or on the wall behind the card.
{
  const ways = {
    'Stop': async p => { await breath(p); await p.tap('#drop'); }, 'the list': p => p.tap('#menu'), 'the outline button': p => p.tap('#hint'), 'Undo': p => p.tap('#undo'), 'Esc': p => p.keyboard.press('Escape'), 'a reload': async p => { await p.reload(); await p.waitForFunction(() => window.hangTime); },
    'a tool on the wall': async (p, hand) => { const [x, y] = await p.evaluate(() => { const t = hangTime.state.up[0]; return [t.c + 0.5, t.row + 0.5]; }); await hand.tap(...await hand.at(x, y)); },
    'a tool in the drawer': p => p.tap('#drawer [data-k="tape"]'), 'one that’s up already': p => p.tap('#drawer [data-k="wrench"]'), 'a drag': async (p, hand) => hand.drag(await hand.middle('#drawer [data-k="tape"]'), await hand.at(9, 4)),
    'a drag from before the card': async (p, hand) => { const from = await hand.middle('#drawer [data-k="tape"]'); await hand.send('touchStart', ...from); await p.evaluate(() => run()); await hand.drag(from, await hand.at(9, 4)); },
    'the page put away': p => p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }),
    'a link': p => follow(p, wallLink('5.5|2,16.2|||t4720|')), 'the day’s link': p => follow(p, '#day'),
  }, card = { 'the list': 'won,3,true,true', 'Undo': 'hang,3,false,false', 'a reload': 'hang,3,false,false', 'a link': 'hang,guest,false,false', 'the day’s link': 'hang,day,false,false' };
  const into = async open => { // the ball has just gone in, and the frames wait
    const p = await visit({ at: 3, last: 3, got: { 1: 7, 2: 7 }, met: { wrench: 1, free: 1 } }, { before: byHand, deviceScaleFactor: 1 }), hand = await finger(p);
    await p.evaluate(open => { if (open) hangTime[open](); const s = hangTime.state; s.board.bag.push('tape'); hangTime.hang(s.board.sol); hangTime.press(); for (let i = 0; i < 900 && hangTime.state.balls[0].state !== 'can'; i++) step(); step(3); }, open);
    assert.deepEqual(await p.evaluate(() => [hangTime.state.phase, hangTime.state.balls[0].state]), ['run', 'can']); return [p, hand];
  };
  for (const [how, f] of Object.entries(ways)) {
    const [p, hand] = await into(); await f(p, hand);
    assert.equal((await keptIn(p)).got[3], 7, how); assert.equal((await keptIn(p)).won[3], 1, how);
    assert.equal(await p.evaluate(() => { const s = hangTime.state; return [s.phase, s.mode === 'day' ? 'day' : s.id, !document.getElementById('result').hidden, !document.getElementById('sheet').hidden].join(); }), card[how] ?? 'won,3,true,false', how);
    if (how !== 'Undo' && how !== 'a link' && how !== 'the day’s link') assert.deepEqual(await p.evaluate(() => [hangTime.state.up.map(t => t.k).join(), hangTime.state.held, hangTime.state.sel]), ['wrench', false, null], how);
    await p.context().close();
  }
  const [p] = await into('openDay'); await breath(p); await p.tap('#drop'); assert.equal(await p.isVisible('#result'), true); assert.deepEqual(await p.evaluate(k => Object.values(JSON.parse(localStorage.getItem(k)).day).map(d => [d.done, d.drops, d.got]), KEY), [[true, 1, 7]], 'the day’s board');
  await p.context().close();
}

// The chalk line before the last one stays up, until a run goes in.
{
  const p = await visit({ at: 2, got: { 1: 7 } }), run = async () => { await p.evaluate(() => hangTime.press()); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); };
  const lines = () => p.evaluate(() => [hangTime.state.older, hangTime.state.chalk].map(l => JSON.stringify(l)));
  await run(); const [none, one] = await lines(); assert.equal(none, 'null');
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 4, row: 6, r: 1, f: 0 }])); await run();
  const [older, two] = await lines(); assert.equal(older, one); assert.notEqual(two, one);
  await win(p); assert.equal((await lines())[0], 'null');
  await p.context().close();
}

// What it says about a miss is about where the ball landed, which is where the chalk line ends, and not about where it has
// rolled to since.
{
  const p = await visit({ at: 27, got: { 1: 7 }, drops: { 27: 9, 47: 9, 15: 9, 38: 9 }, met: { wrench: 1, saw: 1, tape: 1, magnet: 1, gun: 1, funnel: 1, elbow: 1, hammer: 1 } });
  const miss = async (n, list) => { await p.evaluate(([n, l]) => { hangTime.openBoard(n); hangTime.hang(l); hangTime.press(); }, [n, list]); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); return p.evaluate(() => ({ say: document.getElementById('say').textContent, end: hangTime.state.chalk.at(-1), can: hangTime.state.board.can.x })); };
  // This one lands well clear of the can, and then rolls into the side of it.
  const wide = await miss(27, [{ k: 'tape', c: 2, row: 10, r: 2, f: 0 }]);
  assert.equal(wide.say, 'Just wide. The chalk line is where it went.'); assert.ok(wide.end[0] > wide.can + 1.5 && wide.end[1] > 15.8, 'and the line goes all the way down');
  let counted = 0;
  for (const [n, list] of [[15, []], [38, []], [47, []], [47, [{ k: 'gun', c: 4, row: 6, r: 0, f: 0 }]], [27, []], [27, [{ k: 'tape', c: 8, row: 6, r: 4, f: 0 }]]]) {
    const { say, end, can } = await miss(n, list), said = /^On the bench, (\d+) holes? (left|right) of the can\.$/.exec(say); if (!said) continue;
    counted++; assert.deepEqual([+said[1], said[2]], [Math.max(1, Math.round(Math.abs(end[0] - can) - 0.78)), end[0] < can ? 'left' : 'right'], `board ${n}: ${say} ${end}`);
  }
  assert.ok(counted >= 3, `${counted} of them counted`);
  await p.context().close();
}

// A run that's getting nowhere says so while there's still time to stop it, and leaves a ring where the ball was. What it's
// sitting on is the one that's under it, and a taped one is called that when the drawer has one the same.
{
  const p = await visit({ at: 67, got: { 1: 7 }, drops: { 67: 9 }, met: { wrench: 1, saw: 1, tape: 1, magnet: 1, gun: 1, funnel: 1, elbow: 1, hammer: 1 } }, { before: byHand, deviceScaleFactor: 1 });
  const drop = (bag, fixed, list) => p.evaluate(([bag, fixed, l]) => { hangTime.openBoard(67); Object.assign(hangTime.state.board, { bag, fixed, washers: [] }); hangTime.hang(l); hangTime.press(); }, [bag, fixed, list]), said = () => p.locator('#say').innerText();
  const tin = await p.evaluate(() => { hangTime.openBoard(67); return hangTime.state.board.drop; }), tape = { k: 'tape', c: Math.floor(tin), row: 6, r: 0, f: 0 };
  await drop(['tape'], [], [tape]); await p.evaluate(() => step(470)); assert.equal(await said(), ''); await p.evaluate(() => step(20)); assert.equal(await said(), 'Going nowhere. Tap Stop when you’ve seen enough.');
  await p.evaluate(() => hangTime.press()); assert.equal(await said(), 'Stopped. The chalk line is how far it got.', 'and not what to do any more');
  await drop(['tape'], [], [tape]); const n = await p.evaluate(() => run()); assert.ok(n > 720 && n < 780, `${n} frames`); assert.notEqual(await said(), 'Going nowhere. Tap Stop when you’ve seen enough.'); assert.equal(await p.evaluate(() => hangTime.state.chalk.end), 'stuck');
  const saw = { k: 'saw', c: Math.floor(tin) - 2, row: 9, r: 0, f: 0 }, plate = { k: 'plate', c: Math.floor(tin) + 2, row: 8, r: 0, f: 0 };
  await drop(['saw'], [saw], []); await p.evaluate(() => run()); assert.equal(await said(), 'It’s sitting on the taped handsaw.');
  await drop(['tape'], [saw, plate], []); await p.evaluate(() => run()); assert.equal(await said(), 'It’s sitting on the handsaw.', 'with the plate as near, but not under it');
  await p.context().close();
}

// Somebody who has asked for less motion gets the ball and the hammers, and nothing that moves for show: once the ball is
// in the can the picture is still, on a board with a heat gun and one with a magnet.
for (const reducedMotion of ['reduce', 'no-preference']) {
  const p = await visit({ at: 47, got: { 1: 7 }, met: { wrench: 1, saw: 1, tape: 1, magnet: 1, gun: 1, funnel: 1, elbow: 1, hammer: 1 } }, { before: byHand, reducedMotion, deviceScaleFactor: 1 }), still = reducedMotion === 'reduce';
  for (const n of [47, 37]) {
    const [first, then] = await p.evaluate(n => { hangTime.openBoard(n); hangTime.hang(hangTime.state.board.sol); hangTime.press(); for (let i = 0; i < 900 && hangTime.state.balls[0].state !== 'can'; i++) step(); step(26); const look = () => document.getElementById('wall').toDataURL(), a = look(); step(6); return [a, look()]; }, n);
    assert.equal(await p.evaluate(() => hangTime.state.phase), 'run'); assert.equal(first === then, still, `board ${n}, ${reducedMotion}`);
  }
  await p.context().close();
}

// A ball that misses goes on bouncing for a second while the words and the button are already there, and a hammer swings
// home. A new drop, or another board, takes the ball away at once, and however many drops there have been, nothing that
// moves and nothing that sounds is left.
{
  const p = await visit({ at: 1, met: { wrench: 1, saw: 1, tape: 1, magnet: 1, gun: 1, funnel: 1, elbow: 1, hammer: 1 } }, { before: `(${byHand})(); window.sounds = { going: 0, beds: new Map() };
    for (const N of [OscillatorNode, AudioBufferSourceNode]) { const start = N.prototype.start; N.prototype.start = function (...a) { if (!this.loop) { sounds.going++; this.addEventListener('ended', () => sounds.going--); } return start.apply(this, a); }; }
    { const to = AudioParam.prototype.setTargetAtTime; AudioParam.prototype.setTargetAtTime = function (v, ...a) { if (this.maxValue > 1e30) sounds.beds.set(this, v); return to.call(this, v, ...a); }; }`, deviceScaleFactor: 1 });
  const drop = (n, list) => p.evaluate(([n, l]) => { if (n) { hangTime.openBoard(n); hangTime.hang(l ?? hangTime.state.board.sol); } hangTime.press(); return run(); }, [n, list]), moving = () => p.evaluate(() => hangTime.state.moving);
  await p.tap('#wall', { position: { x: 5, y: 60 } }); // for the sound
  // The run is over at the same frame as it always was.
  assert.deepEqual([await drop(1, []), await drop(30, []), await drop(57)], [103, 104, 214]);
  await drop(1, []); assert.equal(await p.locator('#drop').innerText(), 'Drop'); assert.match(await moving(), /^true,/); await p.evaluate(() => step(58)); assert.match(await moving(), /^true,/); await p.evaluate(() => step(4)); assert.equal(await moving(), 'false,0,0,0');
  await drop(1, []); await p.evaluate(() => hangTime.press()); assert.match(await moving(), /^false,/, 'a new drop'); await p.evaluate(() => run()); await p.evaluate(() => hangTime.openBoard(2)); assert.equal(await moving(), 'false,0,0,0', 'another board');
  await drop(57); assert.match(await moving(), /^false,[1-9]/, 'the hammer is on its way home'); await p.evaluate(() => step(60)); assert.equal(await moving(), 'false,0,0,0');
  for (let i = 0; i < 40; i++) { await drop([0, 0, 60, 47, 37][i % 5], i % 2 ? [] : null); assert.equal(await p.evaluate(() => hangTime.state.balls.length), 0); }
  assert.equal(await p.evaluate(() => { step(100); return step(5); }), 0, 'no frame is waiting'); assert.equal(await moving(), 'false,0,0,0');
  await until(() => p.evaluate(() => sounds.going === 0), 5000, 'a sound is still going'); assert.equal(await p.evaluate(() => sounds.beds.size > 1 && [...sounds.beds.values()].every(v => v === 0)), true);
  await p.context().close();
}

// A tool rocks when it's hung, comes round when it's swung, shakes when it can't be, and slides back from where it can't
// hang. All of that is for show: where it hangs changes at once, and it's soon still. With less motion there's none of it.
for (const reducedMotion of ['no-preference', 'reduce']) {
  const p = await visit({ at: 'free', free: '3.5|9,16.2||||', met: { free: 1 } }, { before: byHand, reducedMotion }), hand = await finger(p), lively = reducedMotion !== 'reduce';
  const now = () => p.evaluate(() => { const s = hangTime.state, h = document.getElementById('hand'); return [s.up.map(t => [t.c, t.row, t.r].join('-')).join(' '), s.moving.split(',').slice(0, 2).join(), h.hidden ? '' : 'hand'].join(' | '); });
  const then = async (at, live, still) => { await p.evaluate(() => step()); assert.equal(await now(), `${at} | ${lively ? live : still}`); await p.evaluate(() => step(90)); assert.equal(await now(), `${at} | ${still}`); };
  await p.focus('#drawer button'); await p.keyboard.press('Enter'); const at = (await now()).split(' | ')[0]; await then(at, 'false,1 | ', 'false,0 | ');
  await p.keyboard.press('r'); await then(at.replace(/\d+$/, r => +r + 1), 'false,1 | ', 'false,0 | '); await p.keyboard.press('e'); await then(at, 'false,1 | ', 'false,0 | ');
  // Nowhere to go: a wall full of tapes. The one in the corner can't move up.
  await p.evaluate(() => hangTime.hang([1, 3, 5, 7, 9].flatMap(row => [1, 3, 5, 7, 9].map(c => ({ k: 'tape', c, row, r: 0, f: 0 }))))); const full = (await now()).split(' | ')[0];
  await hand.tap(...await hand.at(1.5, 1.5)); await p.keyboard.press('ArrowUp'); await then(full, 'false,1 | ', 'false,0 | ');
  // Let go on top of the others: one that was up goes back to its hook, and one out of the drawer to the drawer.
  for (const from of [await hand.at(1.5, 9.5), await hand.middle('#drawer button')]) { await hand.reach(from, await hand.at(5.5, 7.4)); await hand.send('touchMove', ...await hand.at(5.6, 7.4)); await p.evaluate(() => step()); await hand.send('touchEnd'); await then(full, 'true,0 | hand', 'false,0 | '); }
  await p.context().close();
}

// The card says when a run beats the best one before it, and the washers turn up on it one by one, each with its note, unless
// the card has gone by then.
{
  const p = await visit({ at: 2, got: { 1: 7, 2: 1, 3: 3 }, drops: { 2: 3, 3: 1 }, won: { 2: 2 }, met: { wrench: 1, washers: 1 } }, { before: () => { window.notes = 0; const set = AudioParam.prototype.setValueAtTime; AudioParam.prototype.setValueAtTime = function (v, t) { if (v === 1318.5 || v === 1568 || v === 2093) notes++; return set.call(this, v, t); }; } });
  const spoil = n => p.evaluate(n => { hangTime.state.board.washers.splice(0, n, ...Array(n).fill([11.5, 0.5])); }, n), line = () => p.locator('#result p').innerText(), won = async () => { await p.evaluate(() => { hangTime.hang(hangTime.state.board.sol); hangTime.press(); }); await p.waitForFunction(() => hangTime.state.phase === 'won', null, { timeout: 25000 }); return p.evaluate(() => { notes = 0; return document.querySelectorAll('#result .pop').length; }); };
  await p.tap('#wall', { position: { x: 5, y: 60 } });
  await spoil(1); assert.equal(await won(), 2); assert.equal(await line(), 'Drop 4. Two washers, up from one. The outlines go past all three.'); await p.waitForTimeout(700); assert.equal(await p.evaluate(() => notes), 2);
  await p.evaluate(() => hangTime.openBoard(2)); assert.equal(await won(), 3); assert.equal(await line(), 'Drop 5. Three washers, up from two.'); await p.waitForTimeout(700); assert.equal(await p.evaluate(() => notes), 3);
  await won(); assert.equal(await line(), 'Drop 6. First time: drop 2.', 'as good as it was'); await p.evaluate(() => hangTime.openBoard(3)); await p.waitForTimeout(700); assert.equal(await p.evaluate(() => notes), 0, 'gone before they came');
  await p.emulateMedia({ reducedMotion: 'reduce' }); assert.equal(await won(), 0); await p.context().close();
}

// The most tools anybody had left over on a board are kept, and the card says so when that's beaten, and only then. The first
// win after an older release sets it without a word. Nothing in the list speaks of it.
{
  const met = Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer', 'washers'].map(k => [k, 1])), p = await visit({ at: 24, got: { 1: 7, 23: 7, 24: 7 }, met }, { before: byHand, deviceScaleFactor: 1 });
  // The can and the washers right under the tin, so that any number of tools will do, hung out of the way.
  const card = (left, open) => p.evaluate(([left, open]) => { if (open === 'day') hangTime.openDay(); else if (open) hangTime.openBoard(open); const b = hangTime.state.board; Object.assign(b, { fixed: [], can: { x: b.drop, y: 16.2 }, washers: [3.5, 6.5, 9.5].map(y => [b.drop, y]) }); hangTime.hang(b.bag.slice(left).map((_, i) => ({ k: 'tape', c: b.drop > 6 ? 1 : 10, row: 3 + i * 4, r: 0, f: 0 }))); hangTime.press(); run(50); return document.querySelector('#result p').textContent; }, [left, open]);
  const kept = async n => [(await keptIn(p)).spare[n], await p.evaluate(([k, n]) => JSON.parse(localStorage.getItem(k + '.won')).spare[n], [KEY, n])];
  assert.equal(await card(1, 24), 'First drop, with a tool to spare.', 'done before this was kept'); assert.deepEqual(await kept(24), [1, 1]);
  assert.equal(await card(0), 'Drop 2. First time: drop 1.'); assert.equal(await card(1), 'Drop 3, with a tool to spare. First time: drop 1.', 'as good as before'); assert.deepEqual(await kept(24), [1, 1]);
  assert.equal(await card(3), 'Drop 4, with 3 tools to spare, up from one.'); assert.equal(await card(3), 'Drop 5, with 3 tools to spare. First time: drop 1.', 'said once'); await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await card(2, 24), 'Drop 6, with 2 tools to spare. First time: drop 1.'); assert.deepEqual(await kept(24), [3, 3]);
  // From none, and beside a better run.
  assert.equal(await card(0, 25), 'First drop.'); assert.equal(await card(1), 'Drop 2, with a tool to spare, up from none.'); assert.equal(await card(1), 'Drop 3, with a tool to spare. First time: drop 1.');
  await p.evaluate(() => { hangTime.state.save.got[25] = 1; }); assert.equal(await card(2), 'Drop 4, with 2 tools to spare, up from one. Three washers, up from one.');
  // The day's board is one too.
  const all = await p.evaluate(() => { hangTime.openDay(); return hangTime.state.board.bag.length; }); assert.equal(await card(0, 'day'), 'First drop. There’s a new one tomorrow.'); assert.match(await card(all), /^Drop 2, with (a tool|\d tools) to spare, up from none\. There’s a new one tomorrow\.$/);
  await p.evaluate(() => document.getElementById('menu').click()); assert.doesNotMatch(await p.evaluate(() => [...document.querySelectorAll('#page button')].map(b => b.textContent + b.getAttribute('aria-label')).join()), /spare|left over/); await p.context().close();
}

// The last board missing from a chapter gets a line of its own, once, and a button to the next chapter with something left in
// it. So do the last of them all and the last washer, whichever board they are on, and nothing says "every board" until it is.
{
  const p = await visit({ at: 1, day: { x: {} }, met: { wrench: 1, washers: 1 } }), upTo = (n, but = {}) => ({ ...Object.fromEntries([...Array(n).keys()].map(i => [i + 1, 7])), ...but });
  const card = async (n, got) => { await p.evaluate(([n, got]) => { if (got) hangTime.state.save.got = got; delete hangTime.state.save.won[n]; hangTime.state.save.drops[n] = 0; hangTime.openBoard(n); }, [n, got]); await win(p); return p.evaluate(() => [...document.querySelectorAll('#result h2, #result p, #result .big')].map(e => e.textContent)); };
  const go = async () => { await p.tap('#result .big'); return p.evaluate(() => document.getElementById('sheet').hidden ? hangTime.state.id : 'list'); };
  assert.deepEqual(await card(5, upTo(8, { 5: undefined, 3: 1, 9: 3, 10: 3 })), ['That’s the wrenches.', 'First drop. 8 boards, 22 of 24 washers.', 'On to the handsaw'], 'not on the chapter’s last board'); assert.equal(await go(), '11', 'the first one there that isn’t done');
  assert.deepEqual(await card(5), ['In the can, washers and all.', 'First drop.', 'Next board'], 'only once');
  assert.deepEqual(await card(80, upTo(79, { 28: undefined })), ['That’s the whole shop.', 'First drop. All 14 boards, all 42 washers.', 'Back to the tape']); assert.equal(await go(), '28');
  assert.deepEqual(await card(80, { 1: 7 }), ['In the can, washers and all.', 'First drop.', 'All boards'], 'with 78 still to do'); assert.equal(await go(), 'list'); await p.tap('.close');
  assert.deepEqual(await card(34, upTo(80, { 34: undefined, 2: 3 })), ['That’s every board.', 'First drop. 80 boards, 239 of 240 washers.', 'All boards']);
  assert.deepEqual(await card(2), ['That’s every washer.', 'First drop. Three washers, up from two. All 80 boards, all 240 washers.', 'All boards']);
  // The list counts them.
  const list = async got => { await p.evaluate(g => { hangTime.state.save.got = g; hangTime.openBoard(1); }, got); await p.tap('#menu'); const t = await p.locator('.tally, .wall h2:has(small)').allInnerTexts(); await p.tap('.close'); return t.map(x => x.replace(/\s+/g, ' ')); };
  assert.deepEqual(await list(upTo(8, { 3: 1, 9: 0 })), ['9 of 80 boards, 22 washers', 'Wrenches 8 of 8, 22 washers', 'Handsaw 1 of 8, 0 washers']); assert.deepEqual(await list({}), [], 'nothing to count yet');
  await p.context().close();
}

// After three, five, eight and twelve misses in a row on a board there's a second sentence, once each: look at it empty, what
// the washers show, the outlines, or leave it. Opening it again, or doing it, starts the count again.
{
  const all = ['wrench', 'saw', 'tape', 'magnet', 'gun', 'funnel', 'elbow', 'hammer'], p = await visit({ at: 18, got: { 1: 7, 15: 7, 17: 7 }, met: Object.fromEntries(all.map(k => [k, 1])) }, { before: byHand, deviceScaleFactor: 1 });
  const wide = () => p.evaluate(() => { const b = hangTime.state.board; b.can = { x: b.can.x > 6 ? 2 : 10, y: 16.2 }; hangTime.hang(b.sol); }), miss = () => p.evaluate(() => { hangTime.press(); run(50); return document.getElementById('say').textContent + (document.getElementById('onward').hidden ? '' : ' [on]'); });
  const said = async n => { const all = []; for (let i = 1; i <= n; i++) { const s = await miss(), more = s.replace(/^(On the bench, \d+ holes? \w+ of the can|(On the bench|Just wide)(\. The chalk line is where it went)?|Off the can\. So close)\. ?/, ''); if (more) all.push(`${i}: ${more}`); } return all; };
  const [three, five, eight, twelve] = ['3: Try a drop with nothing hung, to see what’s already there.', '5: The washers hang along one way through.', '8: The dashed button paints an outline where a tool goes.', '12: You can leave it for now: the next boards are open. [on]'];
  await wide(); assert.deepEqual(await said(14), [three, five, eight, twelve, '13: [on]', '14: [on]']); assert.equal(await p.locator('#hint.look').count(), 1);
  await p.tap('#onward'); assert.equal(await p.evaluate(() => hangTime.state.id), '19'); await p.evaluate(() => hangTime.openBoard(18)); assert.equal(await p.isVisible('#onward'), false);
  await p.tap('#hint'); await wide(); assert.deepEqual(await said(9), [], 'the outline is up, and there’s only the one'); await p.evaluate(() => { hangTime.openBoard(18); delete hangTime.state.save.lines[18]; }); await p.evaluate(() => hangTime.hang([])); assert.deepEqual(await said(8), [five, eight], 'nothing was hung');
  await p.evaluate(() => { hangTime.openDay(); const b = hangTime.state.board; b.can = { x: b.drop > 6 ? 1 : 11, y: 16.2 }; hangTime.hang([]); }); assert.deepEqual((await said(5)).slice(-1), [five], 'the day’s board');
  // A tool that's new says its own on the third, and there's no room for more.
  await p.evaluate(() => { hangTime.openBoard(18); delete hangTime.state.save.lines[18]; }); await wide(); await miss(); await miss(); await p.evaluate(() => { delete hangTime.state.save.met.hammer; hangTime.state.board.bag.push('hammer'); hangTime.state.up.push({ ...hangTime.state.board.sol[0], k: 'hammer', c: 11, row: 0 }); }); assert.match(await miss(), /^Hammer\. .* wherever you set it\.$/);
  // What's open from here: one more board, none at all, or the last one.
  const last = async (n, got) => { await p.evaluate(([n, got]) => { hangTime.state.save.got = got; hangTime.openBoard(n); }, [n, got]); await wide(); return (await said(12)).filter(x => x.startsWith('12')); };
  assert.deepEqual(await last(22, { 21: 7 }), [twelve]); assert.deepEqual(await last(23, { 21: 7 }), ['12: You can leave it for now: the next board is open. [on]']); assert.deepEqual(await last(24, { 21: 7 }), []); assert.deepEqual(await last(80, { 79: 7 }), []);
  // The button it speaks of is there on the smallest phones too.
  for (const [width, height] of [[320, 568], [844, 390]]) {
    await p.setViewportSize({ width, height }); await p.evaluate(() => { hangTime.state.save.got = { 21: 7 }; hangTime.openBoard(22); const b = hangTime.state.board; b.fixed = []; b.can = { x: b.drop > 6 ? b.drop - 2 : b.drop + 2, y: 16.2 }; hangTime.hang([]); hangTime.state.save.lines[22] = 1; });
    const all = []; for (let i = 0; i < 12; i++) all.push(await miss()); assert.deepEqual([all[0], all[11]], ['Just wide. The chalk line is where it went.', 'Just wide. You can leave it for now: the next boards are open. [on]'], `${width} by ${height}`);
  }
  // Board 1 has instructions of its own.
  await p.evaluate(() => { hangTime.state.save.got = {}; hangTime.openBoard(1); }); for (let i = 0; i < 12; i++) assert.equal(await miss(), 'Drag the wrench up onto its outline, then tap Drop.');
  await p.context().close();
}

// With the keys and a screen reader: [ and ] go round what's hanging, in Free hang the tin and the can as well, and one line
// that's never seen says what was done, what couldn't be, what a miss came to and that it's in the can. When the button that
// was pressed goes, the focus goes somewhere useful.
{
  const p = await visit({ at: 5, got: { 1: 7, 2: 7, 3: 7, 4: 7 }, met: { wrench: 1, free: 1 } }, { viewport: { width: 1280, height: 800 }, hasTouch: false }), told = async () => (await p.locator('#status').textContent()).trim(), key = async (...keys) => { for (const k of keys) await p.keyboard.press(k); };
  const up = () => p.evaluate(() => hangTime.state.up.map(t => [t.c, t.row].join('-'))), on = () => p.evaluate(() => hangTime.state.up.indexOf(hangTime.state.sel)), focus = () => p.evaluate(() => document.activeElement.id || document.activeElement.dataset.k || document.activeElement.textContent);
  assert.equal(await told(), 'Board 5. Two tools to hang. The ball drops at column 6. The can is at column 7, on a shelf at row 14.');
  await p.focus('#drawer button'); await key('Enter', 'Enter'); const [one, two] = await up(); assert.equal(await on(), 1); assert.match(await told(), /^Wrench, column \d+, row \d+, low end to the right$/);
  await p.focus('#wall'); await key('['); assert.equal(await on(), 0, 'back to the first'); const at = one.split('-').map(Number); assert.ok((await told()).startsWith(`Wrench, column ${at[0] + 1}, row ${at[1] + 1}, `));
  await key('ArrowLeft'); const moved = await up(); assert.notEqual(moved[0], one); assert.equal(moved[1], two); assert.ok((await told()).startsWith(`Wrench, column ${+moved[0].split('-')[0] + 1}, row `)); await key('r'); assert.match(await told(), /low end to the right$/);
  const order = []; for (const k of [']', ']', 'n', '[']) { await key(k); order.push(await on()); } assert.deepEqual(order, [1, 0, 1, 0]);
  await p.focus('#drawer button'); await key('Enter'); assert.equal(await on(), 1, 'none left in the drawer: on to the next one up'); await key('Enter'); assert.equal(await on(), 0);
  await p.focus('[data-do="down"]'); await key('Enter'); assert.equal(await told(), 'Wrench taken down.'); assert.equal(await focus(), 'wrench', 'its place in the drawer'); assert.deepEqual(await up(), [two]);
  // What a miss came to, and a win, and on to the next board.
  await p.evaluate(() => { hangTime.hang([]); hangTime.press(); }); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); assert.equal(await told(), await p.locator('#say').textContent()); assert.ok((await told()).length > 10);
  await win(p); assert.equal(await told(), 'In the can, washers and all. Drop 2.'); await key('Enter'); assert.equal(await focus(), 'wall'); assert.match(await told(), /^Board 6\. .* The ball drops at column 10\. The can is between columns 7 and 8\. Already up: Wrench, column 10, row 6, low end to the left\.$/);
  await win(p); await p.click('#result .big'); assert.notEqual(await focus(), 'wall', 'not with a mouse');
  // How each kind hangs.
  const hung = [['wrench', 21, 0, 'low end to the left'], ['wrench', 6, 0, 'upright'], ['saw', 0, 0, 'level, teeth down'], ['saw', 0, 1, 'level, teeth up'], ['saw', 6, 0, 'upright, teeth to the left'], ['saw', 3, 0, 'low end to the right, teeth down'], ['hammer', 18, 0, 'head up'], ['hammer', 9, 0, 'head down and to the left'], ['gun', 12, 0, 'blowing to the left'], ['elbow', 0, 0, 'open up and to the right'], ['elbow', 0, 1, 'open down and to the right'], ['elbow', 6, 0, 'open to the right and down'], ['tape', 0, 0, 'square'], ['funnel', 0, 0, ''], ['magnet', 0, 0, '']];
  await p.evaluate(() => hangTime.openFree()); await p.focus('#wall'); for (const [k, r, f, lie] of hung) { await p.evaluate(t => hangTime.hang([t]), { k, c: 5, row: 7, r, f }); await key(']'); assert.equal((await told()).replace(/^.*?, column 6, row 8(, )?/, ''), lie, `${k} ${r} ${f}`); await key('Escape'); }
  // Free hang: round to the tin and the can. The can steps over a tool that's in its way.
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang([{ k: 'wrench', c: 3, row: 14, r: 0, f: 0, s: 0 }, { k: 'tape', c: 6, row: 4, r: 3, f: 0 }]); Object.assign(hangTime.state.board, { drop: 5.5, can: { x: 2, y: 16.2 } }); }); await p.focus('#wall');
  const round = []; for (let i = 0; i < 5; i++) { await key(']'); round.push(await told()); } assert.deepEqual(round, ['10 mm wrench, column 4, row 15, level', 'Tape measure, column 7, row 5, turned 45 degrees', 'The tin, column 6', 'The can, between columns 2 and 3', '10 mm wrench, column 4, row 15, level']);
  await key('[', 'ArrowRight'); const can = await p.evaluate(() => hangTime.state.board.can.x); assert.ok(can > 7, `the can is at ${can}`); await key('ArrowLeft'); assert.equal(await p.evaluate(() => hangTime.state.board.can.x), 2); await key('ArrowLeft', 'ArrowLeft', 'ArrowLeft'); assert.equal(await told(), 'That’s as far as it goes.');
  await key('[', 'ArrowLeft'); assert.equal(await told(), 'The tin, between columns 5 and 6'); await key('Control+z'); assert.equal(await told(), 'Undone. 2 tools up.'); assert.equal(await p.evaluate(() => hangTime.state.board.drop), 5.5);
  await key('Escape', 'ArrowLeft'); assert.equal(await p.evaluate(() => hangTime.state.board.drop), 5.5, 'let go of');
  await p.context().close();
}

// Nothing is told by colour alone. Whatever has the focus wears two rings, a yellow and a dark one, so one of them shows on
// any ground; a finished board has a tick; and a tool that won't go somewhere has a broken line round it, not only a red one.
{
  const p = await visit({ at: 5, got: { 1: 7, 2: 0, 3: 7, 4: 7 }, met: { wrench: 1, free: 1 } }), hand = await finger(p);
  const rings = async n => { const seen = []; for (let i = 0; i < n; i++) { await p.keyboard.press('Tab'); seen.push(await p.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return e === document.body ? '' : `${e.id || e.className || e.textContent}: ${s.outlineWidth} ${/^rgb\(28, 37, 38\) 0px 0px 0px 2px/.test(s.boxShadow) || s.outlineColor === 'rgb(28, 37, 38)' ? 'both' : s.boxShadow}`; })); } return seen.filter(Boolean); };
  const all = [...await rings(8)]; await p.keyboard.press('Escape'); await p.evaluate(() => hangTime.openFree()); all.push(...await rings(12)); await win(p, 5); all.push(...await rings(2)); await p.evaluate(() => { document.getElementById('menu').click(); }); all.push(...await rings(12));
  assert.ok(all.length > 25, `${all.length} looked at`); assert.deepEqual(all.filter(x => !x.endsWith(': 3px both')), []);
  assert.deepEqual(await p.evaluate(() => [1, 2, 6].map(n => getComputedStyle(document.querySelectorAll('.tags button')[n - 1], '::after').content)), ['""', '""', 'none']); await p.keyboard.press('Escape');
  // The line of a good place is whole, and about half of a bad one's is gaps, whatever the tool.
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang([1, 3, 5, 7, 9, 11].flatMap(row => [1, 3, 5, 7, 9].map(c => ({ k: 'tape', c, row, r: 0, f: 0 })))); }); await hand.reach(await hand.middle('#drawer button'), await hand.at(5.5, 8)); await redrawn(p);
  const lines = () => p.evaluate(() => [...hangTime.painter.sprites].filter(([key]) => key.startsWith('line/')).map(([key]) => key).join(' ')); assert.match(await lines(), /line\/wrench\/[^ ]*#ff5a3c\/0.1\/true/); await hand.send('touchCancel');
  const share = await p.evaluate(() => ['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map(k => { const P = hangTime.painter, inked = dashed => { P.outline({ k, c: 5, row: 7, r: 0, f: 0 }, ['#ff5a3c', 0.1, dashed]); const c = [...P.sprites].findLast(([key]) => key.startsWith(`line/${k}/`) && key.endsWith(`#ff5a3c/0.1/${dashed}`))[1].cv, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; return n; }; return inked(true) / inked(false); }));
  assert.ok(share.every(x => x > 0.35 && x < 0.65), `${share}`);
  await p.context().close();
}

// A washer is in front of whatever hangs over it: a funnel or a saw used to hide one, and then a board seemed to have two.
{
  const p = await visit({ at: 3, got: { 1: 7, 2: 7 }, met: { wrench: 1 } }, { reducedMotion: 'reduce' });
  const brass = async t => { await p.evaluate(t => hangTime.hang(t ? [t] : []), t); await redrawn(p); return p.evaluate(() => { const v = document.getElementById('wall'), k = v.width / 12.84, [x, y] = hangTime.state.board.washers[0], d = v.getContext('2d').getImageData((x + 0.42 - 0.34) * k, (y + 1.3 - 0.34) * k, 0.68 * k, 0.68 * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i] > d[i + 2] + 70) n++; return n; }); };
  await p.evaluate(() => { hangTime.state.board.washers.splice(0, 3, [6.5, 6.5]); }); const bare = await brass(); assert.ok(bare > 100, `${bare} brass dots`);
  for (const t of [{ k: 'funnel', c: 6, row: 7, r: 0, f: 0 }, { k: 'wrench', c: 5, row: 6, r: 0, f: 0 }, { k: 'magnet', c: 6, row: 6, r: 0, f: 0 }]) { const n = await brass(t); assert.ok(n > bare * 0.9, `${n} of ${bare} under the ${t.k}`); }
  await p.context().close();
}

// The tape on a hammer that was there already swings with it. It used to stay behind in the air.
{
  const p = await visit({ at: 69, got: { 68: 7 } }, { before: byHand }), tape = () => p.evaluate(() => { // how much of it there is halfway down the handle: where the hammer is now, and where it hung
    const v = document.getElementById('wall'), k = v.width / 12.84, c = v.getContext('2d'), h = hangTime.state.world.hammers[0]; window.hung ??= [h.x, h.y];
    return [[h.x, h.y], hung].map(([x, y]) => { const d = c.getImageData((h.px + 1.5 * x + 0.42 - 0.6) * k, (h.py + 1.5 * y + 1.3 - 0.6) * k, 1.2 * k, 1.2 * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 240) + Math.abs(d[i + 1] - 224) + Math.abs(d[i + 2] - 180) < 20) n++; return n; });
  });
  await p.evaluate(() => { hangTime.press(); step(1); }); const [whole] = await tape(); await p.evaluate(() => step(45)); const [now, left] = await tape(); assert.ok(whole > 200 && now > whole * 0.8 && left < whole * 0.1, `${whole} on the handle, then ${now}, and ${left} left behind`);
  await p.context().close();
}

// On a phone that manages ten frames a second, a run takes as long as it does anywhere, and nothing that rocks shakes itself
// to pieces. What the first drag of each tool needs is drawn before anybody drags one.
{
  const p = await visit({ at: 57, got: { 1: 7 }, met: { wrench: 1, hammer: 1 } }, { before: byHand, deviceScaleFactor: 1 });
  const [quick, slow] = await p.evaluate(() => [1000 / 60, 100].map(ms => { hangTime.openBoard(57); hangTime.hang(hangTime.state.board.sol); hangTime.press(); return run(ms) * ms / 1000; })); assert.ok(Math.abs(quick - slow) < 0.25, `${quick} s and ${slow} s`);
  const swings = await p.evaluate(() => { const all = []; for (let i = 0; i < 30; i++) { step(1, 100); all.push(hangTime.state.moving.split(',')); } return all; }); assert.ok(swings.every(([, , , can]) => Math.abs(+can) < 0.2), JSON.stringify(swings.slice(0, 6))); assert.equal(swings.at(-1).join(), 'false,0,0,0');
  await p.evaluate(() => hangTime.openBoard(70)); await until(() => p.evaluate(() => { const keys = [...hangTime.painter.sprites.keys()]; return hangTime.state.board.bag.every(k => ['shadow/', 'line/'].every(x => keys.some(key => key.startsWith(x + k + '/')))); }), 5000, 'the drawer’s tools aren’t ready to be dragged');
  await p.context().close();
}

// With a mouse: drag, Space, look, change something, Space. The button that was pressed doesn't keep Space for itself, and
// no ring is drawn round the board. Somebody using Tab keeps their place, and Space presses what they're on.
{
  const p = await visit({ at: 5, got: { 1: 7, 2: 7, 3: 7, 4: 7 }, met: { wrench: 1, free: 1 } }, { viewport: { width: 1280, height: 800 }, hasTouch: false }), { at: spot, middle } = await finger(p);
  const drag = async (from, to) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(50); };
  const space = async () => { await p.keyboard.press('Space'); return p.evaluate(() => [hangTime.state.phase, hangTime.state.up.length, document.querySelector('#wall:focus-visible') ? 'ring' : ''].join()); };
  await drag(await middle('#drawer button'), await spot(6, 5)); assert.equal(await space(), 'run,1,'); assert.equal(await space(), 'hang,1,');
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 4, row: 6, r: 0, f: 0 }])); await drag(await spot(6, 6.5), await spot(7, 8.5)); assert.equal(await space(), 'run,1,', 'after a drag on the wall'); await space();
  await p.mouse.click(...await spot(7, 8.5)); await p.click('[data-do="on"]'); assert.equal(await space(), 'run,1,', 'after the swing button'); await space();
  await p.click('#hint'); assert.equal(await space(), 'run,1,', 'after the outline button'); await space(); assert.equal(await p.evaluate(() => hangTime.state.save.lines[5]), 1);
  await p.click('#menu'); await p.click('.close'); assert.equal(await space(), 'run,1,', 'after the list'); await space();
  await p.focus('#hint'); await p.keyboard.press('Tab'); await space(); assert.deepEqual(await p.evaluate(() => [document.activeElement.id, hangTime.state.save.sound, hangTime.state.phase]), ['sound', false, 'hang']);
  await p.evaluate(() => hangTime.openFree()); const n = await p.evaluate(() => hangTime.state.up.length), balls = () => p.evaluate(() => hangTime.state.balls.length);
  await p.click('#beat'); await p.keyboard.press('Space'); assert.equal(await balls(), 1, 'from the slider'); await p.focus('#beat'); await p.keyboard.press('Space'); assert.deepEqual([await balls(), await p.evaluate(() => hangTime.state.up.length)], [2, n]);
  await p.context().close();
}

// One tap does one thing. The big button turns into another one under the thumb, so a second tap in the same breath
// does nothing. Keys aren't held up.
{
  const p = await visit(), hand = await finger(p), now = () => p.evaluate(() => [hangTime.state.id, hangTime.state.phase, hangTime.state.up.length, hangTime.state.save.drops[hangTime.state.id] ?? 0].join());
  // The page's clock is held between two taps, or a busy machine could take longer over the second than a breath.
  const hold = yes => p.evaluate(yes => { const t = performance.now(); if (yes) performance.now = () => t; else delete performance.now; }, yes);
  const twice = async (x, y) => { await hold(true); for (let i = 0; i < 2; i++) { await hand.send('touchStart', x, y); await hand.send('touchEnd'); await p.waitForTimeout(100); } await hold(false); };
  const ends = () => p.evaluate(() => new Promise(done => (function look() { if (hangTime.state.phase !== 'run') { const t = performance.now(); performance.now = () => t; done(hangTime.state.phase); } else setTimeout(look, 4); })()));
  await p.evaluate(() => hangTime.hang(hangTime.state.board.sol)); await twice(...await hand.middle('#drop')); assert.equal(await now(), '1,run,1,1', 'two taps on Drop');
  const stop = await hand.middle('#drop'); assert.equal(await ends(), 'won'); await hand.tap(...stop); await hand.tap(...await hand.middle('#result .big')); await hand.tap(...await hand.at(6, 12)); assert.equal(await now(), '1,won,1,1', 'the card stays to be read');
  await hold(false); await breath(p); await twice(...await hand.middle('#result .big')); await p.waitForTimeout(100); assert.equal(await now(), '2,hang,0,0', 'two taps on Next board');
  await breath(p); await p.tap('#drop'); await ends(); await hand.tap(...stop); assert.equal(await now(), '2,hang,0,1', 'Stop, just as it lands');
  await hold(false); await breath(p); await p.tap('#drop'); assert.equal(await now(), '2,run,0,2'); await p.evaluate(() => hangTime.press());
  await win(p); await p.keyboard.press('Enter'); await p.waitForTimeout(50); await p.keyboard.press('Space'); assert.equal(await now(), '3,run,0,1', 'and keys count straight away');
  // But Space, which is Stop until the card comes and then its button: not at once, and not while it's held down from before.
  const toCard = () => p.evaluate(() => { hangTime.openBoard(3); hangTime.hang(hangTime.state.board.sol); document.getElementById('wall').focus(); });
  await toCard(); await p.keyboard.press('Space'); assert.equal(await ends(), 'won'); await p.keyboard.press('Space'); await p.waitForTimeout(50); assert.match(await now(), /^3,won,/, 'Space at once'); assert.equal(await p.isVisible('#result'), true);
  await hold(false); await breath(p); await p.keyboard.press('Space'); await p.waitForTimeout(50); assert.match(await now(), /^4,hang,/, 'and a moment later');
  await toCard(); await p.keyboard.down('Space'); assert.equal(await ends(), 'won'); await hold(false); await breath(p); for (let i = 0; i < 3; i++) await p.keyboard.down('Space'); await p.keyboard.up('Space'); await p.waitForTimeout(50); assert.match(await now(), /^3,won,/, 'held through the landing');
  await p.keyboard.press('Space'); await p.waitForTimeout(50); assert.match(await now(), /^4,hang,/, 'and pressed again');
  await p.context().close();
}

// While something is in the hand the only key is Esc, which puts it back.
{
  const p = await visit({ at: 5, got: { 1: 7, 2: 7, 3: 7, 4: 7 }, met: { wrench: 1, free: 1 } }, { viewport: { width: 1280, height: 800 }, hasTouch: false }), { at: spot, middle } = await finger(p);
  const now = () => p.evaluate(() => { const s = hangTime.state; return [s.phase, s.up.map(t => [t.k, t.c, t.row, t.r].join('-')).join(' '), s.sel?.k ?? '', s.board.drop, s.board.can.x, s.balls.length].join(); }), keys = async () => { for (const k of ['Space', 'r', 'e', 'f', 'ArrowLeft', 'Delete', 'h']) await p.keyboard.press(k); };
  const hold = async (from, to) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps: 6 }); };
  const one = [{ k: 'wrench', c: 4, row: 6, r: 1, f: 0 }];
  await p.evaluate(l => hangTime.hang(l), one); const before = await now(), lines = () => p.evaluate(() => hangTime.state.save.lines[5] ?? 0);
  await hold(await spot(5.5, 6.8), await spot(6.5, 9.8)); await keys(); assert.match(await now(), /^hang,wrench-.*,wrench,/); assert.deepEqual(await p.evaluate(() => ['F5', 'Tab', 'r', 'ArrowUp'].map(key => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))), [true, true, false, false], 'the browser’s own keys still work'); assert.equal(await lines(), 0); await p.mouse.up(); assert.match(await now(), /^hang,wrench-5-9-1,wrench,/, 'dropped where it was let go');
  await p.evaluate(l => hangTime.hang(l), one); await hold(await spot(5.5, 6.8), await spot(6.5, 9.8)); await p.keyboard.press('Escape'); assert.equal((await now()).replace(',wrench,', ',,'), before); await p.mouse.up(); assert.equal((await now()).replace(',wrench,', ',,'), before, 'put back');
  await p.evaluate(l => hangTime.hang(l), one); const tile = await middle('#drawer button'); await hold(tile, await spot(6.5, 9.8)); await p.keyboard.press('Escape'); await p.mouse.move(...tile); await p.mouse.up(); await p.waitForTimeout(30); assert.equal(await now(), before, 'back in the drawer');
  await p.mouse.click(...await spot(5.5, 6.8)); const [hx, hy] = [4.5 + 4.1 * 3 / Math.sqrt(10), 6.5 + 4.1 / Math.sqrt(10)]; await hold(await spot(hx, hy), await spot(4.5, 10.6)); assert.notEqual((await now()).replace(',wrench,', ',,'), before); await p.keyboard.press('Escape'); await p.mouse.up(); assert.equal((await now()).replace(',wrench,', ',,'), before, 'swung back');
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang([]); }); const free = await now(); for (const [x, y] of [[3.5, -0.8], [9, 15.6]]) { await hold(await spot(x, y), await spot(6, y)); assert.notEqual(await now(), free); await p.keyboard.press('Escape'); await p.mouse.up(); assert.equal(await now(), free); }
  // Holding Space down is one drop.
  await p.evaluate(() => hangTime.openBoard(5)); await p.keyboard.down('Space'); await p.keyboard.down('Space'); await p.keyboard.down('Space'); await p.keyboard.up('Space'); assert.deepEqual(await p.evaluate(() => [hangTime.state.phase, hangTime.state.save.drops[5]]), ['run', 1]);
  await p.context().close();
}

// A finger whose end never reached the page doesn't hold up the next one, and what it had goes back.
{
  const p = await visit({ at: 5, got: { 1: 7, 2: 7, 3: 7, 4: 7 }, met: { wrench: 1 } }), hand = await finger(p);
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 4, row: 6, r: 1, f: 0 }])); const [x, y] = await hand.at(5.5, 6.8);
  await p.evaluate(([x, y]) => { for (const [type, dy] of [['pointerdown', 0], ['pointermove', 90]]) document.getElementById('wall').dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y + dy })); }, [x, y]);
  await hand.tap(...await hand.at(10, 3)); assert.deepEqual(await p.evaluate(() => [hangTime.state.up[0].row, hangTime.state.sel, document.getElementById('wall').className]), [6, null, '']);
  await hand.tap(x, y); assert.equal(await p.evaluate(() => hangTime.state.sel?.k), 'wrench'); await p.tap('#drop'); assert.equal(await p.evaluate(() => hangTime.state.phase), 'run');
  await p.context().close();
}

// A board that's done has a way on from it: after another go, and the next time the game is opened.
{
  const p = await visit({ at: 12, got: { 12: 3 }, met: { wrench: 1, saw: 1 } }), words = () => p.evaluate(() => [...document.querySelectorAll('#say, #onward')].filter(e => !e.hidden).map(e => e.textContent).join(' | '));
  const miss = async () => { await p.evaluate(() => { hangTime.hang([]); hangTime.press(); }); assert.equal(await p.isVisible('#onward'), false, 'not during a run'); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); };
  assert.equal(await words(), 'You’ve done this one. One washer still up there. | Next board');
  await win(p); assert.equal(await p.isVisible('#onward'), false, 'the card has one'); await p.tap('#result .plain'); assert.equal(await words(), 'The chalk line is the run that worked. | Next board');
  await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await words(), 'You’ve done this one, washers and all. | Next board');
  await miss(); assert.match(await words(), /^Just wide.* \| Next board$/); await p.tap('#drawer button'); assert.equal(await words(), '', 'nor with a tool selected');
  await p.keyboard.press('Escape'); await p.tap('#onward'); assert.equal(await p.evaluate(() => hangTime.state.id), '13'); assert.equal(await p.isVisible('#onward'), false, 'board 13 is still to do');
  await p.evaluate(() => { hangTime.state.save.got[80] = 7; hangTime.openBoard(80); }); await breath(p); await p.tap('#onward'); assert.equal(await p.isVisible('#sheet'), true, 'from the last board, to the list');
  await p.context().close();
}

// Every kind of tool is introduced by name, one at a time, and a chapter's first board always shows off its own.
{
  const p = await visit({ at: 1, got: { 2: 7 } }), say = () => p.locator('#say').innerText(), met = () => p.evaluate(() => Object.keys(hangTime.state.save.met).sort().join());
  const miss = async () => { await p.evaluate(() => { hangTime.hang([]); hangTime.press(); }); await p.waitForFunction(() => hangTime.state.phase !== 'run', null, { timeout: 25000 }); return say(); };
  await p.clock.setFixedTime(new Date('2026-12-28T10:00:00')); await p.evaluate(() => hangTime.openDay()); assert.deepEqual(await p.evaluate(() => [...hangTime.state.board.bag]), ['gun', 'funnel', 'tape']);
  assert.equal(await say(), 'Heat gun. Blows the ball the way it’s pointing.'); assert.equal(await met(), 'gun,wrench', 'the wrench by board 1');
  assert.match(await miss(), /^Funnel\. Catches wide/); assert.match(await miss(), /^Tape\. There’s a spring in it/); assert.match(await miss(), /^On the bench, \d+ holes left of the can\.$/);
  const open = async n => { await p.evaluate(n => hangTime.openBoard(n), n); return say(); };
  assert.match(await open(27), /^Tape\. There’s a spring/, 'though it has been met'); await p.evaluate(() => { hangTime.state.save.got[27] = 7; }); assert.match(await open(27), /^You’ve done/);
  // What's fixed there, and by what.
  await p.evaluate(() => { for (const k of ['saw', 'magnet', 'elbow', 'hammer']) hangTime.state.save.met[k] = 1; });
  assert.deepEqual([await open(8), await open(10), await open(12), await open(14), await open(15), await open(5)], ['Two tools to hang. The plate stays put.', 'One tool to hang. The plates stay put.', 'One tool to hang. The taped ones stay put.', 'One tool to hang. The taped one stays put.', 'Two tools to hang.', 'Two tools to hang.']);
  await open(8); const [x, y] = await p.evaluate(() => { const t = hangTime.state.board.fixed[0]; return [t.c + 0.5, t.row + 0.5]; }), hand = await finger(p); await hand.tap(...await hand.at(x, y)); assert.equal(await say(), 'Leave the license plate. It’s screwed on.');
  await p.context().close();
}

// The wall stays the size it is, and where it is, whatever stands in the strip under it. That used to grow with its words and
// shrink again, and on a short phone the wall went with it, under the finger. The words keep inside the strip.
{
  const met = Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'].map(k => [k, 1])), p = await visit({ at: 18, got: { 1: 7, 15: 7, 17: 7, 18: 3 }, met }, { before: byHand, deviceScaleFactor: 1 });
  for (const [width, height] of [[375, 553], [320, 568]]) {
    await p.setViewportSize({ width, height });
    const { walls, spills, on, small } = await p.evaluate(() => {
      const walls = {}, spills = [], el = id => document.getElementById(id), rect = id => el(id).getBoundingClientRect();
      const look = what => { // what the strip holds, before the wall is measured again, and then the wall
        const s = rect('strip'); for (const id of ['say', 'first']) { const w = rect(id); if (w.height && (w.top < s.top - 0.5 || w.bottom > s.bottom + 0.5)) spills.push(`${what}: ${el(id).textContent}`); }
        dispatchEvent(new Event('resize')); const { x, y, width, height } = rect('wall'); (walls[[x, y, width, height].map(v => Math.round(v * 10) / 10).join()] ??= []).push(what);
      };
      const tap = q => document.querySelector(q).click();
      delete hangTime.state.save.met.free; hangTime.state.save.free = ''; hangTime.openFree(); if (!el('first').offsetWidth) spills.push('no first words'); look('Free hang'); tap('#drip'); look('dropping'); tap('#drip'); tap('#drawer button'); look('hung in Free hang');
      hangTime.openBoard(9); hangTime.hang([]); look('a greeting'); tap('#drawer button'); look('selected'); tap('#drop'); look('falling'); run(50); look('on the bench');
      hangTime.openDay(); look('the day'); Object.assign(hangTime.state.save.day[hangTime.state.id], { done: true, got: 3, drops: 1 }); hangTime.openDay(); look('the day, done'); if (!rect('tellday').width) spills.push('no Share');
      hangTime.openBoard(18); const b = hangTime.state.board; b.can = { x: b.can.x > 6 ? 2 : 10, y: 16.2 }; hangTime.hang(b.sol); delete hangTime.state.save.lines[18];
      const on = [], small = []; for (let i = 1; i <= 12; i++) { hangTime.press(); run(50); look(`miss ${i}`); if (rect('onward').width) on.push(i); if (el('say').className) small.push(i); }
      for (let n = 1; n <= 80; n++) { hangTime.openBoard(n); look(`board ${n}`); }
      return { walls, spills, on, small };
    });
    assert.deepEqual(spills, [], `${width} by ${height}`); assert.equal(Object.keys(walls).length, 1, `${width} by ${height}: ${JSON.stringify(walls)}`);
    // The way on from a board that's done waits where there's no room for it beside the words, and it's back with the next ones.
    assert.deepEqual([on.includes(3), on.includes(4), small.includes(4), small.includes(3)], [width > 320, true, false, true], `${width} by ${height}: ${on} and ${small}`);
  }
  await p.context().close();
}

// At every size, upright and on its side: no button lies under something else, a finger gets about 44 px, and the card
// holds what's in it and leaves the can in sight.
{
  const met = Object.fromEntries(['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer', 'free'].map(k => [k, 1])), p = await visit({ at: 9, got: { 1: 7 }, met });
  const buttons = () => p.evaluate(() => { // what's wrong with them
    const bad = [];
    for (const b of document.querySelectorAll('#app button, #app input')) {
      const r = b.getBoundingClientRect(), d = b.closest('#drawer')?.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (!r.width || getComputedStyle(b).visibility === 'hidden' || b.closest('[inert]') || (d && (x > d.right || y > d.bottom))) continue; // not there, or still to be scrolled to
      const hits = (x, y) => b.contains(document.elementFromPoint(x, y)), name = b.id || b.dataset.do || b.dataset.k || b.textContent;
      if (!hits(x, y)) bad.push(name + ' is covered'); else if (r.height < 60 && !(hits(x, y - 21) && hits(x, y + 21))) bad.push(name + ' is hard to hit');
      if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(name + ' is off the screen');
    }
    const s = document.getElementById('strip'); if (s.scrollWidth > s.clientWidth) bad.push('the strip spills');
    return bad;
  });
  const sizes = [[320, 568], [360, 640], [390, 664], [390, 844], [844, 390], [640, 300], [568, 320], [768, 1024], [1280, 800]];
  for (const [width, height] of sizes) {
    const size = `${width} by ${height}`; await p.setViewportSize({ width, height }); await redrawn(p);
    await p.evaluate(() => { hangTime.openBoard(9); hangTime.hang([]); }); assert.deepEqual(await buttons(), [], size);
    await p.evaluate(() => document.querySelector('#drawer button').click()); assert.equal(await p.isVisible('#grip'), true); assert.equal(await p.isVisible('#rain'), false, 'not on a board'); assert.deepEqual(await buttons(), [], size + ', selected');
    await p.evaluate(() => hangTime.openFree()); assert.deepEqual(await buttons(), [], size + ', Free hang');
    // The balls can be stopped and started with a tool selected, and it stays selected. The handsaw has the most buttons.
    await p.evaluate(() => { hangTime.hang([]); document.querySelector('#drip').click(); document.querySelector('#drawer [data-k="saw"]').click(); }); assert.deepEqual(await buttons(), [], size + ', selected in Free hang');
    const rain = () => p.evaluate(() => [...document.querySelectorAll('.drip')].map(b => b.getAttribute('aria-pressed')).join()); assert.equal(await rain(), 'true,true'); await p.tap('#rain'); assert.equal(await rain(), 'false,false', size); await p.tap('#rain'); assert.equal(await rain(), 'true,true'); assert.deepEqual(await p.evaluate(() => [hangTime.state.sel?.k, document.getElementById('grip').hidden]), ['saw', false]);
  }
  // The longest things the card has to say, with two washers missed: the first time any is, a better run than before, the
  // end of the first chapter and of the second, and every board.
  const upTo = (n, but = {}) => ({ ...Object.fromEntries([...Array(n).keys()].map(i => [i + 1, 7])), ...but });
  for (const [n, got, drops, day, heading, words, button] of [
    [1, {}, 0, {}, 'In the can.', 'First drop. Two washers still up there. They’re extras.', 'Next board'],
    [9, { 1: 3, 9: 0 }, 41, {}, 'In the can.', 'Drop 42. One washer, up from none. The outlines go past all three.', 'Next board'],
    [10, { 1: 7, 10: 7 }, 41, {}, 'In the can.', 'Drop 42. Two washers still up there. They’re extras. The outlines go past all three.', 'Next board'],
    [8, upTo(7), 41, {}, 'That’s the wrenches.', '8 boards, 22 of 24 washers. Today’s board is in the list too, a new one every day.', 'On to the handsaw'],
    [16, upTo(15), 41, { x: {} }, 'That’s the handsaw.', 'Drop 42. 8 boards, 22 of 24 washers.', 'On to the elbow'],
    [80, upTo(79), 41, {}, 'That’s every board.', 'Drop 42. 80 boards, 238 of 240 washers.', 'All boards'],
  ]) {
    await p.evaluate(([n, got, drops, day]) => { const s = hangTime.state.save; Object.assign(s, { got, day }); s.drops[n] = drops; delete s.met.washers; hangTime.openBoard(n); hangTime.state.board.washers.splice(1, 2, [11.5, 0.5], [11.5, 0.5]); }, [n, got, drops, day]); await win(p); assert.equal(await p.locator('#tray').evaluate(e => e.inert), true);
    assert.deepEqual([await p.locator('#result h2').textContent(), await p.locator('#result p').textContent(), await p.locator('#result .big').textContent()], [heading, words, button]);
    for (const [width, height] of sizes) {
      const size = `${width} by ${height}, board ${n}`; await p.setViewportSize({ width, height }); await redrawn(p);
      assert.deepEqual(await buttons(), [], size);
      const card = await p.evaluate(() => { const r = document.getElementById('result'), b = r.getBoundingClientRect(), w = document.getElementById('wall').getBoundingClientRect(); return { spills: r.scrollHeight - r.clientHeight, over: b.left < w.right ? (w.bottom - b.top) / (w.width / 12.84) : 0 }; });
      assert.ok(card.spills <= 0 && card.over < 0.7, `the card at ${size}: ${JSON.stringify(card)}`); // the bench is 0.62 of a hole
    }
  }
  await p.context().close();
}

// The list keeps its bar in sight, starts at the top while the board they're on can be seen from there, and says why a tag
// is shut.
{
  const done = n => Object.fromEntries([...Array(n).keys()].map(i => [i + 1, 7])), looks = p => p.evaluate(() => { const at = q => { const r = document.querySelector(q)?.getBoundingClientRect(); return !!r?.width && r.top >= 0 && r.bottom <= innerHeight; }; return { scrolled: Math.round(document.getElementById('sheet').scrollTop), here: at('.here'), close: at('.close'), today: at('.top .small') }; });
  const p = await visit({ at: 13, got: done(12) }); await p.clock.setFixedTime(new Date('2027-01-05T10:00:00')); await p.tap('#menu'); const l = await looks(p); assert.deepEqual([l.here, l.close, l.today], [true, true, true], 'with a week of days over it'); await p.tap('.close'); await p.waitForTimeout(60);
  await p.clock.setFixedTime(new Date('2026-12-24T10:00:00')); await p.tap('#menu'); assert.deepEqual(await looks(p), { scrolled: 0, here: true, close: true, today: false });
  const tag = n => p.locator('.tags button').nth(n - 1), line = n => tag(n).locator('xpath=../../p').innerText();
  assert.equal(await tag(20).getAttribute('aria-label'), 'Board 20, not open yet'); assert.deepEqual([await tag(20).evaluate(e => e.tabIndex), await tag(17).evaluate(e => e.tabIndex)], [-1, 0]); const about = await line(20), top = async () => (await tag(20).boundingBox()).y;
  await tag(20).scrollIntoViewIfNeeded(); await p.waitForTimeout(50); const y = await top(); await tag(20).tap({ force: true }); assert.equal(await line(20), 'Board 20 opens once you’ve done board\u00a017.'); assert.equal(await top(), y, 'the tags stay where they were'); assert.equal(await p.isVisible('#sheet'), true);
  await tag(40).scrollIntoViewIfNeeded(); await tag(40).tap({ force: true }); assert.deepEqual([await line(20), await line(40)], [about, 'Board 40 opens once you’ve done board\u00a037.']);
  // A chapter with two tools says which is which, and its count is clear of the words under it, on a line of its own if need be.
  const lines = () => p.evaluate(() => [...document.querySelectorAll('.wall h2:has(small)')].map(h => { const [a, b, c] = [h, h.querySelector('small'), h.nextElementSibling].map(e => e.getBoundingClientRect()), t = document.createRange(); t.selectNodeContents(h.firstChild); const n = t.getBoundingClientRect(); return b.bottom <= c.top + 3 && b.right <= a.right + 1 && (b.left >= n.right || b.top >= n.bottom - 4); }));
  assert.equal(about, 'Elbow. Turns a fall into a shot sideways, or a sideways shot into a fall. Funnel. Catches wide and lets the ball go straight down the middle.');
  await p.evaluate(got => { hangTime.state.save.got = got; }, done(80)); for (const width of [320, 360, 390, 1280]) { await p.setViewportSize({ width, height: 800 }); await p.tap('.close'); await p.waitForTimeout(60); await p.tap('#menu'); const all = await lines(); assert.deepEqual(all, Array(8).fill(true), `the counts at ${width}`); }
  await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(got => { hangTime.state.save.got = got; }, done(12)); await p.tap('.close'); await p.waitForTimeout(60); await p.tap('#menu');
  await p.evaluate(() => { document.getElementById('sheet').scrollTop = 0; }); await p.tap('.note button'); await p.waitForFunction(() => document.getElementById('sheet').scrollTop > 800); await p.waitForTimeout(700);
  assert.equal(await p.evaluate(() => { const h = document.activeElement.getBoundingClientRect(); return document.activeElement.textContent === 'What’s in the drawer' && h.top >= document.querySelector('.top').getBoundingClientRect().bottom - 1 && h.top < innerHeight; }), true, 'the how-to, clear of the bar');
  await p.context().close();
  for (const [width, height] of [[390, 844], [320, 568], [844, 390], [1280, 800]]) {
    const q = await visit({ at: 38, got: done(37) }, { viewport: { width, height } }); await q.tap('#menu'); const l = await looks(q); assert.ok(l.scrolled > 0); assert.deepEqual([l.here, l.close, l.today], [true, true, true], `${width} by ${height}`);
    await q.tap('.close'); assert.equal(await q.isVisible('#sheet'), false); await q.tap('#menu'); await q.tap('.top .small >> text=Free hang'); assert.deepEqual([await q.isVisible('#sheet'), await q.evaluate(() => hangTime.state.mode)], [false, 'free']);
    await q.tap('#menu'); assert.deepEqual([(await looks(q)).scrolled, await q.isVisible('.top .small')], [0, false]);
    await q.context().close();
  }
}

// The yellow handle turns a tool as far as the finger goes, from wherever on it it was taken, and leaves the tool beside it
// alone.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2||||', met: { free: 1 } }), hand = await finger(p), now = () => p.evaluate(() => [hangTime.state.sel?.k, ...hangTime.state.up.map(t => t.r)].join());
  await p.evaluate(() => hangTime.hang([{ k: 'tape', c: 5, row: 7, r: 0, f: 0 }])); await hand.tap(...await hand.at(5.5, 7.5)); assert.equal(await now(), 'tape,0');
  // Off the middle of it, a wobble is nothing. Round by a twelfth, it's two of the twenty-four, and back again.
  for (const [ox, oy] of [[0, 0], [0, 0.6], [0.4, -0.4], [-0.3, 0.6]]) {
    const [x, y] = await hand.at(5.5 + 1.75 + ox, 7.5 + oy), [cx, cy] = await hand.at(5.5, 7.5), a = Math.atan2(y - cy, x - cx), l = Math.hypot(x - cx, y - cy), round = d => [cx + l * Math.cos(a + d), cy + l * Math.sin(a + d)];
    await hand.send('touchStart', x, y); for (const [dx, dy] of [[1, 0], [0, 1], [-1, -1], [0, 3]]) { await hand.send('touchMove', x + dx, y + dy); assert.equal(await now(), 'tape,0', `a wobble at ${ox}, ${oy}`); }
    for (let i = 1; i <= 10; i++) await hand.send('touchMove', ...round(Math.PI / 6 * i / 10)); assert.equal(await now(), 'tape,2', `from ${ox}, ${oy}`); for (let i = 9; i >= 0; i--) await hand.send('touchMove', ...round(Math.PI / 6 * i / 10)); await hand.send('touchEnd'); assert.equal(await now(), 'tape,0');
  }
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 2, row: 5, r: 0, f: 0 }, { k: 'tape', c: 7, row: 5, r: 0, f: 0 }])); await hand.tap(...await hand.at(4, 5.5)); assert.equal(await now(), 'wrench,0,0');
  await hand.tap(...await hand.at(6.65, 5.5)); assert.equal(await now(), 'wrench,1,0', 'a tap on the handle swings it one hole on, as one on the tool does'); await hand.tap(...await hand.at(7.3, 5.5)); assert.equal(await now(), 'tape,1,0', 'the tape beside it');
  // Let go where it can't hang, it says why, and so does a swing with nowhere to go.
  await p.evaluate(() => hangTime.hang([{ k: 'saw', c: 5, row: 1, r: 0, f: 0 }])); await hand.tap(...await hand.at(8, 1.6)); assert.equal(await now(), 'saw,0'); await hand.drag(await hand.at(5.5 + 5.85, 1.5), await hand.at(9, -1)); assert.deepEqual([(await now()).split(',')[0], (await inFree(p)).words], ['saw', 'There’s no peg hole there for its second hook.']); await hand.tap(...await hand.at(1, 14)); assert.equal((await inFree(p)).words, '', 'until the next touch');
  await p.evaluate(() => hangTime.hang([{ k: 'wrench', c: 2, row: 7, r: 0, f: 0, s: 0 }, ...[3, 5, 9, 11].flatMap(row => [1, 3, 5, 7].map(c => ({ k: 'tape', c, row, r: 0, f: 0 })))])); await hand.tap(...await hand.at(4, 7.5)); await hand.tap(...await hand.at(4, 7.5)); assert.deepEqual([(await now()).slice(0, 8), (await inFree(p)).words], ['wrench,0', 'There’s no other way it can hang from there.']);
  await hand.tap(...await hand.at(1, 1)); await hand.tap(...await hand.at(4, 7.5)); await p.focus('[data-do="on"]'); await p.keyboard.press('Enter'); assert.equal(await p.isVisible('#grip'), false); await p.waitForFunction(() => !document.getElementById('grip').hidden, null, { timeout: 6000 }); assert.equal(await p.evaluate(() => document.activeElement.dataset.do), 'on', 'the keys are where they were');
  await p.context().close();
}

// A finger is as wide on a small wall as on a big one: 20 px off the yellow handle still takes it, and 30 px off, on bare
// wall or on the red beside it, doesn't let go of the tool. What comes out of the drawer is held clear of the finger, and can
// still be hung anywhere along the bottom.
for (const [width, height] of [[375, 553], [320, 568], [844, 390], [740, 304]]) {
  const p = await visit({ at: 'free', free: '3.5|6,16.2||||', met: { free: 1 } }, { viewport: { width, height } }), hand = await finger(p), now = () => p.evaluate(() => [hangTime.state.sel?.k ?? '', ...hangTime.state.up.map(t => [t.c, t.row, t.r].join('-'))].join()), size = `${width} by ${height}`;
  const hang = async t => { await p.evaluate(t => hangTime.hang([t]), t); await hand.tap(...await hand.at(t.c + 0.5, t.row + 0.5)); assert.equal((await now()).split(',')[0], t.k); }, cell = await p.evaluate(() => hangTime.painter.cell);
  const [dx, dy] = await hand.at(5.5 + 1.75, 7.5), around = r => [...Array(8).keys()].map(i => [dx + r * Math.cos(i * Math.PI / 4), dy + r * Math.sin(i * Math.PI / 4)]), tape = { k: 'tape', c: 5, row: 7, r: 0, f: 0 };
  for (const [i, [x, y]] of around(20).entries()) if (i !== 4) { await hang(tape); await hand.drag([x, y], [x - 30, y + 60]); const [sel, t] = (await now()).split(','); assert.ok(sel === 'tape' && /^5-7-[1-9]/.test(t), `${size}, taken at ${Math.round(x - dx)}, ${Math.round(y - dy)}: ${sel} ${t}`); }
  await hang(tape); for (const [x, y] of around(30)) if (x > dx - 8) { await hand.tap(x, y); assert.equal(await now(), 'tape,5-7-0', `${size}, missed at ${Math.round(x - dx)}, ${Math.round(y - dy)}`); }
  await hand.tap(dx + 44, dy); assert.equal(await now(), ',5-7-0', 'further off');
  const edge = { k: 'tape', c: 1, row: 7, r: 12, f: 0 }, wall = await p.locator('#wall').boundingBox(); await hang(edge); await hand.tap(wall.x - 16, (await hand.at(0, 7.5))[1]); assert.equal(await now(), 'tape,1-7-12', `${size}, on the red`);
  // Towards the hook, as near as that is on the tool: it's dragged by that end.
  const wrench = { k: 'wrench', c: 3, row: 7, r: 0, f: 0, s: 0 }; await hang(wrench); const [wx, wy] = await hand.at(3.5 + 3.7, 7.5); await hand.drag([wx - 20, wy], [wx - 20, wy + 90]); assert.match(await now(), /^wrench,3-(8|9|1\d)-0$/, `${size}, by its end`);
  const up = Math.min(2.2, Math.max(1.5, 36 / cell)), tile = async k => { await p.evaluate(k => { hangTime.hang([]); document.querySelector(`#drawer [data-k="${k}"]`).scrollIntoView({ inline: 'center', block: 'center' }); }, k); await p.waitForTimeout(60); return hand.middle(`#drawer [data-k="${k}"]`); };
  for (const c of [1, 2, 3, 9, 10]) { const from = await tile('tape'), over = width > height ? [from[0] - 60, from[1]] : [from[0], from[1] - 70], to = await hand.at(c + 0.5, 14.5 + up); await hand.send('touchStart', ...from); for (const [x, y] of [over, to, to]) { await hand.send('touchMove', x, y); await p.waitForTimeout(30); } await hand.send('touchEnd'); assert.match(await now(), new RegExp(`^tape,${c}-14-`), `${size}, along the bottom at ${c}`); }
  await p.context().close();
}

// The tool in the hand is in sight the whole way, over the drawer and past the frame, with its place in the drawer empty
// meanwhile. However a drag ends, and however many there have been, nothing of it stays behind.
{
  const p = await visit({ at: 'free', met: { free: 1, wrench: 1, saw: 1 } }), hand = await finger(p); await p.setViewportSize({ width: 390, height: 844 });
  const held = () => p.evaluate(() => { const h = document.getElementById('hand'), r = h.getBoundingClientRect(); return h.hidden ? null : { x: r.x + r.width / 2, y: r.y + r.height / 2, faint: +h.style.opacity < 0.9 }; });
  await p.evaluate(() => hangTime.openBoard(9)); const [tx, ty] = await hand.middle('#drawer button');
  await hand.reach([tx, ty], [tx + 5, ty - 60]); await redrawn(p); let h = await held(); assert.ok(h && Math.abs(h.x - tx - 5) < 40 && h.y < ty - 80, `clear of the finger: ${JSON.stringify(h)}`); assert.equal(await p.locator('#drawer button.out').count(), 1, 'its place is empty');
  await hand.send('touchCancel'); await redrawn(p); assert.deepEqual([await held(), await p.locator('#drawer button.out').count()], [null, 0]);
  // One that's up is under the finger at first, and rises clear of it as it's pulled away.
  await p.evaluate(() => { hangTime.openFree(); hangTime.hang([{ k: 'tape', c: 5, row: 9, r: 0, f: 0 }]); }); const [x, y] = await hand.at(5.5, 9.5), hole = (await hand.at(6.5, 9.5))[0] - x, above = [];
  await hand.send('touchStart', x, y); for (const d of [7, 20, 45, 80, 45]) { await hand.send('touchMove', x + d, y); await redrawn(p); above.push((y - (await held()).y) / hole); }
  await hand.send('touchCancel'); assert.ok(above[0] < 0.3 && above[1] > above[0] && above[2] > above[1] && Math.abs(above[2] - above[3]) < 0.05 && Math.abs(above[4] - above[3]) < 0.05 && above[3] - above[0] > 1.2, JSON.stringify(above));
  // A hundred of every kind.
  const ends = {
    let: async () => { await p.waitForTimeout(20); await hand.send('touchEnd'); }, cancelled: () => hand.send('touchCancel'), esc: async () => { await p.keyboard.press('Escape'); await hand.send('touchEnd'); },
    turned: async () => { await p.setViewportSize({ width: 844, height: 390 }); await p.setViewportSize({ width: 390, height: 844 }); await redrawn(p); await hand.send('touchEnd'); },
    list: async () => { await p.evaluate(() => document.getElementById('menu').click()); assert.equal(await p.isVisible('#sheet'), false, 'nothing else can be pressed'); await hand.send('touchEnd'); },
    link: async () => { await follow(p, wallLink('5.5|9,16.2|||t4720,m8300|')); await hand.send('touchEnd'); await p.evaluate(() => hangTime.openFree()); }, board: async () => { await p.evaluate(() => hangTime.openBoard(5)); await hand.send('touchEnd'); await p.evaluate(() => hangTime.openFree()); },
  }, names = Object.keys(ends);
  for (let i = 0; i < 100; i++) {
    const how = names[i % names.length], from = i % 5, dy = (i * 37) % 9;
    await p.evaluate(() => { hangTime.hang([{ k: 'wrench', c: 3, row: 7, r: 0, f: 0 }, { k: 'tape', c: 8, row: 4, r: 0, f: 0 }]); });
    if (from === 3) await hand.tap(...await hand.at(5, 7.5)); // select it, and take it by the handle
    const start = [() => hand.middle('#drawer button'), () => hand.at(5, 7.5), () => hand.at(8.5, 4.5), () => hand.at(3.5 + 4.1, 7.5), () => hand.at(i % 2 ? 9 : 3.5, i % 2 ? 15.5 : -0.8)][from];
    await hand.reach(await start(), i % 11 === 10 ? await hand.middle('#drop') : await hand.at((i * 7) % 12, from === 4 ? (i % 2 ? 15.5 : -0.8) : 3 + dy), 4);
    if (from < 3 && i % 11 !== 10) assert.equal(await p.evaluate(() => hangTime.state.held), true, `drag ${i}`);
    await ends[how](); await redrawn(p); if (how === 'let') await p.waitForFunction(() => document.getElementById('hand').hidden, null, { timeout: 2000 }); // one that wouldn't fit takes a moment to slide back
    const s = await p.evaluate(() => { const s = hangTime.state; return { held: s.held, hand: document.getElementById('hand').hidden, wall: document.getElementById('wall').className, out: document.querySelectorAll('#drawer .out').length, ghost: !!s.sel && !s.up.includes(s.sel), grip: document.getElementById('grip').hidden === !s.sel, wall2: s.save[s.id] !== undefined, off: s.up.some(t => t.c !== Math.round(t.c) || t.c < 0 || t.c > 11 || t.row < 0 || t.row > 14) }; });
    assert.deepEqual(s, { held: false, hand: true, wall: '', out: 0, ghost: false, grip: true, wall2: true, off: false }, `drag ${i}, ${how}`);
    if (['cancelled', 'esc', 'turned'].includes(how)) assert.deepEqual(await p.evaluate(() => hangTime.state.up.map(t => [t.k, t.c, t.row, t.r].join())), ['wrench,3,7,0', 'tape,8,4,0'], `drag ${i} put back`);
  }
  await p.context().close();
}

// Free hang starts with one button and what to do. The rest comes once something has been touched, and it stays.
{
  const shown = p => p.evaluate(() => ['drip', 'first', 'beat', 'tune', 'share', 'clear'].filter(id => document.getElementById(id).offsetWidth).join());
  const tune = 'drip,beat,tune,clear', own = 'drip,beat,share,clear'; // one that's as it came, and one that has been changed
  for (const [touch, then] of [[p => p.tap('#drip'), tune], [async p => { const f = await finger(p); await f.drag(await f.at(3.5, -0.8), await f.at(6, -0.8)); }, own], [p => p.tap('#drawer button').then(() => p.keyboard.press('Escape')), own]]) {
    const p = await visit(); await p.evaluate(() => hangTime.openFree()); assert.equal(await shown(p), 'drip,first'); assert.equal(await p.locator('#first').innerText(), 'Every wrench is a note. Press Keep dropping, then move one.'); await touch(p); assert.equal(await shown(p), then);
    await p.reload(); await p.waitForFunction(() => window.hangTime); assert.equal(await shown(p), then); await p.context().close();
  }
  const old = await visit({ at: 'free', free: '3.5|9,16.2|||w35d00,w65404|' }); assert.equal(await shown(old), 'drip,beat,share,clear', 'somebody who has been here before'); await old.context().close();
  const sent = await visit(null, { url: base + wallLink('5.5|2,16.2|||t4720,m8300|') }); await sent.waitForFunction(() => document.getElementById('say').hidden, null, { timeout: 9000 }); assert.equal(await shown(sent), 'drip,first'); assert.equal(await sent.locator('#first').innerText(), 'Every wrench is a note. Press Keep dropping, then move something.', 'with no wrench up'); await sent.context().close();
  // The drawer never looks full when there's more: half a tool shows at the end, and that side fades.
  for (const width of [320, 360, 375, 390, 393, 412, 430]) {
    const p = await visit(null, { viewport: { width, height: 800 } }); await p.evaluate(() => hangTime.openFree()); await p.waitForTimeout(60);
    const cut = () => p.evaluate(() => { const d = document.getElementById('drawer'), q = d.getBoundingClientRect(), r = [...d.children].map(b => b.getBoundingClientRect()).find(r => r.right > q.right); return [r ? Math.round((q.right - r.left) / r.width * 10) : 0, d.style.getPropertyValue('--before'), d.style.getPropertyValue('--after')].join(); });
    assert.equal(await cut(), '5,0px,22px', `at ${width}`); await p.evaluate(() => { document.getElementById('drawer').scrollLeft = 5000; }); await p.waitForTimeout(60); assert.match(await cut(), /,22px,0px$/);
    await p.context().close();
  }
  // The can stops at a tool that's in its way, says so once, and shows which.
  const p = await visit({ at: 'free', free: '3.5|9,16.2|||w65e00|', met: { free: 1 } }), hand = await finger(p); await p.evaluate(() => { window.nopes = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { if (this.type === 'triangle') nopes++; return start.apply(this, a); }; hangTime.hang([{ k: 'wrench', c: 4, row: 14, r: 0, f: 0 }]); });
  const can = () => p.evaluate(() => hangTime.state.board.can.x), red = () => p.evaluate(() => { const v = document.getElementById('wall'), k = v.width / 12.84, d = v.getContext('2d').getImageData(4 * k, 14 * k, 5 * k, 4 * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 70 && d[i + 1] < 110 && d[i + 2] < 80) n++; return n > 50; });
  await hand.tap(...await hand.at(1, 3)); await hand.reach(await hand.at(9, 15.4), await hand.at(6, 15.4)); await p.waitForTimeout(100); assert.deepEqual([await can() > 7, await red(), await p.evaluate(() => nopes)], [true, true, 2]); // one refusal is two knocks
  await hand.send('touchMove', ...await hand.at(5, 15.4)); await hand.send('touchMove', ...await hand.at(10, 15.4)); await p.waitForTimeout(100); assert.deepEqual([await can(), await red()], [10, false]); await hand.send('touchEnd');
  await p.context().close();
}

// A tap on the red round the board lets go of a tool, as one on bare wall does, and one in the header or on the chest doesn't.
for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
  const p = await visit({ at: 'free', met: { free: 1 } }, { viewport: { width, height } }), hand = await finger(p), box = q => p.locator(q).boundingBox();
  const wall = await box('#wall'), head = await box('header'), foam = await box('#foam'), sel = async (x, y) => { await p.evaluate(() => { hangTime.hang([]); document.querySelector('#drawer button').click(); }); await hand.tap(x, y); return p.evaluate(() => hangTime.state.sel?.k ?? ''); };
  assert.equal(await sel(wall.x - 10, wall.y + wall.height / 2), '', 'the red'); assert.equal(await sel(...await hand.at(1, 14)), '', 'the wall'); assert.equal(await sel(head.x + head.width / 2, head.y + 2), 'wrench', 'the header'); assert.equal(await sel(foam.x + 3, foam.y + 2), 'wrench', 'the chest');
  await p.context().close();
}

// A shorter time between balls counts from the last ball: moved from 2.4 seconds to 0.4 half a second after one, the next is
// due at once. A longer one leaves the next ball when it was.
{
  const p = await visit({ at: 'free', free: '3.5|9,16.2|||||2.4', met: { free: 1 } }, { before: byHand, deviceScaleFactor: 1 }), set = v => p.locator('#beat').fill(v), balls = n => p.evaluate(n => { step(n); return hangTime.state.balls.length; }, n);
  assert.equal(await p.evaluate(() => document.getElementById('beat').value), '2.4'); await p.tap('#drip'); assert.equal(await balls(30), 1); await set('0.4'); assert.equal(await balls(2), 2, 'at once'); assert.equal(await balls(20), 2); assert.equal(await balls(6), 3, 'and then in time');
  await set('2.4'); assert.equal(await balls(20), 3); assert.equal(await balls(8), 4); assert.equal(await balls(20), 4);
  await p.context().close();
}

// While balls keep dropping the phone is asked to stay awake, once, and it's let go when they stop, when something else is
// opened, when the game goes out of sight, and ten minutes after the last touch. A stand-in for the phone counts it. One that
// can't be asked, or says no, or takes its time, changes nothing.
{
  const phone = says => `window.awake = { asked: 0, held: 0, says: '${says}', wait: [] }; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async type => {
    awake.asked++; if (awake.says === 'later') await new Promise(done => awake.wait.push(done)); if (type !== 'screen' || awake.says === 'no' || document.hidden) throw new DOMException('no', 'NotAllowedError');
    const l = new EventTarget(); l.released = false; l.release = async () => { if (!l.released) { l.released = true; awake.held--; l.dispatchEvent(new Event('release')); } }; awake.held++; awake.last = l; return l; } } });
    window.sight = yes => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => !yes }); if (!yes && awake.last) awake.last.release(); document.dispatchEvent(new Event('visibilitychange')); };`;
  const start = says => visit({ at: 'free', met: { free: 1 } }, { before: says && phone(says), deviceScaleFactor: 1 }), now = async p => { await p.waitForTimeout(30); return p.evaluate(() => [awake.asked, awake.held, document.getElementById('drip').getAttribute('aria-pressed')].join()); };
  const p = await start('yes'); await p.tap('#drop'); assert.equal(await now(p), '0,0,false', 'one ball isn’t a tune');
  await p.tap('#drip'); assert.equal(await now(p), '1,1,true'); await p.tap('#drop'); await p.tap('#drawer button'); assert.equal(await now(p), '1,1,true', 'asked once, whatever is touched'); await p.tap('#rain'); assert.equal(await now(p), '1,0,false', 'stopped');
  await p.tap('#rain'); assert.equal(await now(p), '2,1,true'); await p.tap('#menu'); assert.equal(await now(p), '2,0,false', 'the list'); await p.tap('.close'); await p.keyboard.press('Escape'); await p.tap('#drip'); assert.equal(await now(p), '3,1,true'); await p.evaluate(() => hangTime.openBoard(1)); assert.equal(await now(p), '3,0,false', 'a board');
  // Out of sight and back: the balls go on, and it's asked again.
  await p.evaluate(() => hangTime.openFree()); await p.tap('#drip'); await p.evaluate(() => sight(false)); assert.equal(await now(p), '4,0,true'); await p.tap('#drawer button'); assert.equal(await now(p), '4,0,true', 'not while it’s out of sight'); await p.evaluate(() => sight(true)); assert.equal(await now(p), '5,1,true');
  // The phone takes it back itself (its battery is low, say): not again until the next touch.
  await p.evaluate(() => awake.last.release()); assert.equal(await now(p), '5,0,true'); await p.tap('#drawer button'); assert.equal(await now(p), '6,1,true');
  // Ten minutes after the last touch, whatever that was, and then with the next one.
  await p.clock.install(); await p.keyboard.press('m'); await p.clock.fastForward('09:50'); assert.equal(await now(p), '6,1,true'); await p.keyboard.press('m'); await p.clock.fastForward('09:50'); assert.equal(await now(p), '6,1,true', 'from the last one'); await p.clock.fastForward('00:11'); assert.equal(await now(p), '6,0,true', 'the tune goes on, and the phone may sleep');
  await p.clock.fastForward('30:00'); assert.equal(await now(p), '6,0,true'); await p.keyboard.press('m'); assert.equal(await now(p), '7,1,true'); await p.context().close();
  // It says yes late: after the balls have been stopped, it's let go. It says no: the next touch asks again, and nothing else does.
  const q = await start('later'); await q.tap('#drip'); await q.tap('#drip'); assert.equal(await now(q), '1,0,false'); await q.evaluate(() => { awake.says = 'yes'; awake.wait.pop()(); }); assert.equal(await now(q), '1,0,false');
  await q.evaluate(() => { awake.says = 'no'; }); await q.tap('#drip'); const n = +(await now(q)).split(',')[0]; assert.ok(n > 1); await q.waitForTimeout(300); assert.equal(await now(q), `${n},0,true`); await q.evaluate(() => { awake.says = 'yes'; }); await q.tap('#drop'); assert.match(await now(q), /,1,true$/); await q.context().close();
  const late = await start('later'); await late.tap('#drip'); await late.tap('#drop'); assert.equal(await now(late), '1,0,true'); await late.evaluate(() => { awake.says = 'no'; awake.wait.pop()(); }); assert.equal(await now(late), '2,0,true', 'touched again before the no came: once more'); await late.context().close();
  // A browser that has never heard of it plays on.
  const r = await visit({ at: 'free', met: { free: 1 } }, { before: `Object.defineProperty(navigator, 'wakeLock', { value: undefined });` }); await r.tap('#drip'); await r.waitForTimeout(100); assert.ok(await r.evaluate(() => hangTime.state.balls.length)); await r.tap('#drip'); await r.context().close();
}

// On a computer Share copies, and however often it's tapped it goes back to its own word.
{
  const p = await visit({ met: { free: 1 }, free: '5.5|2,16.2|||t4720|' }, { viewport: { width: 1280, height: 800 }, hasTouch: false, permissions: ['clipboard-read', 'clipboard-write'] });
  await p.evaluate(() => hangTime.openFree());
  await p.click('#share'); await p.waitForFunction(() => document.getElementById('share').textContent === 'Copied');
  await p.click('#share'); await p.waitForTimeout(2000);
  assert.equal(await p.locator('#share').innerText(), 'Share');
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /^A wall I hung in Hang Time\. Press Keep dropping and listen:\nhttps:\/\/hang-time\.junkdrawer\.works\/#w=/);
  // Where copying isn't allowed the link stands there to be copied by hand, and the game goes on around it.
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); }); await p.click('#share'); assert.match(await p.locator('.copy').inputValue(), /#w=/);
  await p.keyboard.press(']'); await p.keyboard.press('Escape'); await p.evaluate(() => hangTime.openBoard(1)); assert.deepEqual(await p.evaluate(() => [hangTime.state.id, document.getElementById('where').textContent]), ['1', 'Board 1']);
  await p.evaluate(() => hangTime.openFree()); assert.equal(await p.locator('#share').innerText(), 'Share');
  await p.click('#share'); await p.waitForSelector('.copy'); assert.equal(await p.evaluate(() => { hangTime.openBoard(1); hangTime.openFree(); return document.querySelector('#loose > :nth-child(5)').textContent; }), 'Share', 'before the page has been drawn again');
  await p.context().close();
}

// The box to copy a wall's link from by hand fits in the strip: the slider and Clear make room for it, Keep dropping stays
// where it was, and one tap on that is enough to use it.
for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1280, 800]]) {
  const p = await visit({ at: 'free', free: '5.5|2,16.2|||t4720|', met: { free: 1 } }, { viewport: { width, height }, before: () => { Object.defineProperty(navigator, 'clipboard', { value: undefined }); Object.defineProperty(navigator, 'share', { value: undefined }); } });
  const row = () => p.evaluate(() => [...document.querySelectorAll('#loose > *')].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return { is: e.id || e.className, left: Math.round(r.left), right: Math.round(r.right) }; })), names = r => r.map(e => e.is).join(), before = await row(); assert.equal(names(before), 'drip,beat,share,clear');
  await p.tap('#share'); await p.waitForSelector('.copy'); const now = await row(); assert.equal(names(now), 'drip,copy'); assert.ok(now.every(e => e.left >= 0 && e.right <= width) && now[1].right - now[1].left >= 100 && Math.abs(now[0].left - before[0].left) <= 2, `${width} by ${height}: ${JSON.stringify([before, now])}`);
  assert.equal(await p.evaluate(() => { const s = document.getElementById('strip'); const b = document.activeElement; return [s.scrollWidth <= s.clientWidth, b.className, b.scrollLeft, b.selectionStart, b.value.length - b.selectionEnd].join(); }), 'true,copy,0,0,0', 'all of it, from the start'); await redrawn(p); assert.equal(await p.evaluate(() => document.activeElement.scrollLeft), 0);
  await p.tap('#drip'); assert.deepEqual([await p.locator('#drip').getAttribute('aria-pressed'), names(await row())], ['true', 'drip,beat,share,clear']);
  await p.context().close();
}

// The list of boards: opens, closes with Back, and stays put when a drag slips off the edge of the screen.
await page.evaluate(() => hangTime.openBoard(2));
await page.tap('#menu'); assert.equal(await page.isVisible('#sheet'), true);
assert.equal(await page.evaluate(() => document.getElementById('sheet').scrollWidth <= innerWidth), true, 'the list scrolls sideways');
await page.goBack(); assert.equal(await page.isVisible('#sheet'), false, 'Back closes the list');
await page.tap('#menu'); await page.reload(); await page.waitForFunction(() => window.hangTime); assert.equal(await page.isVisible('#sheet'), false);
await page.tap('#menu'); await page.goBack(); assert.equal(await page.isVisible('#sheet'), false, 'and after a reload with it open');
// Balls falling in Free hang don't go on ringing behind it.
await page.evaluate(() => { hangTime.openFree(); hangTime.press(); hangTime.press(); }); assert.equal(await page.evaluate(() => hangTime.state.balls.length), 2);
await page.tap('#menu'); assert.equal(await page.evaluate(() => hangTime.state.balls.length), 0); await page.tap('.close'); await page.evaluate(() => hangTime.openBoard(2));
await page.tap('#menu'); await page.tap('.close'); await page.waitForTimeout(100); assert.equal(await page.isVisible('#sheet'), false);
assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorX), 'none');
assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('wall')).touchAction), 'none');
assert.ok(await page.evaluate(() => { const b = document.getElementById('wall').getBoundingClientRect(); return b.left >= 23.5 && innerWidth - b.right >= 23.5; }), 'room for a thumb at the edges');
await touch('touchStart', ...on); await touch('touchCancel'); await page.goBack().catch(() => {}); await page.waitForTimeout(150);
assert.equal(page.url(), base, 'a slip off the edge stays on the wall');

// Today's wall is the same one all day, and a link opens somebody's free hang.
await page.evaluate(() => hangTime.openDay());
s = await state(); assert.equal(s.mode, 'day'); assert.match(s.id, /^\d{4}-\d\d-\d\d$/);
await page.evaluate(() => hangTime.hang(hangTime.state.board.sol)); await page.tap('#drop'); await landed();
assert.equal((await state()).phase, 'won'); assert.match(await page.locator('#result').innerText(), /Share/);
await page.goto('about:blank'); await page.goto(base + '#w=' + encodeURIComponent('5.5|2,16.2|||t4720,m8300|')); await page.waitForFunction(() => window.hangTime);
s = await state(); assert.deepEqual([s.mode, s.up.map(t => t.k)], ['free', ['tape', 'magnet']]);

// It can be installed.
assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);
await page.goto(base); await page.evaluate(() => hangTime.openBoard(1));

// The tag, the washers and the three round buttons fit across a small phone, and across the chest beside the board.
for (const [width, height] of [[390, 844], [360, 740], [320, 700], [320, 568], [844, 390], [640, 300], [700, 600], [1280, 800]]) {
  await page.setViewportSize({ width, height });
  const m = await page.evaluate(() => { const h = document.querySelector('header'), box = e => e.getBoundingClientRect(); return { over: h.scrollWidth - h.clientWidth, room: box(document.getElementById('undo')).left - box(document.getElementById('got')).right, off: box(document.getElementById('sound')).right - box(h).right }; });
  assert.ok(m.over === 0 && m.room >= 0 && m.off <= 0, `the header at ${width} by ${height}: ${JSON.stringify(m)}`);
}
await page.setViewportSize({ width: 390, height: 844 });

// Fits a phone: nothing scrolls sideways.
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'the page scrolls sideways on a phone');

// Works offline once it has been opened. The server goes down as well as the browser: in some Chromium builds the
// browser's offline switch alone doesn't stop the service worker's own requests, and this passed with no copy at all.
await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 });
const title = await page.title();
// The page opened from a link with a query string (a shared link's ?fbclid=…) is kept in the copy under its plain
// address: see the release below.
await page.goto(base + '?x=1');
await page.goto(base);
net = 'down';
await ctx.setOffline(true);
await page.reload();
assert.equal(await page.title(), title, 'the page did not open offline');
await ctx.setOffline(false);

// On a connection that's up but not answering, it opens from the copy too, after the worker's few seconds' wait for
// the network: the page and every file it loads (were any of them left waiting on the network, it wouldn't open).
net = 'stalled';
const t0 = Date.now();
await page.reload({ timeout: 10000 }).catch(() => {});
const took = Date.now() - t0;
assert.ok(took < 8000, `the page took ${took} ms to open on a stalled connection`);
assert.equal(await page.title(), title, 'the page did not open on a stalled connection');
await unstall();

// On a connection that answers for the page but then holds on to the files it loads, it opens too: after the same
// wait, a file the copy has comes from it, and the rest of that page's files come from it straight away.
net = 'files stalled';
const t1 = Date.now();
await page.reload({ timeout: 10000 }).catch(() => {});
const took1 = Date.now() - t1;
assert.ok(took1 < 7000 && await page.evaluate(() => document.readyState) === 'complete', `the page took ${took1} ms to open when the files it loads stalled`);
await unstall();

// But never as a mix of two releases: a page the network has started sending newer files than the copy's (here the
// next release's css, the page itself unchanged), or a page newer than the copy's, waits on for the network.
const waitsForNetwork = async what => {
  await page.reload({ timeout: 5500 }).catch(() => {});
  assert.notEqual(await page.evaluate(() => document.readyState), 'complete', what);
};
release = 'files';
net = 'scripts stalled';
await waitsForNetwork("the copy's scripts opened a page beside the next release's css");
release = false;
await unstall();
await page.waitForFunction(() => document.readyState === 'complete');
release = true;
net = 'files stalled';
await waitsForNetwork("the copy's files opened the next release's page");
await unstall();
await page.waitForFunction(() => document.readyState === 'complete');

// A new release: every file in the new copy comes from the server, though the browser still has its own copies of
// the old ones for ten minutes. (The next release changes index.html, and so FILES in sw.js, as a real one does.)
release = true;
await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
await until(() => page.evaluate(async () => !!(await (await caches.match('index.html'))?.text())?.includes('<!-- the next release -->')),
  10000, "the new release's offline copy kept the old index.html");
// With the network down, the page opens from the new release's copy, not from an old page kept under ?x=1 (which
// would run the old index.html with the new release's files).
net = 'down';
await ctx.setOffline(true);
await page.reload();
assert.equal(await page.evaluate(() => [...document.childNodes].some(n => n.nodeType === Node.COMMENT_NODE && n.data.includes('the next release'))), true,
  'offline after a release, the page opened from an old copy kept under its query string');
assert.deepEqual(await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => r.url).filter(u => u.includes('?'))), [],
  'the copy kept a page under its query string');
await ctx.setOffline(false);
net = 'up';
release = false;

assert.deepEqual(problems.filter(p => !p.startsWith('failed:')), [], 'problems while using it');
await browser.close();
server.close();

// sw.js changes whenever a file it keeps does, so a release replaces the whole offline copy at once: FILES in sw.js is
// a fingerprint of every file in SHELL (sha1 of each, in the list's order, an address like './' read as its
// index.html; the first 8 hex of the sha1 of those).
const sw = await readFile(join(root, 'sw.js'), 'utf8');
const shell = [...sw.match(/SHELL = \[([^\]]*)\]/)[1].replace(/\/\/.*/g, '').matchAll(/'([^']*)'/g)].map(m => m[1]);
const all = createHash('sha1');
for (const f of shell) all.update(createHash('sha1').update(await readFile(join(root, f.endsWith('/') ? f + 'index.html' : f))).digest());
const files = all.digest('hex').slice(0, 8);
assert.equal(sw.match(/const FILES = '([0-9a-f]*)'/)?.[1], files, `a file sw.js keeps for offline has changed: set FILES in sw.js to '${files}'`);
console.log('all good');
