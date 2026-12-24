// Saving to Google Drive, through a stand-in for Google (test/fake-google.mjs, from the junkdrawer.works kit):
// node test/drive.mjs  (needs Playwright). Each browser context is a device, and contexts given the same fake share one
// Drive. The game only offers it at hang-time.junkdrawer.works, so here this server's address is added to that list, and
// what it waits for is made shorter.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { SET } from '../js/boards.js';
import { TUNES } from '../js/tunes.js';
import { unpack } from '../js/code.js';
import { fakeGoogle } from './fake-google.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const SITE = "['https://hang-time.junkdrawer.works']", quick = s => { for (const part of [SITE, 'SOON = 4000, LATER = 45000', 'wait(2000 * n)', 'PATIENCE = 30000']) assert.ok(s.includes(part), part); return s.replace(SITE, `['${origin}']`).replace('SOON = 4000, LATER = 45000', 'SOON = 250, LATER = 700').replace('wait(2000 * n)', 'wait(20 * n)').replace('PATIENCE = 30000', 'PATIENCE = 2500'); };
let patched = false; // the service worker's own requests don't go through a page's routes, so for those the server does it
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname; let body;
  try { body = await readFile(join(root, path === '/' ? 'index.html' : path)); } catch { res.writeHead(404); res.end(); return; }
  if (patched && path === '/js/sync.js') body = quick(String(body));
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' }); res.end(body);
}).listen(0);
const origin = `http://localhost:${server.address().port}`, base = origin + '/', KEY = 'hang-time.v1', GOOGLE = /^https:\/\/(accounts\.google|www\.googleapis)\.com\//;
const browser = await pw.chromium.launch(), problems = [];
const until = async (ok, what, ms = 10000) => { for (const end = Date.now() + ms; ;) { try { if (await ok()) return; } catch { /* not yet */ } assert.ok(Date.now() < end, `never happened: ${what}`); await new Promise(r => setTimeout(r, 40)); } };

