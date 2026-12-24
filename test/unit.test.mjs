// Every board has to have an answer, on every phone:  node --test test/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { run, misfit, RING, TOOLS, World, W, R, BENCH, CAN, COLS, ROWS } from '../js/sim.js';
import { pack, unpack, packTool, unpackTool } from '../js/code.js';
import { BOARDS, CHAPTERS, SET, REDONE } from '../js/boards.js';
import { DAILY, DAY_ONE } from '../js/daily.js';
import { read, firstWin } from '../js/save.js';

const all = [...BOARDS.map((c, i) => [`board ${i + 1}`, c]), ...DAILY.map((c, i) => [`day ${i + 1}`, c])];

test('every board can be done with its own tools, washers and all', () => {
  for (const [name, code] of all) {
    const b = unpack(code), out = run(b, b.sol);
    assert.equal(out.state, 'can', name);
    assert.equal(out.got, 7, name + ': washers');
    assert.deepEqual([...b.bag].sort(), b.sol.map(t => t.k).sort(), name + ': the drawer');
  }
});
test('no board does itself, and every tool in the answer matters', () => {
  for (const [name, code] of all) {
    const b = unpack(code);
    assert.notEqual(run(b, []).state, 'can', name);
    if (b.sol.length > 1) b.sol.forEach((_, i) => assert.notEqual(run(b, b.sol.filter((_, j) => j !== i)).state, 'can', `${name} without tool ${i + 1}`));
  }
});
test('everything in an answer fits, and so does everything already up', () => {
  for (const [name, code] of all) {
    const b = unpack(code), up = [...b.fixed, ...b.sol];
    for (const t of b.sol) assert.equal(misfit(t, up, b.can), '', name + ' ' + t.k);
    for (const t of b.fixed) if (t.k !== 'shelf') assert.equal(misfit(t, up, b.can), '', name + ' ' + t.k);
    for (const [x, y] of b.washers) assert.ok(x > 0 && x < COLS && y > 0 && y < ROWS);
  }
});
test('no two boards are the same', () => assert.equal(new Set(all.map(a => a[1])).size, all.length));
test('chapters cover every board once', () => {
  let next = 1;
  for (const c of CHAPTERS) { assert.equal(c.from, next); assert.ok(c.to >= c.from); next = c.to + 1; }
  assert.equal(next, BOARDS.length + 1);
  for (const c of CHAPTERS) for (const k of c.kinds.slice(0, 1)) assert.ok(unpack(BOARDS[c.from - 1]).bag.includes(k), `${c.name} opens with its own tool`);
});
test('a year of days, that comes round again on the same weekday', () => {
  assert.ok(DAILY.length >= 366, `${DAILY.length} days`); assert.equal(DAILY.length % 7, 0); assert.match(DAY_ONE, /^\d{4}-\d\d-\d\d$/);
});

