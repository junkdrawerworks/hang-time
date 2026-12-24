// Picks the boards that ship from what tools/mine.mjs found, and writes js/boards.js and js/daily.js.
//   node tools/curate.mjs            (needs .mined/*.json)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { run, away, heading } from '../js/sim.js';
import { pack, unpack } from '../js/code.js';

const load = r => { const f = new URL(`../.mined/${r}.json`, import.meta.url); return existsSync(f) ? JSON.parse(readFileSync(f)).map(b => ({ ...b, board: unpack(b.code) })).filter(b => { const o = run(b.board, b.board.sol); return o.state === 'can' && o.got === 7; }) : []; };
let seed = 20261223;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// Does the ball really go through the pipe, or down the spout? Rolling off the outside of an elbow is a waste of one.
const inner = (t, x, y) => { const [ux, uy] = heading(t), m = t.f ? -1 : 1, dx = x - t.c - 0.5, dy = y - t.row - 0.5; return [dx * ux + dy * uy, (dy * ux - dx * uy) * m]; };
function through(t, trail) {
  return trail.some(([x, y]) => {
    const [lx, ly] = inner(t, x, y);
    if (t.k === 'funnel') return Math.abs(lx) < 0.35 && ly > 0.3 && ly < 0.9;
    const r = Math.hypot(lx - 1.5, ly + 1.5);
    return lx > 0.2 && lx < 1.2 && ly < -0.3 && r > 1.15 && r < 1.85;
  });
}
// How nice a board is, difficulty aside: a long run that doubles back without rattling about, tools that are all
// needed and used the way you'd use them, washers that aren't handed to you on the way to the first tool.
function nice(b) {
  if (b.nice !== undefined) return b.nice;
  const { board } = b, { trail, hits } = run(board, board.sol, { path: true });
  // Pipes are for going through. A magnet or a heat gun should work from a distance, not be one more thing to land on.
  const proper = [...board.fixed, ...board.sol].flatMap((t, i) => (t.k === 'elbow' || t.k === 'funnel' ? [through(t, trail)] : t.k === 'magnet' || t.k === 'gun' ? [!(hits >> i & 1)] : []));
  b.proper = proper.length ? proper.filter(Boolean).length / proper.length : 1;
  const free = board.washers.filter(([x]) => Math.abs(x - board.drop) < 0.6).filter(([, y]) => { const at = trail.findIndex(p => p[1] >= y); return at > 0 && Math.abs(trail[at][0] - board.drop) < 0.2; }).length;
  return b.nice = Math.min(b.turns, 4) * 0.5 - Math.max(0, b.turns - 5) * 0.5 + b.far / 14 + b.steady / 12 - (b.p ? b.spare / b.p : 1) * 1.6 - b.idle * 0.6
    + (b.proper - 1) * 3 - free * 0.35 + (board.can.y < 16 ? 1.1 : 0) - (trail.some(p => p[1] < -0.7) ? 1.2 : 0);
}
const bagOf = b => [...b.board.bag].sort().join();

// The hints go in the order the ball meets the tools.
function inOrder(board) {
  const trail = run(board, board.sol, { path: true }).trail;
  const when = t => { let best = 1e9, near = 9; trail.forEach((p, i) => { const d = away(t, p[0], p[1]); if (d < 0.5 && best === 1e9) best = i; if (d < near) near = d; }); return best === 1e9 ? near * 1000 : best; };
  return { ...board, sol: [...board.sol].sort((a, b) => when(a) - when(b)) };
}

const used = new Set();
function choose(pool, n, hard, easy) { // n boards from easy to hard, the nicest of each step, not the same bag three times running
  const ok = pool.filter(b => b.p <= easy && b.p >= hard && !used.has(b.code)).sort((a, b) => b.p - a.p), out = [];
  const lo = Math.log(easy), hi = Math.log(hard);
  for (let i = 0; i < n; i++) {
    const at = Math.exp(lo + (hi - lo) * (i + 0.5) / n), wide = Math.log(1 + 0.9);
    const near = ok.filter(b => !used.has(b.code) && Math.abs(Math.log(b.p / at)) < wide && !(out.length > 1 && out.slice(-2).every(o => bagOf(o) === bagOf(b))) && !out.slice(-1).some(o => o.board.drop === b.board.drop && o.board.can.x === b.board.can.x));
    const pick = (near.length ? near : ok.filter(b => !used.has(b.code))).sort((a, b) => nice(b) - nice(a))[0];
    if (!pick) throw new Error(`ran out at ${i + 1} of ${n}`);
    used.add(pick.code); out.push(pick);
  }
  return out.sort((a, b) => b.p - a.p);
}
const plain = b => { nice(b); return Math.min(b.p, 0.25) * 6 + b.proper * 3 - Math.abs(b.turns - 1) * 0.5 + (b.board.can.y === 16.2 ? 0.3 : 0); };
const first = (pool, bag) => { // the board that introduces a tool: just that tool, and hard to get wrong
  const b = pool.filter(b => bagOf(b) === bag && b.board.fixed.filter(t => t.k !== 'shelf').length === 0 && !used.has(b.code)).sort((a, b) => plain(b) - plain(a))[0];
  if (b) used.add(b.code);
  return b ? [b] : [];
};