const when = (p, f, arg) => p.waitForFunction(f, arg, { polling: 30, timeout: 10000 });
// The frames are run by hand, so that a ball lands at once.
const byHand = () => { let queue = [], now = 0; window.requestAnimationFrame = f => queue.push(f); window.step = (n = 1) => { while (n-- > 0) { now += 1000 / 60; for (const f of queue.splice(0)) f(now); } }; };
// A device with `save` in it, sharing the fake `g`. Without `g` the page is left as it is.
async function device(save, g, { look, ...options } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block', ...options });
  if (save) await ctx.addInitScript(([k, s]) => { if (location.protocol !== 'about:' && !localStorage.seeded) { localStorage.setItem(k, s); localStorage.seeded = 1; } }, [KEY, JSON.stringify(save)]);
  await ctx.addInitScript(byHand);
  if (g) await g.install(ctx, { rewrite: options.serviceWorkers ? {} : { '**/js/sync.js': quick } });
  return open(ctx);
}
async function open(ctx, url = base) {
  const p = await ctx.newPage(); p.asked = [];
  p.on('pageerror', e => problems.push(e.message)); p.on('request', r => { if (GOOGLE.test(r.url())) p.asked.push(r.url()); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); }); // a sign-in Google refuses is one of those, and that's being tested
  await p.goto(url); await when(p, () => window.hangTime);
  return p;
}
const kept = p => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY), mine = p => p.evaluate(() => JSON.parse(localStorage.getItem('hang-time.sync')) ?? {});
const listed = async (p, f) => { if (!await p.isVisible('#sheet')) await p.tap('#menu'); const r = await f(); await p.tap('.close'); return r; };
const how = p => p.evaluate(() => { document.getElementById('sheet').hidden && document.getElementById('menu').click(); const s = document.querySelector('.cloud').dataset.is; document.querySelector('.close').click(); return s; });
const words = p => listed(p, () => p.locator('#drive').innerText());
async function turnOn(p) { await listed(p, async () => { await p.locator('#drive').scrollIntoViewIfNeeded(); await when(p, () => !!window.google); await p.tap('#drive [data-drive="now"]'); await when(p, () => document.querySelector('.cloud').dataset.is === 'ok'); }); }
async function sync(p, ends = 'ok') { await p.waitForTimeout(5); const was = (await mine(p)).last; await listed(p, async () => { await p.evaluate(() => document.querySelector('.cloud').click()); await when(p, e => document.querySelector('.cloud').dataset.is === e, ends); }); if (ends === 'ok') assert.ok((await mine(p)).last > was); }
// Board n (or 'day') with its own answer, but for so many washers moved out of the way.
const win = (p, n, missed = 0) => p.evaluate(([n, missed]) => {
  if (n === 'day') hangTime.openDay(); else hangTime.openBoard(n); const { state } = hangTime; state.board.washers.splice(0, missed, ...Array(missed).fill([11.5, 0.5]));
  hangTime.hang(state.board.sol); hangTime.press(); for (let i = 0; i < 1200 && hangTime.state.phase !== 'won'; i++) step(); if (hangTime.state.phase !== 'won') throw new Error('not in the can');
}, [n, missed]);
const files = g => g.files().filter(f => f.appProperties?.hangtime === 'sync' && !f.trashed), inDrive = g => JSON.parse(files(g)[0].body);
const free = (p, code) => p.evaluate(code => { hangTime.openFree(); if (code) hangTime.hang(code); return document.getElementById('say').hidden ? '' : document.getElementById('say').textContent; }, code), tool = (k, c = 5, row = 7) => [{ k, c, row, r: 0, f: 0 }], up = p => p.evaluate(() => hangTime.state.up.map(t => t.k).join());
const phone = { set: SET, at: 5, last: 5, got: { 1: 7, 2: 3, 4: 1 }, won: { 2: 4 }, spare: { 2: 1, 4: 0 }, drops: { 1: 1, 2: 9, 5: 3 }, lines: { 1: 1, 5: 1 }, up: { 5: 'w46n0' }, met: { wrench: 1, saw: 1 }, day: { '2026-12-24': { done: true, drops: 3, got: 3, best: 3, lines: 0 } }, sound: false };
const laptop = { set: SET, at: 9, last: 9, got: { 2: 5, 4: 7, 9: 0 }, won: { 2: 6, 4: 2 }, spare: { 4: 1, 9: 0, '2026-12-24': 1 }, drops: { 2: 6, 9: 2 }, lines: { 1: 1 }, met: { funnel: 1 }, day: { '2026-12-24': { done: true, drops: 1, got: 1, best: 1, lines: 0 }, '2026-12-25': { done: true, drops: 2, got: 7, best: 2, lines: 1 } } };
const wide = { viewport: { width: 1280, height: 800 } };

