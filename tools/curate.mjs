// Picks the boards that ship from what tools/mine.mjs found, and writes js/boards.js and js/daily.js.
//   node tools/curate.mjs [--say]    (needs .mined/*.json, measured by tools/measure.mjs; --say prints each pick)
//
// Boards go in by how many drops the stand-in in tools/player.mjs needs. Each chapter opens with an easy board that has
// only the new tool, then starts higher and ends higher than the chapter before.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { run, away, heading, misfit, TOOLS } from '../js/sim.js';
import { pack, unpack } from '../js/code.js';
import { measure } from './player.mjs';

// The ball stays below the top rail, so it's in sight all the way.
const low = b => run(b, b.sol, { path: true, every: 1 }).trail.every(p => p[1] >= -0.58);
const load = r => { const f = new URL(`../.mined/${r}.json`, import.meta.url); return existsSync(f) ? JSON.parse(readFileSync(f)).filter(b => b.no === '').map(b => ({ ...b, board: unpack(b.code) })).filter(b => low(b.board)) : []; };
// What people are playing now: js/boards.js and js/daily.js on main, not the ones here, which this writes over. Run
// `git fetch origin main` first.
const released = f => import('data:text/javascript,' + encodeURIComponent(execFileSync('git', ['show', `origin/main:js/${f}.js`], { cwd: new URL('.', import.meta.url), encoding: 'utf8' })));
const { BOARDS: WAS, SET: WAS_SET = 1, REDONE = {} } = await released('boards'), { DAILY } = await released('daily');
// The first days stay as they are, because people have had them. When a new daily.js goes out, this has to cover every
// day up to then and two more.
const KEEP_DAYS = 9;
const say = process.argv.includes('--say');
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
  // A tool that only hangs one way, alone in the drawer: with fewer than three holes that work, it's a hunt for a peg hole.
  b.holes = 9;
  const only = board.sol.length === 1 && !TOOLS[board.sol[0].k].turn && board.sol[0].k;
  if (only) { b.holes = 0; for (let c = 0; c < 12; c++) for (let row = 0; row < 15; row++) { const t = { k: only, c, row, r: 0, f: 0 }; if (!misfit(t, board.fixed, board.can) && run(board, [t]).state === 'can') b.holes++; } }
  // fewer and fluke come from the stand-in's wins: a tool left over, and a win that hangs by a hair.
  return b.nice = Math.min(b.turns, 4) * 0.5 - Math.max(0, b.turns - 5) * 0.5 + b.far / 14 + b.steady / 12 - b.fewer * 1.2 - b.fluke * 2.5 - b.idle * 0.6
    + (b.proper - 1) * 3 - free * 0.35 + (board.can.y < 16 ? 1.1 : 0) - (b.clean > 0.9 ? 0.6 : 0);
}
const bagOf = b => [...b.board.bag].sort().join();

// The hints go in the order the ball meets the tools.
function inOrder(board) {
  const trail = run(board, board.sol, { path: true }).trail;
  const when = t => { let best = 1e9, near = 9; trail.forEach((p, i) => { const d = away(t, p[0], p[1]); if (d < 0.5 && best === 1e9) best = i; if (d < near) near = d; }); return best === 1e9 ? near * 1000 : best; };
  return { ...board, sol: [...board.sol].sort((a, b) => when(a) - when(b)) };
}

const close = (t, u) => t.k === u.k && t.f === u.f && Math.abs(t.c - u.c) <= 1 && Math.abs(t.row - u.row) <= 1 && Math.min((t.r - u.r + 24) % 24, (u.r - t.r + 24) % 24) <= 2;
// The same idea twice: the tin in the same place, near enough, and a tool in the same place too.
const copy = (a, b) => { const n = a.sol.filter(t => b.sol.some(u => close(t, u))).length; return n > 0 && Math.abs(a.drop - b.drop) <= 1 && (n === a.sol.length || Math.abs(a.can.x - b.can.x) <= 1.5); };
// n steps from one number of drops to another, each harder than the last by the same share.
const climb = (from, to, n) => Array.from({ length: n }, (_, i) => from * (to / from) ** (i / (n - 1)));