test('boards survive being packed', () => {
  for (const [name, code] of all) assert.equal(pack(unpack(code)), code, name);
  for (const s of [0, 2, 4]) assert.equal(unpackTool(packTool({ k: 'wrench', c: 3, row: 4, r: 5, f: 0, s })).s, s);
  for (const junk of ['', '|||||', 'x|y|z', '99|1,1||||', 'zzz', '5.5|3,16.2|||q1230,w9|', '%%%']) assert.doesNotThrow(() => unpack(junk));
  assert.equal(unpackTool('wzzz0'), null);
});
test('a save from the first release keeps its washers, and every board it still has as it was', () => {
  const text = readFileSync(new URL('./save-first-release.json', import.meta.url), 'utf8'), was = JSON.parse(text), now = read(text);
  assert.deepEqual(now.got, was.got, 'every washer');
  for (const k of ['at', 'met', 'day', 'sound', 'free']) assert.deepEqual(now[k], was[k], k);
  for (const k of ['up', 'lines', 'drops']) for (const n of [...Array(80).keys()].map(i => i + 1)) assert.equal(now[k][n], REDONE[2].includes(n) ? undefined : was[k][n], `${k} ${n}`);
  assert.deepEqual([now.up[13], now.lines[13], now.drops[13]], ['s7471', 2, 1]);
  assert.deepEqual([14, 15, 20].map(n => now.up[n] ?? now.lines[n] ?? now.drops[n]), [undefined, undefined, undefined]);
  assert.equal(now.set, SET);
  // Only once: what's done on the new boards is there next time.
  now.up[14] = 'w2720'; now.lines[14] = 1; now.drops[14] = 5;
  assert.deepEqual(read(JSON.stringify(now)), now);
});
test('a save is brought up through every release it missed, and a new one starts clean', () => {
  const redone = { 2: [2], 3: [1, 3], 4: [4] }, one = { up: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' }, lines: { 1: 1, 3: 2 }, got: { 3: 7 } };
  assert.deepEqual(read(JSON.stringify(one), 4, redone).up, { 5: 'e' });
  const two = read(JSON.stringify({ ...one, set: 3 }), 4, redone);
  assert.deepEqual([two.up, two.lines, two.got, two.set], [{ 1: 'a', 2: 'b', 3: 'c', 5: 'e' }, { 1: 1, 3: 2 }, { 3: 7 }, 4]);
  assert.deepEqual(read(JSON.stringify(one), 4, redone).lines, { 1: 1 }, 'board 1 always has its outline');
  assert.equal(read(JSON.stringify({ set: 5 }), 4, redone).set, 5, 'a copy older than the save leaves it be');
  for (const none of [null, '', 'half a fi', 'null', '7', '[]']) assert.deepEqual([read(none).got, read(none).lines, read(none).set, read(none).at], [{}, { 1: 1 }, SET, 1]);
  assert.deepEqual(read('{"got":null,"up":3,"lines":[],"drops":null}').lines, { 1: 1 });
});
test('the first win keeps how many drops it took, once', () => {
  const s = read(readFileSync(new URL('./save-first-release.json', import.meta.url), 'utf8'));
  assert.deepEqual(s.won, {}, 'nothing is made up for the boards already done');
  firstWin(s, '7'); assert.equal(s.won[7], undefined, 'board 7 was done before this was kept');
  s.drops[13] = 4; firstWin(s, '13'); s.got[13] = 1; s.drops[13] = 9; firstWin(s, '13'); assert.equal(s.won[13], 4);
  // Board 15 was done, and has been remade since: the first win on the new one counts.
  s.drops[15] = 2; firstWin(s, '15'); s.drops[15] = 3; firstWin(s, '15'); assert.equal(s.won[15], 2);
  assert.deepEqual(read(JSON.stringify(s)).won, { 13: 4, 15: 2 });
  assert.deepEqual(read(JSON.stringify(s), SET + 1, { ...REDONE, [SET + 1]: [15] }).won, { 13: 4 }, 'and goes when the board is remade again');
});
test('the list of remade boards is in order, and leaves out the ones from launch night', () => {
  for (const [s, list] of Object.entries(REDONE)) { assert.ok(s >= 2 && s <= SET); assert.ok(list.length && list.every((n, i) => n >= 1 && n <= BOARDS.length && !(list[i - 1] >= n))); }
  for (const n of [...Array(13).keys()].map(i => i + 1)) assert.ok(!REDONE[2].includes(n), `board ${n} is as it was on launch night`);
});
test('the 24 angles go once round, a quarter turn every six', () => {
  assert.equal(RING.length, 24);
  RING.forEach(([x, y], i) => { const [a, b] = RING[(i + 6) % 24]; assert.deepEqual([a + 0, b + 0], [-y + 0, x + 0]); });
});
test('the physics only uses sums every browser rounds the same way', () => {
  const src = readFileSync(new URL('../js/sim.js', import.meta.url), 'utf8').replace(/\/\/.*/g, '');
  const used = new Set([...src.matchAll(/Math\.(\w+)/g)].map(m => m[1]));
  for (const f of used) assert.ok(['sqrt', 'min', 'max', 'round'].includes(f), 'Math.' + f);
  assert.ok(!/\*\*/.test(src.slice(src.indexOf('export class World'))));
});
test('the ball stays on the wall whatever it hits', () => {
  let seed = 3; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647, kinds = Object.keys(TOOLS).filter(k => k !== 'shelf');
  for (let n = 0; n < 400; n++) {
    const up = [];
    for (let i = 0; i < 6; i++) { const k = kinds[Math.floor(rnd() * kinds.length)], t = { k, c: Math.floor(rnd() * 12), row: Math.floor(rnd() * 15), r: TOOLS[k].turn ? Math.floor(rnd() * 24 / TOOLS[k].turn) * TOOLS[k].turn : 0, f: TOOLS[k].flip && rnd() < 0.5 ? 1 : 0 }; if (!misfit(t, up, null)) up.push(t); }
    const w = new World({ tools: up }), b = w.drop(0.5 + Math.floor(rnd() * 23) / 2);
    for (let s = 0; s < 240 * 21 && b.state === 'fall'; s++) { w.step(); assert.ok(b.x > 0 && b.x < W && b.y < BENCH && b.y > -30 && Number.isFinite(b.vx), `wall ${n}: ${JSON.stringify(up)}`); }
    assert.notEqual(b.state, 'fall', `wall ${n} never ends`);
  }
});
test('the ball is in sight all the way, and once it’s in the can it stays there, however near a magnet hangs', () => {
  for (const [name, code] of all) {
    const b = unpack(code), w = new World({ tools: [...b.fixed, ...b.sol], can: b.can, washers: b.washers }), k = w.drop(b.drop);
    while (k.state === 'fall') { w.step(); assert.ok(k.y > -0.59, `${name}: over the top of the frame`); }
    for (let i = 0; i < 240; i++) { w.step(); assert.ok(k.y > b.can.y - CAN.h - R && Math.abs(k.x - b.can.x) < CAN.half, `${name}: out of the can again`); }
  }
});
test('only a ball that’s getting nowhere is called stuck', () => {
  // Passing the same spot a second and a half later, at speed and over the can, isn't stuck.
  const b = unpack('6.5|10,16.2|w3a20,t8cj0|h|h8440|69aaad');
  assert.equal(run(b, [unpackTool('h6120')]).state, 'can');
  // Bouncing straight up and down on a tape measure for ever is: after twelve seconds, or longer where that's asked for.
  const over = { drop: 5.5, can: null, fixed: [], washers: [] }, tape = unpackTool('t5500');
  const forever = run(over, [tape]);
  assert.equal(forever.state, 'stuck'); assert.ok(forever.t > 11.9 && forever.t < 12.1, `${forever.t} s`);
  const w = new World({ tools: [tape], maxT: 20 }), k = w.drop(5.5);
  while (k.state === 'fall') w.step();
  assert.ok(w.t > 19.9 && w.t < 20.1, `${w.t} s`);
});
test('balls dropped close together don’t stand on each other', () => {
  // Free hang at its fastest, with nothing hung: they all leave the tin at the same place, one after another.
  for (const [beat, can] of [[0.4, null], [0.8, null], [0.4, { x: 3.5, y: BENCH }]]) {
    const w = new World({ can, maxT: 20 }); let next = 0, most = 0;
    while (w.t < 60) {
      if (w.t >= next) { w.drop(3.5); next += beat; }
      w.step();
      for (const b of w.balls) assert.notEqual(b.state, 'stuck', `one stuck after ${w.t.toFixed(1)} s`);
      w.balls = w.balls.filter(b => b.state === 'fall' || w.t - b.end < 1.1); // as js/app.js does
      most = Math.max(most, w.balls.length);
    }
    assert.ok(most <= 8, `${most} balls at once, one every ${beat} s`);
  }
});
test('nothing about the physics has moved since the boards were made', () => {
  // The exact resting place of every answer. If this changes, the boards need making again (see the README).
  const h = createHash('sha1');
  for (const [, code] of all) { const b = unpack(code), o = run(b, b.sol); h.update([o.t, o.x, o.y, o.vx, o.vy].join()); }
  const got = h.digest('hex').slice(0, 12);
  assert.equal(got, readFileSync(new URL('./physics.txt', import.meta.url), 'utf8').trim(), `now ${got}`);
});
