// Every board has to have an answer, on every phone:  node --test test/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { run, misfit, RING, TOOLS, World, W, R, TOP, BENCH, CAN, COLS, ROWS } from '../js/sim.js';
import { pack, unpack, packTool, unpackTool } from '../js/code.js';
import { BOARDS, CHAPTERS, SET, REDONE } from '../js/boards.js';
import { DAILY, DAY_ONE } from '../js/daily.js';
import { read, fold, damaged, wins, firstWin, bits, together, takeIn, sharedText, asText, isFile, hangOwn, upIn } from '../js/save.js';
import { TUNES, tuneOf } from '../js/tunes.js';
import { inOrder, partWins, proper } from '../tools/answer.mjs';
import { listen, offBeat, pattern } from '../tools/tune.mjs';

const all = [...BOARDS.map((c, i) => [`board ${i + 1}`, c]), ...DAILY.map((c, i) => [`day ${i + 1}`, c])];

test('every board can be done with its own tools, washers and all', () => {
  for (const [name, code] of all) {
    const b = unpack(code), out = run(b, b.sol);
    assert.equal(out.state, 'can', name);
    assert.equal(out.got, 7, name + ': washers');
    assert.ok(out.t < 7.9, `${name} takes ${out.t.toFixed(1)} s: after 8 the game calls a run hopeless`);
    assert.deepEqual([...b.bag].sort(), b.sol.map(t => t.k).sort(), name + ': the drawer');
  }
});
test('no board does itself, and no part of an answer does without the rest', () => {
  for (const [name, code] of all) {
    const b = unpack(code);
    assert.notEqual(run(b, []).state, 'can', name); assert.ok(!partWins(b), name);
    b.sol.forEach((_, i) => assert.notEqual(run(b, b.sol.filter((_, j) => j !== i)).state, 'can', `${name} without tool ${i + 1}`));
  }
  assert.ok(partWins(unpack('1.5|11,16.2|f2100|hhs|h4220,h2521,s1910|23497b')), 'two hammers that only undo each other');
});
test('the board that introduces a tool uses it for what it does', () => {
  for (const c of CHAPTERS.filter(c => c.kinds.length)) assert.ok(proper(unpack(BOARDS[c.from - 1])), `board ${c.from}, ${c.name}`);
  for (const [code, why] of [['4.5|1.5,16.2||e|e54i0|411319', 'off the outside of the pipe'], ['1.5|2.5,14.36|b2e003|m|m2500|14192b', 'onto the magnet']]) assert.ok(!proper(unpack(code)), why);
});
test('the outlines are painted in the order the ball meets the tools', () => {
  for (const [name, code] of all) { const b = unpack(code); assert.deepEqual(inOrder(b).sol, b.sol, name); }
  // A hammer that has swung away by the time the ball gets there, and a heat gun that's never touched, count from when they
  // do something.
  for (const [code, order] of [['8.5|3,16.2|w94e0|hw|wacb0,h75e0|a97b3d', 'h75e0,wacb0'], ['3.5|5.5,11.36|w16n0,e24i0,b5b003|gwe|e4760,w97a0,g18j0|336477', 'g18j0,w97a0,e4760']]) assert.equal(inOrder(unpack(code)).sol.map(packTool).join(), order);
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
test('a wall is packed with the time it keeps, when that isn’t the usual one', () => {
  const plain = '3.5|9,16.2|||w35d00,w65404|';
  assert.equal(unpack(plain).beat, 1.6); assert.equal(pack({ ...unpack(plain), beat: 1.6 }), plain, 'the usual time leaves the string as it always was');
  assert.equal(pack({ ...unpack(plain), beat: 0.9 }), plain + '|0.9'); assert.equal(unpack(plain + '|0.9').beat, 0.9); assert.equal(pack(unpack(plain + '|0.9')), plain + '|0.9');
  for (let i = 4; i <= 24; i++) assert.equal(unpack(pack({ ...unpack(plain), beat: +(i / 10).toFixed(1) })).beat, +(i / 10).toFixed(1));
  for (const [bad, beat] of [['', 1.6], ['x', 1.6], ['0', 1.6], ['NaN', 1.6], ['9', 2.4], ['-1', 0.4], ['0.01', 0.4], ['1e99', 2.4], ['1.44', 1.4], ['1.', 1]]) assert.equal(unpack(plain + '|' + bad).beat, beat, bad);
});
test('a save from the first release keeps its washers, and every board it still has as it was', () => {
  const text = readFileSync(new URL('./save-first-release.json', import.meta.url), 'utf8'), was = JSON.parse(text), now = read(text);
  assert.deepEqual(now.got, was.got, 'every washer');
  for (const k of ['at', 'met', 'day', 'sound', 'free']) assert.deepEqual(now[k], was[k], k);
  for (const k of ['up', 'lines', 'drops']) for (const n of [...Array(80).keys()].map(i => i + 1)) assert.equal(now[k][n], REDONE[2].includes(n) ? undefined : was[k][n], `${k} ${n}`);
  assert.deepEqual([now.up[13], now.lines[13], now.drops[13]], ['s7471', 2, 1]);
  assert.deepEqual([14, 15, 20].map(n => now.up[n] ?? now.lines[n] ?? now.drops[n]), [undefined, undefined, undefined]);
  assert.equal(now.set, SET); assert.deepEqual(now.spare, {}, 'no record to beat yet');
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
test('the most tools left over on a board stays with it, in both copies, until the board is remade', () => {
  const page = (spare, set = SET) => read(JSON.stringify({ set, got: { 13: 7, 15: 7 }, spare })), into = (a, b) => { fold(a, b); return a.spare; };
  assert.deepEqual(into(page({ 13: 1, 15: 0, 20: 2 }), JSON.stringify({ set: SET, spare: { 13: 2, 15: 0, 20: 1, '2026-12-25': 1 } })), { 13: 2, 15: 0, 20: 2, '2026-12-25': 1 }, 'the larger');
  assert.deepEqual(into(page({}), wins(page({ 13: 1, 15: 0 }))), { 13: 1, 15: 0 }, 'back from the second copy'); assert.deepEqual(into(page({ 13: 1 }), JSON.stringify({ got: { 13: 7 } })), { 13: 1 }, 'written over by the first release');
  assert.deepEqual(read(JSON.stringify({ set: 1, spare: { 13: 1, 15: 2 } })).spare, { 13: 1 }, 'board 15 has been remade'); assert.deepEqual(into(page({ 13: 0 }), '{"set":1,"spare":{"13":1,"15":2}}'), { 13: 1 });
  assert.deepEqual(into(page({ 13: 2, 15: 2 }), JSON.stringify({ set: SET + 1, spare: { 15: 1 } })), { 15: 1 }, 'the save is from a newer release');
  assert.deepEqual(read(JSON.stringify({ spare: { 1: -1, 2: 0.5, 3: '2', 4: null, 5: 2, 6: 0 } })).spare, { 5: 2, 6: 0 }, 'nothing the card can’t say');
});
test('two copies open at once: nothing that was won goes, and what’s hanging is as it was last left', () => {
  const page = x => read(JSON.stringify({ set: SET, at: 3, ...x })), into = (a, b, mine) => { fold(a, JSON.stringify({ set: SET, ...b }), mine); return a; };
  // The one that did it: a page open since board 2, and a save that has got to board 5.
  const s = into(page({ at: 3, last: 3, sound: false, got: { 1: 7, 2: 3 }, drops: { 1: 1, 2: 9 }, won: { 2: 4 }, lines: { 1: 1, 2: 1 }, met: { wrench: 1 } }),
    { at: 6, last: 6, sound: true, got: { 1: 1, 2: 5, 3: 7, 4: 0, 5: 7 }, drops: { 2: 2, 5: 3 }, won: { 2: 6, 5: 3 }, lines: { 1: 1, 2: 2 }, met: { saw: 1 } });
  assert.deepEqual(s.got, { 1: 7, 2: 3, 3: 7, 4: 0, 5: 7 }, 'the run with more washers');
  assert.deepEqual([s.drops, s.won, s.lines, s.met], [{ 1: 1, 2: 9, 5: 3 }, { 2: 4, 5: 3 }, { 1: 1, 2: 2 }, { wrench: 1, saw: 1 }]);
  assert.deepEqual([s.at, s.last, s.sound], [3, 3, false], 'where this page is, and its sound, are its own');
  assert.equal(into(page({ at: 'day' }), { at: 6, last: 6 }).last, 6);
  // Walls: the stored one, unless this page has changed that one since it last wrote.
  const walls = { up: { 5: 'theirs', 6: 'theirs' }, free: 'theirs', guest: 'theirs' }, own = { up: { 5: 'ours', 6: 'ours', 7: 'ours' }, free: 'ours', guest: 'ours' };
  let w = into(page(own), walls, new Map([['5', true], ['6', false]]));
  assert.deepEqual([w.up, w.free, w.guest], [{ 5: 'ours', 6: 'theirs', 7: 'ours' }, 'theirs', 'theirs']);
  w = into(page(own), walls, new Map([['free', true]]));
  assert.deepEqual([w.up, w.free, w.guest], [{ 5: 'theirs', 6: 'theirs', 7: 'ours' }, 'ours', 'theirs']);
  w = into(page(own), { free: '', guest: '' }); assert.deepEqual([w.free, w.guest], ['ours', 'ours']);
  // Days: done in either, in the fewest drops.
  const day = (a, b) => into(page({ day: { x: a } }), { day: { x: b } }).day.x;
  assert.deepEqual(day({ done: true, drops: 4, got: 7 }, { done: true, drops: 2, got: 1 }), { done: true, drops: 2, got: 7 });
  assert.deepEqual(day({ done: true, drops: 2, got: 1 }, { done: true, drops: 4, got: 7 }), { done: true, drops: 2, got: 7 });
  assert.deepEqual([day({}, { done: true, drops: 4, got: 0 }), day({ done: true, drops: 4, got: 0 }, {})], Array(2).fill({ done: true, drops: 4, got: 0 }));
  // The best run's drop and outlines go with its washers, and aren't made up for a day done before they were kept.
  const one = { done: true, drops: 1, got: 1, best: 1, lines: 0 }, seven = { done: true, drops: 5, got: 7, best: 7, lines: 1 }, old = { done: true, drops: 4, got: 7 };
  for (const [a, b, now] of [[one, seven, { ...seven, drops: 1 }], [one, old, { ...old, drops: 1 }], [seven, old, { ...seven, drops: 4 }], [{ ...seven, best: 3 }, seven, { ...seven, best: 3 }]]) assert.deepEqual([day(a, b), day(b, a)], [now, now]);
  // One that was done late stays late, unless either did it on its day, whichever has the better run. Opened isn't done.
  const late = { done: true, drops: 2, got: 7, best: 2, lines: 0, late: true }, onDay = { done: true, drops: 4, got: 1, best: 4, lines: 0 };
  for (const [a, b, now] of [[late, {}, true], [late, late, true], [late, { ...late, got: 1 }, true], [late, onDay, undefined], [{ ...late, got: 0 }, onDay, undefined], [{ late: true }, {}, undefined], [{}, onDay, undefined]]) assert.deepEqual([day(a, b).late, day(b, a).late], [now, now], JSON.stringify([a, b]));
  // Doing it twice changes nothing, and text that isn't a save is left alone.
  for (const x of [s, w]) { const once = structuredClone(x); fold(x, JSON.stringify(x)); assert.deepEqual(x, once); for (const no of [null, '', '{"got":{"9":7}', '7']) fold(x, no); assert.deepEqual(x, once); }
  // Something a newer release keeps, that this one has never heard of, comes along.
  assert.equal(into(page({}), { later: 'x' }).later, 'x');
});
test('an old copy left open can’t bring a remade board’s tools and outlines back', () => {
  const redone = { 2: [2], 3: [3] }, old = { up: { 1: 'old', 2: 'old', 3: 'old' }, lines: { 1: 1, 2: 1, 3: 2 }, drops: { 1: 5, 2: 40, 3: 40 }, got: { 1: 7, 2: 7, 3: 7, 4: 7 }, free: 'old' };
  // The first release writes back all it had, with no set. Its washers count, and so do its walls where this page has none.
  const now = read(JSON.stringify({ set: 3, up: { 1: 'new', 2: 'new' }, drops: { 1: 2, 2: 3 }, won: { 2: 3 }, free: 'new' }), 3, redone);
  fold(now, JSON.stringify(old), new Map([['1', false], ['free', false]]), 3, redone);
  assert.deepEqual([now.up, now.lines, now.drops, now.won, now.free, now.set], [{ 1: 'new', 2: 'new' }, { 1: 1 }, { 1: 5, 2: 3 }, { 2: 3 }, 'new', 3]);
  assert.deepEqual(now.got, old.got);
  // And the other way round: this page is the old copy, and the save has moved on to boards it doesn't know.
  const behind = read(JSON.stringify({ ...old, set: 2, won: { 3: 2 } }), 2, { 2: [2] });
  fold(behind, JSON.stringify(now), new Map([['3', true]]), 2, { 2: [2] });
  assert.deepEqual([behind.up, behind.lines, behind.drops, behind.won, behind.got, behind.set], [now.up, now.lines, now.drops, now.won, now.got, 3]);
});
test('the second copy of what was won gives it all back, and can only add', () => {
  const day = { '2026-12-24': { done: true, drops: 3, got: 3, best: 3, lines: 0 }, '2026-12-25': {} }, full = read(JSON.stringify({ set: SET, at: 7, got: { 1: 7, 6: 3, 7: 0 }, won: { 6: 4, 7: 2 }, day, up: { 7: 'w46n0' }, drops: { 7: 5 }, lines: { 1: 1, 7: 2 } })), copy = wins(full);
  // The save is gone, or can't be read.
  for (const none of [null, '{"set":2,"got":{"1":7,']) { const s = read(none); fold(s, copy); assert.deepEqual([s.got, s.won, s.day, s.set, s.up, s.lines, s.at], [full.got, full.won, day, SET, {}, { 1: 1 }, 1]); }
  // The first release has written back what it knew, and something has been won there since: both are there.
  const old = read(JSON.stringify({ at: 5, got: { 1: 7, 2: 7, 6: 7 }, up: { 5: 'w46n0' }, drops: { 5: 2 }, day: { '2026-12-24': {} } })), was = structuredClone(old); fold(old, copy);
  assert.deepEqual(old, { ...was, got: { 1: 7, 2: 7, 6: 7, 7: 0 }, won: full.won, day });
  // A copy from before a board was remade: the washers count, and how many drops the old board took doesn't.
  const later = read(null, SET + 1, { [SET + 1]: [7] }); fold(later, copy, undefined, SET + 1, { [SET + 1]: [7] }); assert.deepEqual([later.got, later.won, later.set], [full.got, { 6: 4 }, SET + 1]);
  const first = read(null); fold(first, '{"set":1,"got":{"1":7,"20":7},"won":{"1":2,"20":9}}'); assert.deepEqual([first.got, first.won, first.set], [{ 1: 7, 20: 7 }, { 1: 2 }, SET]);
  // Rubbish changes nothing.
  for (const no of [null, '', 'x', '[]', '7', '{"set":2,"got":{"1":', '{"got":null,"won":3,"day":[]}', '{"got":{"3":"x"},"won":{"3":null},"day":{"x":7}}']) { const s = structuredClone(full); fold(s, no); assert.deepEqual(s, full, no); }
});
test('a damaged save opens with whatever in it is still good', () => {
  const good = { set: SET, at: 13, got: { 1: 7, 12: 3 }, up: { 13: 'w46n0' }, lines: { 1: 1 }, drops: { 1: 1, 13: 2 }, won: { 12: 4 }, spare: { 12: 1 }, met: { wrench: 1 }, day: { '2026-12-24': { done: true, drops: 3, got: 3 } }, sound: true, free: '3.5|9,16.2|||s4610|' };
  const fine = read(JSON.stringify(good));
  assert.equal(fine.last, 13, 'from before last was kept: the board that was open');
  const empty = { got: {}, up: {}, lines: { 1: 1 }, drops: {}, won: {}, spare: {}, met: {}, day: {} };
  for (const k of Object.keys(empty)) for (const bad of [null, 3, 'x', [], true]) assert.deepEqual(read(JSON.stringify({ ...good, [k]: bad })), { ...fine, [k]: empty[k] }, `${k}: ${JSON.stringify(bad)}`);
  for (const [k, bad, now] of [
    ['up', { 13: 'w46n0', 14: 5, 15: null, 16: ['w46n0'] }, good.up], ['got', { 1: 7, 12: 3, 13: null, 14: 'x' }, good.got], ['lines', { 1: null, 13: {} }, { 1: 1 }],
    ['day', { ...good.day, '2026-12-25': null, '2026-12-26': 7, '2026-12-27': { done: true, drops: null, got: 'x', best: '7', lines: {}, late: 'x' }, '2026-12-28': { done: true, late: true } }, { ...good.day, '2026-12-27': { done: true }, '2026-12-28': { done: true, late: true } }],
    ['at', 13.5, 14], ['at', 13.4, 13], ['at', '13', 13], ['at', -3, 1], ['at', null, 1], ['at', 'abc', 1], ['at', 'day', 'day'], ['at', 'free', 'free'], ['at', 'guest', 'guest'], ['at', '2026-12-24', '2026-12-24'], ['at', '2026-12-24x', 1], ['at', ['2026-12-24'], 1], ['last', 7.4, 7], ['last', 'x', undefined], ['last', -2, undefined], ['last', null, 13],
    ['free', 7, ''], ['free', null, ''], ['guest', 7, ''], ['guest', undefined, ''], ['sound', 'yes', true], ['sound', false, false], ['set', null, SET], ['set', 'x', SET],
  ]) assert.deepEqual(read(JSON.stringify({ ...good, [k]: bad }))[k], now, `${k}: ${JSON.stringify(bad)}`);
  for (const at of ['day', '2026-12-24', 'free', undefined]) assert.equal('last' in read(JSON.stringify({ ...good, at })), false);
  for (const half of [JSON.stringify(good).slice(0, 90), 'null', '[]', '7', '"x"', '{']) { assert.ok(damaged(half)); assert.deepEqual(read(half), read(null)); }
  for (const none of [null, '', '{}', JSON.stringify(good)]) assert.ok(!damaged(none));
});
// Google Drive: a device here is a save and what it remembers of its last sync, and `drive` is the file's text, as js/sync.js has them.
const device = (x = {}, set = SET, redone = REDONE) => ({ save: read(JSON.stringify({ set, ...x }), set, redone), set, redone, joined: false, seen: '', at: -1, aside: null });
const sync = (d, drive) => { const { file, aside, theirs } = together(d.save, drive ? [JSON.parse(drive)] : [], { first: !d.joined, seen: d.seen, at: d.at }, d.set, d.redone); takeIn(d.save, file, theirs ? undefined : -1); Object.assign(d, { joined: true, seen: file.free, at: d.save.freeAt, aside }); return asText(file); };
test('through Drive, nothing that was won or counted goes, whoever syncs when', () => {
  let seed = 7; const rnd = n => (seed = seed * 48271 % 2147483647) % n, some = (n, f) => Object.fromEntries([...Array(n)].map(() => [1 + rnd(12), f()]));
  const play = () => ({ got: some(6, () => rnd(8)), won: some(4, () => 1 + rnd(9)), spare: some(4, () => rnd(3)), drops: some(6, () => 1 + rnd(30)), lines: some(3, () => 1 + rnd(3)), met: some(3, () => 1), day: Object.fromEntries([...Array(3)].map(() => [`2026-12-2${rnd(6)}`, rnd(4) ? { done: true, drops: 1 + rnd(9), got: rnd(8), best: 1 + rnd(9), lines: rnd(3), ...(rnd(3) ? {} : { late: true }) } : {}])) });
  const holds = (now, was, what) => {
    for (const n of Object.keys(was.got)) assert.ok(now.got[n] !== undefined && bits(now.got[n]) >= bits(was.got[n]), `${what}: the washers of ${n}`);
    for (const n of Object.keys(was.won)) assert.ok(now.won[n] <= was.won[n], `${what}: the first win of ${n}`);
    for (const k of ['drops', 'lines', 'spare']) for (const n of Object.keys(was[k])) assert.ok(now[k][n] >= was[k][n], `${what}: ${k} of ${n}`);
    for (const k of Object.keys(was.met)) assert.ok(now.met[k], what);
    for (const [d, w] of Object.entries(was.day)) { assert.ok(now.day[d], what); if (w.done) assert.ok(now.day[d].done && now.day[d].drops <= w.drops && bits(now.day[d].got) >= bits(w.got) && (w.late || !now.day[d].late), `${what}: ${d}`); }
  };
  for (let round = 0; round < 60; round++) {
    const all = [0, 1, 2].map(() => device(play())), ever = [...all.map(d => structuredClone(d.save))]; let drive = '';
    for (let i = 0; i < 12; i++) {
      const d = all[rnd(3)];
      if (rnd(3) === 0) { fold(d.save, JSON.stringify({ set: SET, ...play() })); ever.push(structuredClone(d.save)); } // something played there
      const before = structuredClone(d.save), had = drive && read(drive); drive = sync(d, drive); holds(d.save, before, 'here'); if (had) { holds(read(drive), had, 'in Drive'); holds(d.save, had, 'from Drive'); }
      assert.equal(sharedText(d.save), sharedText(read(drive)), 'the same on both sides'); assert.equal(sync(d, drive), drive, 'and nothing to write the next time');
    }
    for (const d of all) drive = sync(d, drive); for (const d of all) drive = sync(d, drive);
    for (const d of all) { assert.equal(sharedText(d.save), sharedText(all[0].save)); for (const was of ever) holds(d.save, was, 'at the end'); }
  }
});
test('what goes to Drive is what was won and the wall, and each device keeps the rest to itself', () => {
  const here = device({ at: 7, last: 7, got: { 1: 7 }, up: { 7: 'w46n0' }, sound: false, guest: '5.5|2,16.2|||t4720|', free: '5.5|2,16.2|||m8300|' }), file = JSON.parse(sync(here, ''));
  assert.ok(isFile(file)); for (const k of ['up', 'at', 'last', 'sound', 'guest', 'tune']) assert.ok(!(k in file), k);
  assert.deepEqual([file.got, file.free, file.freeAt > 0, file.set, file.version], [{ 1: 7 }, here.save.free, true, SET, 1]);
  const there = device({ at: 'day', up: { 3: 'w46n0' }, got: { 2: 7 } }); sync(there, JSON.stringify(file));
  assert.deepEqual([there.save.at, there.save.last, there.save.up, there.save.sound, there.save.guest, there.save.got, there.save.free], ['day', undefined, { 3: 'w46n0' }, true, '', { 1: 7, 2: 7 }, here.save.free]);
  for (const no of [null, [], {}, { app: 'crosstown', got: {}, version: 1 }, { app: 'hang-time', version: 1 }, { app: 'hang-time', got: [], version: 1 }, { app: 'hang-time', got: {} }]) assert.ok(!isFile(no), JSON.stringify(no));
});
test('through Drive, two releases of the boards: the washers are everyone’s, and counts stay with the boards they’re from', () => {
  const two = { 2: [2] }, three = { 2: [2], 3: [3] }, x = { got: { 3: 1, 4: 3 }, won: { 3: 9, 4: 5 }, spare: { 3: 2, 4: 1 }, drops: { 3: 40, 4: 8 }, lines: { 1: 1, 3: 3 }, day: { '2026-12-24': { done: true, drops: 2, got: 7, best: 2, lines: 0 } } };
  const old = device(x, 2, two), now = device({ got: { 3: 6, 5: 7 }, won: { 3: 2 }, drops: { 3: 2, 4: 3 } }, 3, three);
  // The newer one made the file. The older one adds its washers and days to it, and no counts, because it can't tell that board 3
  // is another one now. What the newer one keeps that the older one has never heard of is still there.
  let drive = JSON.stringify({ ...JSON.parse(sync(now, '')), medals: { 3: 1 }, day: { '2026-12-25': { done: true, drops: 4, got: 1, mood: 'x' } } }); drive = sync(old, drive); let file = JSON.parse(drive);
  assert.deepEqual([file.set, file.got, file.won, file.drops, file.lines, file.medals], [3, { 3: 6, 4: 3, 5: 7 }, { 3: 2 }, { 3: 2, 4: 3 }, { 1: 1 }, { 3: 1 }]); assert.equal(file.day['2026-12-25'].mood, 'x'); assert.ok(file.day['2026-12-24'].done);
  assert.deepEqual([old.save.set, old.save.got, old.save.won, old.save.drops, old.save.lines, old.save.spare, file.spare], [2, { 3: 6, 4: 3, 5: 7 }, x.won, x.drops, x.lines, x.spare, {}], 'the older one has lost none of its own'); assert.ok(!('medals' in old.save) && !('app' in old.save));
  // Then it gets the new release too: board 3's counts go, as they do on any device, and the rest join in.
  const later = { ...old, ...device({}, 3, three), joined: true }; later.save = read(JSON.stringify(old.save), 3, three); drive = sync(later, drive); file = JSON.parse(drive);
  assert.deepEqual([file.won, file.drops, file.lines, file.spare, file.medals], [{ 3: 2, 4: 5 }, { 3: 2, 4: 8 }, { 1: 1 }, { 4: 1 }, { 3: 1 }]);
  // The other way round, a newer one meets an older one's file.
  const next = device({ drops: { 3: 2 } }, 3, three); file = JSON.parse(sync(next, sync(device(x, 2, two), ''))); assert.deepEqual([file.set, file.got, file.won, file.drops], [3, x.got, { 4: 5 }, { 3: 2, 4: 8 }]);
  // Two files made at once by two releases, met by either of them.
  for (const [set, redone] of [[2, two], [3, three]]) for (const flip of [0, 1]) { const files = [JSON.parse(sync(device(x, 2, two), '')), JSON.parse(sync(device({ got: { 5: 7 }, won: { 3: 2 } }, 3, three), ''))]; if (flip) files.reverse(); const { file } = together(read(null, set, redone), files, {}, set, redone); assert.deepEqual([file.set, file.got, file.won[3]], [3, { 3: 1, 4: 3, 5: 7 }, 2], `${set}, ${flip}`); }
});
test('the wall in Free hang: the one changed last stays, and one that makes way can be brought back', () => {
  const A = '3.5|9,16.2|||w35d00|', B = '5.5|2,16.2|||t4720||0.9', C = '6.5|2,16.2|||m8300|', bare = '5.5|2,16.2||||', wall = (free, freeAt) => device({ free, freeAt });
  // Joining: here, in Drive, what's left, and what was put aside and whose it was.
  for (const [here, there, left, wall_, whose] of [
    [[A, 5], [B, 9], B, A, 'here'], [[A, 9], [B, 5], A, B, 'there'], [[A, 0], [B, 0], B, A, 'here'], [[A, 0], [B, 5], B, A, 'here'], [[A, 5], [B, 0], A, B, 'there'], [[A, 5], [A, 9], A],
    [['', 0], [B, 1], B], [[A, 5], ['', 0], A], [[bare, 9], [B, 5], B], [[A, 5], [bare, 9], A], [['rubbish', 99], [B, 5], B], [[A, 5], ['rubbish', 99], A],
  ]) {
    const d = wall(...here), other = wall(...there), drive = sync(d, sync(other, '')), what = JSON.stringify([here, there]);
    assert.equal(d.save.free, left, what); assert.equal(JSON.parse(drive).free, left, what); assert.deepEqual(d.aside, wall_ ? { wall: wall_, whose } : null, what);
    assert.ok(JSON.parse(drive).freeAt <= d.save.freeAt, `${what}: and the time it was hung at, not when this device had none`); sync(other, drive); assert.equal(other.save.free, left, `${what}: and on the other one`);
  }
  // From then on: changed on one, then on both, then emptied.
  const a = wall(A, 5), b = wall('', 0), change = (d, free) => hangOwn(d.save, free); let drive = sync(a, ''); drive = sync(b, drive);
  const A2 = '3.5|9,16.2|||w35d00,w65404|'; change(a, A2); drive = sync(a, drive); assert.equal(a.aside, null); drive = sync(b, drive); assert.deepEqual([b.save.free, b.aside], [A2, { wall: A, whose: '' }], 'an older state of the same one');
  // Another wall altogether, though they both had this one: it's gone everywhere else, so it's said here that Undo brings it back.
  change(a, C); drive = sync(a, drive); assert.equal(a.aside, null); drive = sync(b, drive); assert.deepEqual([b.save.free, b.aside], [C, { wall: A2, whose: 'here' }]);
  change(a, B); change(b, A); b.save.freeAt += 5; drive = sync(a, drive); drive = sync(b, drive); assert.deepEqual([b.save.free, b.aside], [A, { wall: B, whose: 'there' }]); drive = sync(a, drive); assert.equal(a.save.free, A); assert.equal(a.aside.wall, B);
  // One that's cleared is cleared on that device. It's there on the other and in the file, and it doesn't come back by itself.
  change(a, bare); for (const d of [a, b, a, b, a]) { drive = sync(d, drive); assert.deepEqual([a.save.free, b.save.free, JSON.parse(drive).free, d.aside], [bare, A, A, null]); }
  // Whatever is hung on either after that goes to both, and one that this device has never had isn't kept away by an empty wall.
  change(b, C); drive = sync(b, drive); drive = sync(a, drive); assert.deepEqual([a.save.free, a.aside], [C, null]); change(a, bare); drive = sync(a, drive); change(a, A); drive = sync(a, drive); drive = sync(b, drive); assert.deepEqual([b.save.free, b.aside], [A, { wall: C, whose: 'here' }]);
  change(a, bare); a.save.freeAt += 1e6; drive = sync(a, drive); change(b, B); drive = sync(b, drive); drive = sync(a, drive); assert.equal(a.save.free, B, 'though its clock says it was cleared later');
  // Cleared here, and changed on the other device after that, though it ended up as it was: that's a change, so it comes.
  { const x = wall(A, 5), y = wall('', 0); let d = sync(x, ''); d = sync(y, d); change(y, bare); d = sync(y, d); assert.equal(y.save.free, bare); change(x, B); change(x, A); d = sync(x, d); d = sync(y, d); assert.equal(y.save.free, A); }
  // One that comes from Drive in place of an empty one is there in the browser's other tabs too, though it was hung before the clearing.
  { const y = wall(bare, 9), tab = read(JSON.stringify(y.save)); sync(y, sync(wall(A, 5), '')); fold(tab, JSON.stringify(y.save)); assert.equal(tab.free, A); }
  // An old wall that takes the place of an empty one isn't any newer for that: what was hung on a third device meanwhile, and gets to Drive last, stays.
  { const x = wall(A, 5), y = wall(bare, 9), z = wall(B, 7); let d = sync(x, ''); d = sync(y, d); assert.equal(y.save.free, A); d = sync(y, d); d = sync(z, d); for (const one of [x, y, z]) { d = sync(one, d); assert.equal(one.save.free, B); } }
  // A clock that's behind doesn't lose a change made after the other device's.
  change(b, A); b.save.freeAt = Date.now() + 1e7; drive = sync(b, drive); sync(a, drive); change(a, C); drive = sync(a, drive); sync(b, drive); assert.equal(b.save.free, C);
  // One changed while the sync was under way stays, and goes the next time.
  const { file } = together(a.save, [{ ...JSON.parse(drive), free: B, freeAt: a.save.freeAt + 9 }], { first: false, seen: C }), at = a.save.freeAt; change(a, A); assert.equal(takeIn(a.save, file, at), false); assert.equal(a.save.free, A);
});
test('going through the built-in tunes changes nobody’s wall, here or on another device', () => {
  const A = '3.5|9,16.2|||w35d00|', B = '5.5|2,16.2|||t4720||0.9', [one, two, three] = TUNES.map(t => t[1]), bare = wall => pack({ ...unpack(wall), sol: [] });
  const go = (d, ...walls) => { for (const w of walls) hangOwn(d.save, w); }, own = d => [d.save.free, d.save.freeAt, d.save.tune];
  // Somebody with nothing of their own: none of it counts as a change, not even clearing one away. It's there again the next time.
  const phone = device(); go(phone, one, two); assert.deepEqual([...own(phone), upIn(phone.save)], ['', 0, two, two]); assert.equal(sharedText(phone.save), sharedText(read(null)), 'nothing to send'); assert.equal(upIn(read(JSON.stringify(phone.save))), two);
  go(phone, bare(two)); assert.deepEqual(own(phone), [bare(two), 0, '']); assert.equal(sharedText(phone.save), sharedText(read(null))); go(phone, three);
  // Their wall from the other device comes, whenever it was hung, and it's what's up. The device it was hung on never notices.
  const laptop = device({ free: A, freeAt: 5 }); let drive = sync(phone, ''); drive = sync(laptop, drive); drive = sync(phone, drive); assert.deepEqual([own(phone)[0], phone.save.tune, upIn(phone.save), phone.aside], [A, '', A, null]);
  // Cleared there to hear the tunes: the laptop's stays, in the file too, through any number of tunes, syncs and visits.
  const at = laptop.save.freeAt; go(phone, bare(A)); for (const w of [one, two, three, bare(three), one]) { go(phone, w); phone.save = read(JSON.stringify(phone.save)); drive = sync(phone, drive); drive = sync(laptop, drive); drive = sync(phone, drive); assert.deepEqual([upIn(phone.save), laptop.save.free, laptop.save.freeAt, laptop.aside, JSON.parse(drive).free], [w, A, at, null, A]); }
  // The first thing that's done to one makes it theirs, and then it goes to both like any wall. Undone, it's a tune again, and the laptop keeps what it got.
  const mine = pack({ ...unpack(one), sol: unpack(one).sol.slice(1) }); go(phone, mine); assert.deepEqual([phone.save.free, phone.save.tune], [mine, '']); assert.ok(phone.save.freeAt > at); drive = sync(phone, drive); drive = sync(laptop, drive); assert.deepEqual([laptop.save.free, laptop.aside], [mine, { wall: A, whose: 'here' }], 'and the laptop says so');
  go(phone, one); assert.deepEqual([phone.save.free, phone.save.tune], [bare(mine), one]); for (const d of [phone, laptop, phone]) drive = sync(d, drive); assert.deepEqual([upIn(phone.save), laptop.save.free], [one, mine]);
  // A change on the laptop comes to the phone, whatever is up there.
  go(laptop, B); drive = sync(laptop, drive); drive = sync(phone, drive); assert.deepEqual([upIn(phone.save), phone.save.tune], [B, '']);
  // Two copies in one browser: the tune is as it was last left, and gives way to a wall of theirs.
  const page = x => read(JSON.stringify({ set: SET, ...x })), into = (a, b, mine) => { fold(a, JSON.stringify({ set: SET, ...b }), mine); return [upIn(a), a.tune]; };
  assert.deepEqual(into(page({ tune: one }), { free: '', tune: two }), [two, two]); assert.deepEqual(into(page({ tune: one }), { free: '', tune: two }, new Map([['free', true]])), [one, one]); assert.deepEqual(into(page({ tune: one }), { free: A, freeAt: 5, tune: '' }, new Map([['free', true]])), [A, '']);
  assert.deepEqual(into(page({ tune: one }), { free: '' }), [one, one], 'an older release, or the second copy, says nothing about it'); assert.deepEqual(into(page({ free: A, freeAt: 5 }), { free: '', tune: two }), [A, '']);
  // The first release kept the wall Free hang opens with as if it were theirs. Something that isn't one of these is nothing.
  const old = read(JSON.stringify({ free: one, got: { 1: 7 } })); assert.deepEqual([old.free, old.tune, upIn(old)], ['', one, one]); for (const bad of ['x', 3, null, A]) assert.equal(page({ tune: bad }).tune, ''); assert.equal(page({ free: A, tune: one }).tune, '');
});
test('two copies in one browser: the wall that was changed last stays, and the first release’s, with no time on it, doesn’t count', () => {
  const page = x => read(JSON.stringify({ set: SET, ...x })), into = (a, b, mine) => { fold(a, JSON.stringify({ set: SET, ...b }), mine); return [a.free, a.freeAt]; };
  assert.deepEqual(into(page({ free: 'ours', freeAt: 5 }), { free: 'theirs', freeAt: 9 }), ['theirs', 9]); assert.deepEqual(into(page({ free: 'ours', freeAt: 9 }), { free: 'theirs', freeAt: 5 }), ['ours', 9]);
  assert.deepEqual(into(page({ free: 'ours', freeAt: 9 }), { set: undefined, free: 'theirs' }), ['ours', 9]); assert.deepEqual(into(page({ free: 'ours' }), { set: undefined, free: 'theirs' }), ['theirs', 0]);
  // And when that release has written over the save, the second copy has the wall as well.
  const was = page({ free: 'new', freeAt: 9, got: { 1: 7 } }), now = read('{"free":"old","got":{}}'); fold(now, wins(was)); assert.deepEqual([now.free, now.freeAt, now.got], ['new', 9, { 1: 7 }]);
  for (const bad of [-1, 1e16, '9', null]) assert.equal(page({ free: 'x', freeAt: bad }).freeAt, 0); assert.equal(page({ free: '', freeAt: 9 }).freeAt, 0);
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
    for (let s = 0; s < 240 * 21 && b.state === 'fall'; s++) { w.step(); assert.ok(b.x > 0 && b.x < W && b.y < BENCH && b.y > TOP && Number.isFinite(b.vx), `wall ${n}: ${JSON.stringify(up)}`); }
    assert.notEqual(b.state, 'fall', `wall ${n} never ends`);
  }
});
test('the top rail stops a ball that’s thrown up at it, wherever the tin stands', () => {
  // A tape measure on the first row a tape fits on, under each place the tin can be: level, it sends the ball straight up, and
  // turned, off to the side.
  for (let x = 0.5; x <= 11.5; x += 0.5) for (const r of [0, 2, 4]) {
    const t = { k: 'tape', c: Math.min(10, Math.max(1, Math.floor(x))), row: r ? 2 : 1, r, f: 0 }; assert.equal(misfit(t, [], null), '');
    let knocks = 0, high = 9; const w = new World({ tools: [t], onHit: (kind, i, surface, speed, b) => { if (kind === 'frame' && b.y < 0 && speed > 0.9) knocks++; } }), b = w.drop(x); w.step(); assert.equal(b.x, x, 'it falls straight out of the tin');
    while (b.state === 'fall') { w.step(); high = Math.min(high, b.y); }
    assert.ok(high > TOP + R - 1e-9, `up to ${high} from ${x}`); if (!r) assert.ok(knocks > 0, `never got there from ${x}`);
  }
  // With balls coming thick and fast onto a tool right under the tin, there's still no pile of them, and none is out of sight.
  for (const tool of ['t5100', 't5120', 'w4000', 'w41n0', 'f5100', 'm5100', 'g5300', 'g54i0', 'h54i0', 'h13n0', 's3110']) {
    const t = unpackTool(tool), w = new World({ tools: [t], maxT: 20 }); let next = 0, most = 0; assert.equal(misfit(t, [], null), '', tool);
    while (w.t < 30) { if (w.t >= next) { w.drop(5.5); next += 0.4; } w.step(); for (const b of w.balls) assert.ok(b.y > TOP, `${tool}: one at ${b.y}`); w.balls = w.balls.filter(b => b.state === 'fall' || w.t - b.end < 1.1); most = Math.max(most, w.balls.length); }
    assert.ok(most < 14, `${tool}: ${most} at once`);
  }
});
test('the ball is in sight all the way, and once it’s in the can it stays there, however near a magnet hangs', () => {
  for (const [name, code] of all) {
    const b = unpack(code), w = new World({ tools: [...b.fixed, ...b.sol], can: b.can, washers: b.washers }), k = w.drop(b.drop);
    while (k.state === 'fall') { w.step(); assert.ok(k.y > TOP + R, `${name}: up against the top of the frame`); }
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
test('the built-in tunes keep time for ten minutes, and every ball ends up in the can', () => {
  // Nobody hears this. It says that a tune is in time, not that it's a good one.
  assert.equal(TUNES[0][1], '3.5|9,16.2|||w35d00,w65404,w38n0,w08502,w2c003,w9df00,w7ec0|', 'the one Free hang has always opened with'); assert.equal(TUNES.length, 5);
  for (const [i, [name, wall, beat]] of TUNES.entries()) {
    const b = unpack(wall), { heard, ends, dropped, most, touched } = listen(wall, 600), { rms, worst } = offBeat(heard, beat), says = `${name}: ${JSON.stringify({ ends, dropped, most, touched, rms, worst })}`;
    assert.equal(pack(b), wall, name + ': packed as the game packs it, or it would never be known for one of these'); assert.equal(tuneOf(wall), i); b.sol.forEach((t, j) => assert.equal(misfit(t, b.sol.slice(0, j), b.can), '', name));
    assert.ok(Math.abs(b.beat / beat - Math.round(b.beat / beat)) < 1e-9, `${name}: a ball on the beat`); assert.ok(ends.can >= dropped - most && !ends.bench && !ends.stuck && !touched && most <= 6, says);
    assert.ok(i ? rms < 0.012 && worst < 0.03 : rms < 0.025 && worst < 0.06, says); // over all ten minutes at once, so there's no drifting either
  }
  // Told apart by the ear, and by the eye: no two have the same time between balls and the same kinds of tool.
  const kinds = wall => [unpack(wall).beat, ...new Set(unpack(wall).sol.map(t => t.k))].sort().join(); for (const what of [t => t[0], t => pattern(t[1], t[2]), t => kinds(t[1])]) assert.equal(new Set(TUNES.map(what)).size, TUNES.length, TUNES.map(what).join(' / '));
});
test('nothing about the physics has moved since the boards were made', () => {
  // The exact resting place of every answer. If this changes, the boards need making again (see the README).
  const h = createHash('sha1');
  for (const [, code] of all) { const b = unpack(code), o = run(b, b.sol); h.update([o.t, o.x, o.y, o.vx, o.vy].join()); }
  const got = h.digest('hex').slice(0, 12);
  assert.equal(got, readFileSync(new URL('./physics.txt', import.meta.url), 'utf8').trim(), `now ${got}`);
});

// Nobody hears the tests, so a stand-in for the browser's sound writes down what is started, and when.
test('two wrenches struck together are two notes, one struck twice in a breath is one, and each is on time', async () => {
  let started = [], ac; const param = () => { const p = { value: 0, set: [] }; for (const f of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime']) p[f] = (v, t) => { p.set.push([v, t]); }; return p; };
  const node = () => ({ gain: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), knee: param(), attack: param(), release: param(), connect: x => x, stop() {}, start(t) { if (this.type) started.push([Math.round(this.frequency.set[0]?.[0]), t]); } });
  globalThis.window = { AudioContext: class { constructor() { ac = this; } state = 'running'; currentTime = 5; sampleRate = 8000; destination = {}; resume = async () => { this.state = 'running'; }; suspend = async () => { this.state = 'suspended'; }; createBuffer = (_, n) => ({ getChannelData: () => new Float32Array(n) }); createGain = node; createBiquadFilter = node; createBufferSource = node; createOscillator = () => ({ ...node(), type: 'sine' }); createDynamicsCompressor = node; } };
  const snd = await import('../js/sound.js'), notes = f => { started = []; f(); return started.filter(([hz]) => snd.NOTES.some(n => Math.round(n) === hz)).map(([hz, t]) => [hz, +t.toFixed(3)]); };
  try {
    assert.deepEqual(notes(() => snd.hit('steel', 7, { s: 0 }, 0)), [], 'nothing before the first tap'); snd.wake();
    assert.deepEqual(notes(() => { snd.hit('steel', 7, { s: 0 }, 0, 5.002); snd.hit('steel', 7, { s: 4 }, 1, 5.012); snd.hit('steel', 7, { s: 0 }, 0, 5.014); }), [[784, 5.002], [440, 5.012]]);
    assert.deepEqual(notes(() => { snd.hit('steel', 7, { s: 0 }, 0, 5.05); snd.hit('steel', 7, { s: 4 }, 1, 5.05); }), [[784, 5.05]], '45 ms after its own last one');
    assert.equal(snd.now(), 5); ac.currentTime = 5.5; assert.deepEqual(notes(() => snd.hit('steel', 7, { s: 2 }, 3, 5.2)), [[587, 5.5]], 'one that’s already late is heard at once');
    ac.currentTime = 6; assert.deepEqual(notes(() => { snd.hit('ball', 7, null, -4); snd.hit('steel', 7, { s: 1 }, 2); }), [[659, 6]], 'a ball against a ball isn’t a wrench, and doesn’t hush one');
    ac.currentTime = 6.5; assert.deepEqual(notes(() => snd.tonk(6.504)), [[440, 6.504]], 'Free hang’s can is one beat, on time');
    assert.deepEqual(notes(() => { snd.thunk(); snd.note(2, 0.06); }), [[587, 6.56]], 'a wrench that’s hung says its note once, after the knock'); assert.deepEqual(notes(() => snd.thunk()), []);
    ac.currentTime = 7; snd.sleep(); assert.deepEqual(notes(() => { snd.hit('steel', 7, { s: 0 }, 0); snd.landed(true); }), [], 'nor is anything saved up while it sleeps');
    snd.wake(); assert.equal(notes(() => snd.hit('steel', 7, { s: 0 }, 0)).length, 1);
  } finally { delete globalThis.window; }
});