const boards = [], chapters = [], used = new Set();
// Twenty goes is a rough measure, and picking by it picks the boards it got wrong. So before one ships it's played 100
// times more, and those numbers are the ones that count. They're kept in .mined/firm.json: without it this takes six
// minutes, and with it two seconds.
const FIRM = new URL('../.mined/firm.json', import.meta.url), firm = existsSync(FIRM) ? JSON.parse(readFileSync(FIRM)) : {};
function sure(b) {
  if (b.sure) return true;
  firm[b.code] ??= measure(b.board, 1, 100, 120);
  Object.assign(b, firm[b.code], { sure: true, nice: undefined });
  writeFileSync(FIRM, JSON.stringify(firm));
  return false;
}
// For each step, the nicest board about that hard with that many tools to hang. It looks further away before it asks for fewer tools.
function choose(pool, steps, tools) {
  const from = boards.length;
  steps.forEach((want, i) => {
    let pick = null;
    for (let wide = 0.15; !pick && wide < 0.7; wide += 0.1) for (let n = tools[i]; !pick && n >= tools[i] - (wide > 0.5 ? 1 : 0); n--) for (;;) {
      const ok = pool.filter(b => !used.has(b.code) && b.board.bag.length >= n && b.board.bag.length <= n + 1 && Math.abs(Math.log(b.drops / want)) < wide && b.fluke <= 0.45
        && !boards.some(o => copy(b.board, o.board)) && !(boards.length > 1 && boards.slice(-2).every(o => bagOf(o) === bagOf(b))) && (nice(b), b.holes > 2 && b.proper >= 0.5));
      const best = ok.sort((a, z) => nice(z) - nice(a))[0];
      if (!best) break;
      if (sure(best)) { pick = best; break; } // if not, it has new numbers now: ask again
    }
    if (!pick) throw new Error(`nothing for board ${boards.length + 1}: about ${want.toFixed(0)} drops with ${tools[i]} tools. Mine more.`);
    used.add(pick.code); boards.push(pick);
    if (say) console.log(boards.length, 'want', want.toFixed(0), 'got', pick.drops, 'tools', pick.board.bag.length, 'fluke', pick.fluke, 'spare', pick.fewer, 'clean', pick.clean, 'nice', pick.nice.toFixed(1));
  });
  boards.push(...boards.splice(from).sort((a, z) => a.drops - z.drops));
}

