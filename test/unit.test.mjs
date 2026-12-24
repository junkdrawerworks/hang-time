// Every board has to have an answer, on every phone:  node --test test/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { run, misfit, RING, TOOLS, World, W, R, BENCH, COLS, ROWS } from '../js/sim.js';
import { pack, unpack, packTool, unpackTool } from '../js/code.js';
import { BOARDS, CHAPTERS } from '../js/boards.js';
import { DAILY, DAY_ONE } from '../js/daily.js';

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
test('a year of days', () => { assert.ok(DAILY.length >= 366, `${DAILY.length} days`); assert.match(DAY_ONE, /^\d{4}-\d\d-\d\d$/); });

test('boards survive being packed', () => {
  for (const [name, code] of all) assert.equal(pack(unpack(code)), code, name);
  for (const s of [0, 2, 4]) assert.equal(unpackTool(packTool({ k: 'wrench', c: 3, row: 4, r: 5, f: 0, s })).s, s);
  for (const junk of ['', '|||||', 'x|y|z', '99|1,1||||', 'zzz', '5.5|3,16.2|||q1230,w9|', '%%%']) assert.doesNotThrow(() => unpack(junk));
  assert.equal(unpackTool('wzzz0'), null);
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
test('nothing about the physics has moved since the boards were made', () => {
  // The exact resting place of every answer. If this changes, the boards need making again (tools/mine.mjs).
  const h = createHash('sha1');
  for (const [, code] of all) { const b = unpack(code), o = run(b, b.sol); h.update([o.t, o.x, o.y, o.vx, o.vy].join()); }
  const got = h.digest('hex').slice(0, 12);
  assert.equal(got, readFileSync(new URL('./physics.txt', import.meta.url), 'utf8').trim(), `now ${got}`);
});