const PLAN = [
  { name: 'Wrenches', kinds: ['wrench'], recipe: 'wrench', n: 8, intro: ['wrench'], easy: 0.24, hard: 0.012 },
  { name: 'Handsaw', kinds: ['saw'], recipe: 'saw', n: 8, intro: ['saw'], easy: 0.2, hard: 0.012 },
  { name: 'Elbow and funnel', kinds: ['elbow', 'funnel'], recipe: 'pipes', n: 10, intro: ['elbow', 'funnel'], easy: 0.18, hard: 0.01 },
  { name: 'Tape measure', kinds: ['tape'], recipe: 'tape', n: 10, intro: ['tape'], easy: 0.16, hard: 0.008 },
  { name: 'Magnet', kinds: ['magnet'], recipe: 'magnet', n: 10, intro: ['magnet'], easy: 0.15, hard: 0.007 },
  { name: 'Heat gun', kinds: ['gun'], recipe: 'gun', n: 10, intro: ['gun'], easy: 0.15, hard: 0.007 },
  { name: 'Hammer', kinds: ['hammer'], recipe: 'hammer', n: 10, intro: ['hammer'], easy: 0.14, hard: 0.006 },
  { name: 'The whole shop', kinds: [], about: 'Everything at once, and more of it already on the wall.', recipe: 'all', n: 14, intro: [], easy: 0.09, hard: 0.002 },
];
const boards = [], chapters = [];
for (const c of PLAN) {
  const pool = load(c.recipe);
  if (!pool.length) { console.log('nothing mined for', c.recipe); continue; }
  const got = c.intro.flatMap(k => first([...load(k + '-first'), ...pool], k));
  got.push(...choose(pool, c.n - got.length, c.hard, c.easy));
  chapters.push({ name: c.name, kinds: c.kinds, ...(c.about ? { about: c.about } : {}), from: boards.length + 1, to: boards.length + got.length });
  boards.push(...got);
  console.log(c.name.padEnd(18), 'from', pool.length, got.map(b => (b.p * 100).toFixed(1) + '%').join(' '));
}
const js = list => '[\n' + list.map(b => `  '${pack(inOrder(b.board))}',`).join('\n') + '\n]';
writeFileSync(new URL('../js/boards.js', import.meta.url), `// Made by tools/mine.mjs and tools/curate.mjs. See js/code.js for how to read one.\nexport const CHAPTERS = ${JSON.stringify(chapters, null, 2)};\nexport const BOARDS = ${js(boards)};\n`);

// A wall for every day, easiest on Mondays and hardest on Sundays. The first day is a Thursday.
const DAYS = 400, pool = load('daily').filter(b => !used.has(b.code) && b.p >= 0.002 && b.p < 0.2 && b.board.bag.length > 1).sort((a, b) => nice(b) - nice(a)).slice(0, Math.max(DAYS, 700)).sort((a, b) => b.p - a.p);
const band = Math.floor(pool.length / 7), week = Array.from({ length: 7 }, (_, i) => pool.slice(i * band, (i + 1) * band)), days = [];
if (pool.length >= 7) for (let d = 0; d < DAYS; d++) {
  const w = week[(d + 3) % 7]; if (!w.length) break;
  let k = 0; for (let tries = 0; tries < 20; tries++) { k = Math.floor(rnd() * w.length); if (!days.slice(-2).some(o => bagOf(o) === bagOf(w[k]))) break; }
  days.push(...w.splice(k, 1));
}
writeFileSync(new URL('../js/daily.js', import.meta.url), `// Made by tools/mine.mjs and tools/curate.mjs: one wall a day from DAY_ONE, round again after the last.\nexport const DAY_ONE = '2026-12-24';\nexport const DAILY = ${js(days)};\n`);
console.log(boards.length, 'boards,', days.length, 'days');