// open: boards picked by hand. The first twelve have been out since launch night, and the rest introduce a tool. drops,
// tools: about how hard each of the boards after those should be, and how many tools it hands out.
const PLAN = [
  { name: 'Wrenches', kinds: ['wrench'], n: 8, open: ['4.5|1.5,16.2||w|w46n0|44151d', '5.5|1,16.2|p2a00|w|w48m0|544718', '3.5|5,16.2|p2e00|w|w3680|151c4d', '4.5|3.5,13.36|w95a0,b3d003|w|w2410|415475', '5.5|6.5,13.36|b6d003|ww|w6ae0,wa880|556988', '9.5|7,16.2|w9590|w|w1c10|482a5d', '2.5|6,16.2|p6a00|w|w3cd0|263b5d', '5.5|3,16.2|p4b00|ww|w67b0,w0b50|46172d'] },
  { name: 'Handsaw', kinds: ['saw'], n: 8, open: ['6.5|11,16.2||s|s3210|6294a7', '9.5|4.5,16.2|pab00,p7b00|s|s6520|92a65d', '8.5|8.5,10.36|w72n0,wa9j0,b8a003|s|s4410|74a597', '2.5|4,16.2|s2170,w9990|s|s2900|32475c', '1.5|7.5,16.2|w1130,p3700|ss|s7471,s4a91|43576c', '6.5|2,16.2|w5140|s|s8581|583b2d', '3.5|4.5,16.2||ws|w2520,s6a00|66a969', '1.5|11,16.2|s7a60,p9c00|s|s1620|466899'] },
  { name: 'Elbow and funnel', kinds: ['elbow', 'funnel'], recipe: 'pipes', n: 10, open: ['4.5|1.5,16.2||e|e54i0|411319', '6.5|2.5,16.2|w71b0|f|f2700|32242c'], drops: climb(9, 28, 8), tools: [1, 2, 2, 2, 2, 2, 2, 3] },
  { name: 'Tape measure', kinds: ['tape'], recipe: 'tape', n: 10, open: ['2.5|9,16.2||t|t1a20|224989'], drops: climb(9, 32, 9), tools: [1, 2, 2, 2, 2, 2, 2, 3, 3] },
  { name: 'Magnet', kinds: ['magnet'], recipe: 'magnet', n: 10, open: ['1.5|2.5,14.36|b2e003|m|m2500|14192b'], drops: climb(13, 42, 9), tools: [1, 2, 2, 2, 2, 3, 3, 3, 3] },
  { name: 'Heat gun', kinds: ['gun'], recipe: 'gun', n: 10, open: ['6.5|2,16.2||g|g73g1|311318'], drops: climb(14, 46, 9), tools: [1, 2, 2, 2, 2, 3, 3, 3, 3] },
  { name: 'Hammer', kinds: ['hammer'], recipe: 'hammer', n: 10, open: ['8.5|11,16.2||h|h79f1|839ba8'], drops: climb(18, 58, 9), tools: [2, 2, 2, 2, 2, 2, 2, 3, 3] },
  { name: 'The whole shop', kinds: [], about: 'Everything at once, and more of it already on the wall.', recipe: 'all', n: 14, open: [], drops: climb(24, 85, 14), tools: Array(14).fill(3) },
];
for (const c of PLAN) {
  const from = chapters.length ? chapters.at(-1).to + 1 : 1;
  for (const code of c.open) { boards.push({ code, board: unpack(code) }); used.add(code); }
  if (c.recipe) choose(load(c.recipe), c.drops, c.tools);
  chapters.push({ name: c.name, kinds: c.kinds, ...(c.about ? { about: c.about } : {}), from, to: from + c.n - 1 });
}
if (boards.length !== chapters.at(-1).to) throw new Error(`${boards.length} boards for ${chapters.at(-1).to} places`);
const packed = list => list.map(b => pack(inOrder(b.board))), js = codes => '[\n' + codes.map(c => `  '${c}',`).join('\n') + '\n]';
// A save goes by board number, so it has to know which numbers have a different board from the one it was made with.
const now = packed(boards), redone = now.flatMap((c, i) => (c === WAS[i] ? [] : [i + 1]));
const SET = redone.length ? WAS_SET + 1 : WAS_SET, sets = redone.length ? { ...REDONE, [SET]: redone } : REDONE;
writeFileSync(new URL('../js/boards.js', import.meta.url), `// Made by tools/mine.mjs and tools/curate.mjs. See js/code.js for how to read one.
// SET goes up when a release changes any board, and REDONE has the numbers that changed in each. js/save.js needs them.
export const SET = ${SET};
export const REDONE = { ${Object.entries(sets).map(([s, list]) => `${s}: [${list.join(', ')}]`).join(', ')} };
export const CHAPTERS = ${JSON.stringify(chapters, null, 2)};\nexport const BOARDS = ${js(now)};\n`);

// A wall for every day, easiest on Mondays and hardest on Sundays. The first day is a Thursday, and there's a whole
// number of weeks, so when the list comes round again Monday's boards still fall on Mondays.
const DAYS = 57 * 7, days = DAILY.slice(0, KEEP_DAYS).map(code => ({ code, board: unpack(code) }));
const pool = load('daily').filter(b => !used.has(b.code) && !DAILY.slice(0, KEEP_DAYS).includes(b.code) && b.board.bag.length > 1 && b.fluke <= 0.5).sort((a, b) => nice(b) - nice(a)).slice(0, DAYS * 1.25).sort((a, b) => a.drops - b.drops);
const week = Array.from({ length: 7 }, (_, i) => pool.slice(Math.floor(i * pool.length / 7), Math.floor((i + 1) * pool.length / 7)));
for (let d = days.length; d < DAYS; d++) {
  const w = week[(d + 3) % 7]; if (!w.length) throw new Error(`no board left for day ${d + 1}. Mine more.`);
  let k = 0; for (let tries = 0; tries < 20; tries++) { k = Math.floor(rnd() * w.length); if (!days.slice(-2).some(o => bagOf(o) === bagOf(w[k])) && !days.slice(-14).some(o => copy(w[k].board, o.board))) break; }
  days.push(...w.splice(k, 1));
}
writeFileSync(new URL('../js/daily.js', import.meta.url), `// Made by tools/mine.mjs and tools/curate.mjs: one wall a day from DAY_ONE, round again after the last.\nexport const DAY_ONE = '2026-12-24';\nexport const DAILY = ${js(packed(days))};\n`);
console.log(boards.length, 'boards,', days.length, 'days');