try {
  // ---- Nowhere but hang-time.junkdrawer.works: not here, and not in the game as one file ----
  execSync(`"${process.execPath}" tools/build.mjs`, { cwd: root });
  for (const url of [base, pathToFileURL(join(root, 'dist/hang-time.html')).href]) {
    const p = await device(null); await p.goto(url); await when(p, () => window.hangTime); await win(p, 1); await p.tap('#menu'); await p.evaluate(() => { document.getElementById('sheet').scrollTop = 1e5; }); await p.waitForTimeout(150);
    assert.deepEqual([await p.locator('#drive, .cloud').count(), await p.evaluate(() => !!window.google || localStorage.getItem('hang-time.sync')), p.asked], [0, null, []].map((v, i) => (i === 1 ? false || null : v)), url); await p.context().close();
  }

  const g = fakeGoogle(), P = await device(phone, g), L = await device(laptop, g, wide);

  // ---- Turning it on ----
  // Google isn't asked for anything until the line at the foot of the list is in sight.
  await win(P, 1); await P.tap('#menu'); await P.waitForTimeout(150); assert.deepEqual([P.asked, await P.isVisible('.cloud'), await P.locator('#drive p').first().innerText()], [[], false, 'Your washers on every phone and computer you use: the game can keep them in your own Google Drive. It can’t see anything else in there.']); await P.tap('.close');
  await turnOn(P);
  assert.deepEqual(await P.evaluate(() => [window.__prompts, window.__cfg.scope]), [[{ prompt: 'select_account' }], 'https://www.googleapis.com/auth/drive.file']);
  { const t = await P.evaluate(() => JSON.parse(localStorage.getItem('junkdrawer.google'))); assert.deepEqual([t.token, t.email, t.scope.includes('drive.file'), t.exp > Date.now() + 50 * 60000], ['tok-player', 'player@gmail.com', true, true]); }
  {
    const all = g.files(), folder = all.find(f => f.mimeType.endsWith('.folder')), [file] = files(g), doc = inDrive(g), was = await kept(P);
    assert.deepEqual([all.length, folder.name, folder.appProperties, file.name, file.parents], [2, 'Hang Time', { hangtime: 'folder' }, 'Hang Time.json', [folder.id]]);
    assert.deepEqual(Object.keys(doc).filter(k => ['up', 'at', 'last', 'sound', 'guest'].includes(k)), [], 'and nothing that’s this phone’s own'); for (const k of ['got', 'won', 'spare', 'drops', 'lines', 'met', 'day']) assert.deepEqual(doc[k], was[k], k);
    assert.ok(!/gmail|tok-/.test(file.body) && g.calls.every(c => !/[?&]q=[^&]*name/.test(c)) && g.calls.some(c => /about\?fields=user\(emailAddress\)/.test(decodeURIComponent(c))), 'no account in the file, no looking by name, and only the address is asked for');
  }
  assert.match(await words(P), /player@gmail\.com.*Saved just now\.\n+Sync now\n+Stop saving here$/s);

  // ---- A second device, with washers of its own ----
  await turnOn(L); await sync(P);
  for (const p of [P, L]) { const s = await kept(p); assert.deepEqual([s.got, s.won, s.drops, s.lines, s.day], [{ 1: 7, 2: s.got[2], 4: 7, 9: 0 }, { 2: 4, 4: 2 }, { 1: 2, 2: 9, 5: 3, 9: 2 }, { 1: 1, 5: 1 }, { ...laptop.day, '2026-12-24': { done: true, drops: 1, got: 3, best: 3, lines: 0 } }]); assert.deepEqual([s.spare, inDrive(g).spare], Array(2).fill({ 1: 0, 2: 1, 4: 1, 9: 0, '2026-12-24': 1 })); assert.deepEqual(s.met, { ...s.met, wrench: 1, saw: 1, funnel: 1 }); }
  assert.deepEqual([(await kept(P)).got[2], (await kept(P)).sound, (await kept(P)).up[5], (await kept(L)).sound, (await kept(L)).up[5], await L.evaluate(() => hangTime.state.id)], [(await kept(L)).got[2], false, 'w46n0', true, undefined, '9'], 'each keeps its own sound, and what’s half hung');
  { const v = files(g)[0].version; await sync(P); await sync(L); assert.equal(files(g)[0].version, v, 'with nothing new, nothing is written'); }
  // It's in the page without a reload, in the list that's open too, and the focus stays where it was.
  assert.equal(await listed(L, () => L.locator('.tally').innerText()), '4 of 80 boards, 8 washers');

  // ---- Both playing: different boards, the same one, and the day's. It goes by itself ----
  await win(P, 6); await until(() => inDrive(g).got[6] === 7, 'a win goes to Drive by itself');
  await win(L, 7, 2); await win(P, 8, 2); await win(L, 8); await win(L, 'day', 1); await win(P, 'day'); const day = await P.evaluate(() => hangTime.state.id);
  await until(() => { const d = inDrive(g); return d.got[7] !== undefined && d.got[8] === 7 && d.day[day].got === 7; }, 'the best of both');
  await L.evaluate(() => document.getElementById('menu').click()); await L.focus('#drive [data-drive="now"]'); await L.keyboard.press('Enter'); await when(L, () => /^7 of/.test(document.querySelector('.tally').innerText) && document.querySelector('.cloud').dataset.is === 'ok'); assert.equal(await L.evaluate(() => document.activeElement.dataset.drive), 'now'); await L.tap('.close');
  await sync(P); for (const p of [P, L]) { const s = await kept(p); assert.deepEqual([s.got[6], s.got[7] !== undefined, s.got[8], s.day[day].got, s.day[day].done], [7, true, 7, 7, true]); }
  // A miss is only a count. That goes as well, in its own time.
  await P.evaluate(() => { hangTime.openBoard(10); hangTime.hang([]); for (let n = 0; n < 2; n++) { hangTime.press(); for (let i = 0; i < 1200 && hangTime.state.phase === 'run'; i++) step(); } }); assert.equal(inDrive(g).drops[10], undefined); await until(() => inDrive(g).drops[10] === 2, 'the drops');
  // Somebody who's on a board that the other device has done is told so.
  await L.evaluate(() => hangTime.openBoard(11)); await win(P, 11); await until(() => inDrive(g).got[11] === 7, 'board 11'); await sync(L); assert.equal(await L.locator('#say').innerText(), 'You’ve done this one, washers and all.');

  // ---- The wall in Free hang ----
  assert.equal(await free(P, tool('tape')), ''); await until(() => /t57/.test(inDrive(g).free), 'the wall'); await sync(L); assert.equal(await free(L), ''); assert.equal(await up(L), 'tape');
  // Changed on both: the later one stays, and the other is one Undo away on the device it was on, even after a reload.
  await L.evaluate(() => { window.held = localStorage.getItem('junkdrawer.google'); localStorage.removeItem('junkdrawer.google'); }); await L.reload(); await free(L, tool('magnet')); await free(P, tool('gun')); await until(() => /g57/.test(inDrive(g).free), 'the later one');
  await L.evaluate(() => hangTime.openBoard(1)); await when(L, () => !!window.google); await L.evaluate(() => document.getElementById('menu').click()); assert.equal(await L.locator('#drive [data-drive="now"]').innerText(), 'Sign in'); await L.evaluate(() => document.querySelector('.cloud').click()); await when(L, () => document.querySelector('.cloud').dataset.is === 'ok'); await L.tap('.close');
  await L.reload(); await when(L, () => window.hangTime); assert.equal(await free(L), 'This wall is from another device. Undo brings back the one that was here.'); assert.equal(await up(L), 'gun'); assert.equal(await L.isDisabled('#undo'), false);
  await L.reload(); await when(L, () => window.hangTime); assert.equal(await free(L), '', 'told once'); await L.tap('#undo'); assert.equal(await up(L), 'magnet'); await until(() => /m57/.test(inDrive(g).free), 'brought back, it’s the latest');
  await L.evaluate(() => { hangTime.openBoard(1); hangTime.openFree(); }); assert.equal(await L.isDisabled('#undo'), false, 'and the one it took the place of can be'); await free(L, tool('hammer', 3)); await L.evaluate(() => { hangTime.openBoard(1); hangTime.openFree(); }); assert.equal(await L.isDisabled('#undo'), true, 'until something else is done');
  // It arrives while Free hang is open, and not while there's something in the hand.
  await until(() => /h37/.test(inDrive(g).free), 'the hammer'); await free(P); assert.equal(await up(P), 'gun'); { const b = await P.locator('#wall').boundingBox(), k = b.width / 12.84, at = (x, y) => [b.x + (x + 0.42) * k, b.y + (y + 1.3) * k]; await P.mouse.move(...at(5.5, 7.5)); await P.mouse.down(); await P.mouse.move(...at(5.5, 9.5), { steps: 3 }); await P.evaluate(() => dispatchEvent(new Event('online'))); await P.waitForTimeout(400); assert.deepEqual([await P.evaluate(() => hangTime.state.held), await up(P)], [true, 'gun']); await P.keyboard.press('Escape'); await P.mouse.up(); }
  await until(async () => await up(P) === 'hammer', 'the wall from the laptop'); await P.tap('#undo'); assert.equal(await up(P), 'gun'); await until(() => /g57/.test(inDrive(g).free), 'the gun');

  // One that was only ever on the phone isn't lost because the laptop's is still waiting to be offered there: that one is on the laptop.
  { const off = r => r.abort(), cut = () => P.context().route('https://www.googleapis.com/**', off), join = async () => { await P.context().unroute('https://www.googleapis.com/**', off); await P.evaluate(() => dispatchEvent(new Event('online'))); }, hang = list => P.evaluate(list => hangTime.hang(list), list);
    await sync(L); await cut(); await free(L, tool('funnel')); await until(() => /f57/.test(inDrive(g).free), 'the funnel'); await free(P); await hang(tool('tape')); await until(async () => await P.evaluate(() => document.querySelector('.cloud').dataset.is) === 'wait', 'no connection'); await join(); await until(() => /t57/.test(inDrive(g).free), 'the tape, which is later'); await until(async () => /f57.*there/.test(await P.evaluate(() => localStorage.getItem('hang-time.v1.aside'))), 'the funnel is put aside');
    await cut(); await hang(tool('gun', 4)); await sync(L); await free(L, tool('hammer', 3)); await until(() => /h37/.test(inDrive(g).free), 'the hammer'); await P.evaluate(() => hangTime.openBoard(1)); await join(); await until(async () => /h37/.test((await kept(P)).free), 'the hammer on the phone'); assert.equal(await free(P), 'This wall is from another device. Undo brings back the one that was here.'); await P.tap('#undo'); assert.equal(await up(P), 'gun'); await until(() => /g47/.test(inDrive(g).free), 'the gun, back again'); }

  // Somebody who wants to hear the built-in tunes clears their wall first. It stays where it is in Drive and on the laptop, however
  // many tunes they go through, and it doesn't come back to the phone by itself. Going through them asks Drive for nothing.
  await sync(L); await free(L); assert.equal(await up(L), 'gun'); { const was = (await kept(L)).free, { version } = files(g)[0], tune = async () => (await kept(P)).tune, there = async () => { await sync(L); assert.deepEqual([files(g)[0].version, inDrive(g).free, (await kept(L)).free, await up(L), await L.isVisible('#tune')], [version, was, was, 'gun', false]); };
    await free(P); await P.tap('#clear'); await sync(P); assert.deepEqual([await up(P), await P.isVisible('#tune')], ['', true]); await there(); const n = g.calls.length;
    for (const [name, code] of [...TUNES, TUNES[0]]) { await P.tap('#tune'); assert.equal(await tune(), code, name); } await P.waitForTimeout(500); assert.equal(g.calls.length, n); await sync(P); await there(); await P.reload(); await when(P, () => window.hangTime); await sync(P); assert.equal(await tune(), TUNES[0][1]); assert.equal(await up(P), unpack(TUNES[0][1]).sol.map(t => t.k).join()); await there();
    // One that's hung on the laptop now does come, even with a tune up. And the first thing that's done to a tune makes it theirs, on both, with the other one Undo away.
    await free(L, tool('magnet')); await until(() => /m57/.test(inDrive(g).free), 'the magnet'); await sync(P); assert.deepEqual([await up(P), await tune(), await P.isVisible('#tune')], ['magnet', '', false]);
    await P.tap('#clear'); await P.tap('#tune'); await P.locator('#beat').fill('1.1'); await until(() => inDrive(g).free.endsWith('|1.1'), 'a tune that’s theirs'); await sync(L); assert.equal((await kept(L)).free, (await kept(P)).free); assert.equal(await L.locator('#say').innerText(), 'This wall is from another device. Undo brings back the one that was here.'); await L.tap('#undo'); assert.equal(await up(L), 'magnet'); await until(() => /m57/.test(inDrive(g).free), 'the magnet again'); await sync(P); assert.equal(await up(P), 'magnet'); await free(P, tool('gun')); await until(() => /g57/.test(inDrive(g).free), 'the gun again'); await sync(L); }

  // The connection goes just after a wall has got to Drive, and then it's cleared here. It's known for the one that was there, and stays away.
  { let wrote = false; const cut = r => { const m = r.request().method(); if (m === 'PATCH') wrote = true; return wrote && m === 'GET' ? r.abort() : r.fallback(); }; await P.context().route('https://www.googleapis.com/**', cut); await free(P, tool('funnel', 4)); await until(async () => await how(P) === 'wait', 'cut off'); assert.match(inDrive(g).free, /f47/); assert.equal(await up(P), 'funnel'); await P.tap('#clear'); await P.context().unroute('https://www.googleapis.com/**', cut); await sync(P); assert.equal(await up(P), ''); assert.match(inDrive(g).free, /f47/);
    await free(P, tool('gun')); await until(() => /g57/.test(inDrive(g).free), 'the gun once more'); await sync(L); }

  // ---- The hour is up ----
  // It says so in the list, and nowhere else. The game goes on, nothing is sent, and one tap signs in again with no choosing.
  await sync(L); await L.evaluate(() => { const t = JSON.parse(localStorage.getItem('junkdrawer.google')); t.exp = Date.now() + 1000; localStorage.setItem('junkdrawer.google', JSON.stringify(t)); }); await L.reload(); await when(L, () => window.hangTime && window.google); const calls = g.calls.length;
  await win(L, 12); await L.waitForTimeout(600); assert.deepEqual([g.calls.length, await how(L), await L.evaluate(() => window.__prompts)], [calls, 'tap', undefined]); assert.match(await words(L), /Google’s sign-in lasts an hour\. Tap Sign in to go on saving\. Everything’s still here meanwhile\.\n+Sign in\n/);
  await sync(L); assert.deepEqual([await L.evaluate(() => window.__prompts), inDrive(g).got[12]], [[{ prompt: '', login_hint: 'player@gmail.com' }], 7]);
  // Google turns one down that should have been good: the same, and it's forgotten.
  await L.evaluate(() => { const t = JSON.parse(localStorage.getItem('junkdrawer.google')); localStorage.setItem('junkdrawer.google', JSON.stringify({ ...t, token: 'tok-expired' })); }); await L.reload(); await until(async () => await how(L) === 'tap', '401'); assert.equal(await L.evaluate(() => localStorage.getItem('junkdrawer.google')), null); await when(L, () => window.google);
  // Somebody else's account: nothing goes there.
  await L.evaluate(() => { localStorage.__who = 'other'; }); await sync(L, 'error'); assert.match(await words(L), /That was other@gmail\.com, and this device saves to player@gmail\.com, so nothing went there\./); assert.ok(g.files().every(f => f.owner === 'player')); await L.evaluate(() => { localStorage.__who = 'player'; }); await sync(L);

  // ---- The connection goes halfway through ----
  { const cut = r => (r.request().method() === 'PATCH' ? r.abort() : r.fallback()), was = files(g)[0].body; await P.context().route('https://www.googleapis.com/**', cut); await win(P, 13); await until(async () => await how(P) === 'wait', 'no connection'); assert.match(await words(P), /No connection\. It goes to Drive when there is one\./);
    assert.deepEqual([files(g)[0].body, (await kept(P)).got[13]], [was, 7]); await win(P, 14); await P.context().unroute('https://www.googleapis.com/**', cut); await P.evaluate(() => dispatchEvent(new Event('online'))); await until(() => inDrive(g).got[13] === 7 && inDrive(g).got[14] === 7, 'both, when it’s back'); }
  // Drive is busy, and then it isn't.
  { let no = 2; const slow = r => (no-- > 0 ? r.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }) : r.fallback()); await P.context().route('https://www.googleapis.com/drive/v3/files?**', slow); await sync(P); assert.ok(no < 0); await P.context().unroute('https://www.googleapis.com/drive/v3/files?**', slow); }
  // Drive takes the request and never answers: it's given up on, and goes again.
  { let deaf = true; const mute = r => (deaf ? undefined : r.fallback()); await P.context().route('https://www.googleapis.com/**', mute); await win(P, 14); await P.evaluate(() => { dispatchEvent(new Event('online')); }); await until(async () => await how(P) === 'wait', 'no answer'); deaf = false; await P.context().unroute('https://www.googleapis.com/**', mute); await sync(P); }
  // Something is won while a sync is under way, and the other device writes at the same moment. (On a slow machine the phone may have given up on the
  // answer that's held back by then. It goes again when it's told there's a connection.)
  { await sync(L); let held = null; const hold = async r => { if (!held && r.request().url().includes('alt=media')) await new Promise(done => { held = done; }); return r.fallback(); }; await P.context().route('https://www.googleapis.com/**', hold); await P.evaluate(() => dispatchEvent(new Event('online'))); await until(() => held, 'a sync'); await win(P, 15); await win(L, 16); await until(() => inDrive(g).got[16] === 7, 'the laptop’s'); held(); await until(async () => { await P.evaluate(() => dispatchEvent(new Event('online'))); return inDrive(g).got[15] === 7; }, 'the phone’s'); assert.equal(inDrive(g).got[16], 7); await sync(P); assert.equal((await kept(P)).got[16], 7); await P.context().unroute('https://www.googleapis.com/**', hold); }

  // ---- The file ----
  // Two devices made one each at the same moment: the first is kept, with what was in both. One that can't be read is left.
  { const [first] = files(g), add = body => { const id = 'f' + g.drive.next++; const { id: _, ...f } = first; g.drive.files[id] = { ...f, version: 1, body }; return id; }, second = add(JSON.stringify({ app: 'hang-time', version: 1, set: SET, got: { 20: 7 }, day: {}, later: 'x' })); await sync(P); assert.deepEqual([files(g).map(f => f.id), inDrive(g).got[20], inDrive(g).got[13], inDrive(g).later], [[first.id], 7, 7, 'x']);
    const half = add('{"app":"hang-time","got":{"21":7'); await sync(P); assert.deepEqual([files(g).map(f => f.id), g.drive.files[half].body], [[first.id, half], '{"app":"hang-time","got":{"21":7']); delete g.drive.files[half]; delete g.drive.files[second]; }
  // Damaged, or from a newer game than this one: it's left as it is, and the line says what to do.
  for (const [body, says] of [['{"app":"hang-time","got":{"1":7,', /can’t be read, so it was left alone\. Delete it/], ['', /can’t be read/], [JSON.stringify({ ...inDrive(g), version: 2 }), /A newer Hang Time made the file/]]) { const [f] = files(g), was = f.body; g.drive.files[f.id].body = body; await win(P, 17); await sync(P, 'error'); assert.match(await words(P), says); assert.equal(files(g)[0].body, body); g.drive.files[f.id].body = was; await sync(P); }
  // Somebody deleted it, or the whole folder: a new one gets everything there is on both.
  for (const all of [false, true]) { const old = files(g)[0].id, got = (await kept(P)).got; if (all) for (const f of g.files()) g.drive.files[f.id].trashed = true; else delete g.drive.files[old]; await sync(L); await sync(P); assert.notEqual(files(g)[0].id, old); assert.deepEqual([files(g).length, inDrive(g).got, inDrive(g).free], [1, got, (await kept(P)).free]); }
  // A newer release's boards and whatever else it keeps are still there after this one has written.
  { const [f] = files(g); g.drive.files[f.id].body = JSON.stringify({ ...inDrive(g), set: SET + 1, won: { 3: 2 }, drops: { 3: 2 }, medals: { 3: 1 } }); const was = await kept(P); await win(P, 18); await until(() => inDrive(g).got[18] === 7, 'the win'); assert.deepEqual([inDrive(g).set, inDrive(g).won, inDrive(g).drops, inDrive(g).medals], [SET + 1, { 3: 2 }, { 3: 2 }, { 3: 1 }]); const now = await kept(P); assert.deepEqual([now.set, now.won[2], now.drops[2]], [SET, was.won[2], was.drops[2]]); g.drive.files[f.id].body = JSON.stringify({ ...JSON.parse(g.drive.files[f.id].body), set: SET, won: now.won, drops: now.drops }); await sync(P); }

  // ---- A tab of the first release, still open ----
  // It writes everything back as it first read it. Nothing goes, here or in Drive, and its old wall isn't taken for a new one,
  // whether the game is open beside it or is opened after.
  for (const open of [true, false]) {
    const was = await kept(P), there = files(g)[0].body, old = JSON.stringify({ at: 2, got: { 1: 7 }, up: {}, lines: { 1: 1 }, drops: { 1: 1 }, met: { wrench: 1 }, day: {}, sound: true, free: '5.5|2,16.2|||f5700|' }), other = await P.context().newPage(); if (!open) await P.goto('about:blank');
    await other.goto(base + 'icon.svg'); await other.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, old]); await other.close(); if (!open) { await P.goto(base); await when(P, () => window.hangTime); }
    await sync(P); const now = await kept(P); for (const k of ['got', 'won', 'spare', 'day', 'free', 'drops', 'lines']) assert.deepEqual([k, now[k]], [k, was[k]], `open: ${open}`); assert.deepEqual(JSON.parse(files(g)[0].body), JSON.parse(there));
  }

  // ---- Stopping, on this device and no other ----
  await listed(L, async () => { await L.click('#drive [data-drive="stop"]'); assert.equal(await L.locator('#drive [data-drive="stop"]').innerText(), 'Tap again to stop'); await L.click('#drive [data-drive="stop"]'); assert.deepEqual([await L.isVisible('.cloud'), await L.isVisible('#drive [data-drive="stop"]')], [false, false]); });
  { const n = g.calls.length, was = (await kept(L)).got; await win(L, 19); await L.waitForTimeout(500); assert.deepEqual([g.calls.length, await L.evaluate(() => window.__revoked), !!await L.evaluate(() => localStorage.getItem('junkdrawer.google')), (await kept(L)).got], [n, undefined, true, { ...was, 19: 7 }]); await win(P, 21); await until(() => inDrive(g).got[21] === 7, 'the phone goes on'); assert.equal(inDrive(g).got[19], undefined); }
  // On again, with another account and back: Google asks which, though the last sign-in is still good. Each has a file of its own.
  const off = () => listed(L, async () => { for (let i = 0; i < 2; i++) await L.click('#drive [data-drive="stop"]'); }), pick = async who => { await L.evaluate(who => { window.__prompts = undefined; localStorage.__who = who; }, who); await turnOn(L); assert.deepEqual([await L.evaluate(() => window.__prompts), (await mine(L)).email], [[{ prompt: 'select_account' }], who + '@gmail.com']); };
  { const there = files(g)[0].body; await pick('other'); const [a, b] = files(g); assert.deepEqual([a.owner, a.body, b.owner, JSON.parse(b.body).got], ['player', there, 'other', (await kept(L)).got]); await off(); }
  await L.reload(); await when(L, () => window.hangTime); await pick('player'); assert.deepEqual([inDrive(g).got[19], (await kept(L)).got[21]], [7, 7]); await L.evaluate(() => { window.__prompts = undefined; }); await sync(L); assert.equal(await L.evaluate(() => window.__prompts), undefined, 'and then no more');
  // A new phone, with nothing done on it, goes on from where the others have got to.
  { const p = await device(null, g); assert.equal(await p.evaluate(() => hangTime.state.id), '1'); await turnOn(p); const { got } = inDrive(g); assert.deepEqual([await p.evaluate(() => hangTime.state.id), (await kept(p)).got], [String(Math.max(...Object.keys(got)) + 1), got]); assert.doesNotMatch(await p.locator('#say').innerText(), /Drag the wrench/); await p.context().close(); }
  // One that joins with Free hang open is told about its wall when the list that was over it has gone.
  { const p = await device({ set: SET, at: 'free', got: { 1: 7 }, free: '5.5|2,16.2|||f5700|', met: { free: 1 } }, g); await turnOn(p); const say = () => p.evaluate(() => (document.getElementById('say').hidden ? '' : document.getElementById('say').textContent)); assert.match(await say(), /^This wall is from another device\. Undo/); assert.equal(await up(p), 'gun'); await p.tap('#undo'); assert.equal(await up(p), 'funnel'); await p.context().close(); }
  // At 320 px the title, the cloud and the way out are on one line, and the list doesn't scroll sideways.
  for (const width of [320, 360, 375, 390, 412, 430, 768]) { await P.setViewportSize({ width, height: 700 }); await P.tap('#menu'); for (const y of [0, 900]) { await P.evaluate(async y => { const s = document.getElementById('sheet'); s.scrollTop = y; await new Promise(done => setTimeout(done, 60)); }, y); const m = await P.evaluate(() => { const top = document.querySelector('.top'), r = [...top.children].filter(e => e.offsetWidth > 1).map(e => e.getBoundingClientRect()); return { tall: top.querySelector('h1').offsetHeight, over: document.getElementById('sheet').scrollWidth - innerWidth, clash: r.some((b, i) => i && b.left < r[i - 1].right + 4), right: innerWidth - r.at(-1).right }; }); assert.ok(m.tall < 50 && m.over <= 0 && !m.clash && m.right >= 0, `${width}, ${y}: ${JSON.stringify(m)}`); } await P.tap('.close'); }
  await P.context().close(); await L.context().close();

  // ---- With no connection at all, and Drive on ----
  // The game opens from its copy, plays, and keeps what's won. Nothing of Google's is ever in that copy.
  {
    patched = true; const h = fakeGoogle(), p = await device(phone, h, { serviceWorkers: 'allow' }); await when(p, () => navigator.serviceWorker.controller); await p.reload(); await when(p, () => window.hangTime); await turnOn(p);
    assert.deepEqual(await p.evaluate(async o => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => r.url)))).flat().filter(u => !u.startsWith(o)), origin), []);
    await p.context().unrouteAll(); await p.context().setOffline(true); await p.reload(); await when(p, () => window.hangTime); await win(p, 3); assert.equal((await kept(p)).got[3], 7); await p.reload(); await when(p, () => window.hangTime); assert.equal((await kept(p)).got[3], 7); assert.equal(await how(p), 'wait'); await p.context().close();
  }
  assert.deepEqual(problems, []);
  console.log('Drive: all good');
} finally { await browser.close(); server.close(); }
