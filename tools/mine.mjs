// Makes boards by playing them first:  node tools/mine.mjs <recipe> <seconds> [seed]
// HARD=1 in front keeps only the hard ones, which are rare, and doesn't spend long on the rest.
//
// It drops a ball, hangs a tool somewhere in the ball's way, looks where the ball goes now, hangs another, and so on.
// Then it puts the can where the ball ended up and the washers on pegs the ball passed. So every board has an answer
// before it's a board. Most are no good: a tool that didn't matter, a lucky bounce that a hair's difference would
// ruin, a ball that goes nowhere interesting. What's left is measured by having a careless player try it a few
// thousand times (each tool hung somewhere near the ball's path), which weeds out the easy ones. How hard a board is
// for somebody who's trying comes next, from tools/measure.mjs.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { run, misfit, pieces, RING, TOOLS, COLS, ROWS, BENCH, CAN, R, WASHER } from '../js/sim.js';
import { pack } from '../js/code.js';
import { partWins, proper } from './answer.mjs';

const all = ['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun', 'hammer'];
// must: what the board is about. more: what else may be in the drawer. n: how many tools. up: how many already hung.
export const RECIPES = {
  wrench: { must: ['wrench'], more: ['wrench'], n: [1, 2], up: [0, 1], upKinds: ['plate', 'wrench'] },
  saw: { must: ['saw'], more: ['wrench', 'saw'], n: [1, 2], up: [0, 2], upKinds: ['plate', 'wrench', 'saw'] },
  pipes: { must: ['funnel', 'elbow'], any: true, more: ['wrench', 'saw', 'funnel', 'elbow'], n: [1, 3], up: [0, 2], upKinds: ['plate', 'wrench', 'saw', 'funnel', 'elbow'] },
  tape: { must: ['tape'], more: ['wrench', 'saw', 'funnel', 'elbow', 'tape'], n: [1, 3], up: [0, 2], upKinds: ['plate', 'wrench', 'saw', 'funnel', 'elbow', 'tape'] },
  magnet: { must: ['magnet'], more: ['wrench', 'saw', 'funnel', 'elbow', 'tape'], n: [1, 3], up: [0, 2], upKinds: ['plate', 'wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet'] },
  gun: { must: ['gun'], more: ['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet'], n: [1, 3], up: [0, 2], upKinds: ['plate', 'wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet', 'gun'] },
  hammer: { must: ['hammer'], more: ['wrench', 'saw', 'funnel', 'elbow', 'tape', 'magnet'], n: [1, 3], up: [0, 2], upKinds: ['plate', 'wrench', 'saw', 'funnel', 'elbow', 'tape', 'hammer'] },
  // Just the one tool, working from a distance: the boards that introduce these two.
  'magnet-first': { must: ['magnet'], more: ['magnet'], n: [1, 1], up: [0, 0], upKinds: [], afar: true },
  'gun-first': { must: ['gun'], more: ['gun'], n: [1, 1], up: [0, 0], upKinds: [], afar: true },
  all: { must: [], more: all, n: [3, 4], up: [1, 3], upKinds: [...all, 'plate'] },
  daily: { must: [], more: all, n: [2, 3], up: [1, 2], upKinds: [...all, 'plate'] },
};

const rngOf = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const SHELVES = +(process.env.SHELVES ?? 0.4); // how often it tries the can on a shelf
const HARD = process.env.HARD === '1';
const EMPTY = { drop: 0, can: null, washers: [], fixed: [] };

function spot(rnd, k, trail) { // somewhere near where the ball goes
  const p = trail[Math.floor(rnd() * trail.length)];
  const t = { k, c: Math.floor(p[0] + (rnd() - 0.5) * 6), row: Math.floor(p[1] + (rnd() - 0.4) * 3.2), r: 0, f: 0 };
  const spec = TOOLS[k];
  if (spec.turn) t.r = Math.floor(rnd() * 24 / spec.turn) * spec.turn;
  if (spec.flip) t.f = rnd() < 0.5 ? 1 : 0;
  return t;
}
const inTin = t => pieces(t).some(s => Math.min(s[1], s[3]) - s[4] < 0.35);

function make(rnd, rec) {
  const n = rec.n[0] + Math.floor(rnd() * (rec.n[1] - rec.n[0] + 1)), up = rec.up[0] + Math.floor(rnd() * (rec.up[1] - rec.up[0] + 1));
  const pick = a => a[Math.floor(rnd() * a.length)];
  const mine = [];
  if (rec.must.length) mine.push(pick(rec.must));
  while (mine.length < n) { const k = pick(rec.more); if (mine.filter(x => x === k).length < (k === 'wrench' ? 3 : 2)) mine.push(k); }
  const order = [...mine.map(k => [k, 0]), ...Array.from({ length: up }, () => [pick(rec.upKinds), 1])];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }

  const b = { ...EMPTY, drop: 1.5 + Math.floor(rnd() * 9) };
  const hung = [];
  let now = run(b, [], { path: true });
  for (const [k, fixed] of order) {
    let best = null;
    for (let tries = 0; tries < 60 && !best; tries++) {
      // Mostly further along than the last thing it hit, so the ball works its way down.
      const from = hung.length ? now.trail.slice(Math.floor(now.trail.length * (0.35 + rnd() * 0.3))) : now.trail;
      const t = spot(rnd, k, from);
      if (inTin(t) || misfit(t, hung.map(h => h.t), null)) continue;
      const next = run(b, [...hung.map(h => h.t), t], { path: true });
      if (next.state !== 'bench' || next.t > 9) continue;
      const bits = next.hits, i = hung.length;
      if (k !== 'magnet' && k !== 'gun' && !(bits >> i & 1)) continue;
      if (hung.some((h, j) => h.t.k !== 'magnet' && h.t.k !== 'gun' && !(bits >> j & 1))) continue;
      if (Math.abs(next.x - now.x) < 0.9 && !fixed) continue;
      best = { t, next };
    }
    if (!best) return null;
    hung.push({ t: best.t, fixed });
    now = best.next;
  }

  // The can: on the bench under where it lands, or up on a shelf somewhere it falls.
  const tools = hung.map(h => h.t);
  const falling = now.trail.filter(p => p[3] > 6 && Math.abs(p[2]) < p[3] * 0.8);
  let can = null, shelf = null;
  if (rnd() < SHELVES) {
    const p = pick(falling.filter(p => p[1] > 7 && p[1] < 13).concat([null]));
    if (p) {
      const row = Math.floor(p[1] + CAN.h - 0.35), c = Math.floor(p[0]);
      if (row < ROWS && c >= 1 && c <= 10) { shelf = { k: 'shelf', c, row, r: 0, f: 0, w: 1.5 }; can = { x: c + 0.5, y: row + 0.5 - 0.14 }; }
    }
  }
  if (!can) can = { x: Math.round(Math.min(W2, Math.max(1, now.x)) * 2) / 2, y: BENCH };
  const fixedTools = hung.filter(h => h.fixed).map(h => h.t);
  if (shelf) {
    if (misfit(shelf, tools, null)) return null;
    fixedTools.push(shelf);
  }
  const sol = hung.filter(h => !h.fixed).map(h => h.t);
  if (tools.some(t => misfit(t, tools, can))) return null;
  const board = { drop: b.drop, can, fixed: fixedTools, bag: sol.map(t => t.k), sol, washers: [] };
  const out = run(board, sol, { path: true });
  if (out.state !== 'can' || out.t > 8 || out.t < (shelf ? 1.1 : 1.5)) return null;

  if (rec.afar && out.hits & 1) return null;

  // Every tool has to earn its place, and so should what's already up.
  if (partWins(board) || !proper(board)) return null;
  if (run(board, []).state === 'can') return null;
  // One that the answer can do without is a red herring, and one of those is fine. One that does nothing at all isn't.
  const bare = run(board, []), same = (a, b) => a.t === b.t && a.x === b.x, wo = t => ({ ...board, fixed: fixedTools.filter(x => x !== t) }), taped = fixedTools.filter(t => t.k !== 'shelf');
  const idle = taped.filter(t => run(wo(t), sol).state === 'can').length;
  if (idle > 1 || taped.some(t => same(run(wo(t), sol), out) && same(run(wo(t), []), bare))) return null;

  // Nudge the ball a hair each way. If that ruins it, the answer is luck.
  let steady = 0;
  for (let i = 1; i <= 6; i++) for (const s of [-1, 1]) if (run({ ...board, drop: board.drop + s * i * 0.006 }, sol).state === 'can') steady++;
  if (steady < 9) return null;

  // Washers on pegs the ball goes by, well apart, and not on top of anything.
  const near = new Map();
  out.trail.forEach((p, i) => {
    const c = Math.floor(p[0]), r = Math.floor(p[1]);
    if (c < 0 || c >= COLS || r < 1 || r >= ROWS) return;
    const dx = p[0] - c - 0.5, dy = p[1] - r - 0.5, d = Math.sqrt(dx * dx + dy * dy), key = c + ',' + r;
    if (d < R + WASHER - 0.24 && !(near.get(key)?.d < d)) near.set(key, { c, r, d, i });
  });
  const everything = [...tools, ...(shelf ? [shelf] : [])];
  const firstHit = out.trail.findIndex(p => Math.abs(p[0] - board.drop) > 0.25);
  let pegs = [...near.values()].filter(p => {
    if (p.i < 12 || Math.abs(p.c + 0.5 - can.x) < 1.3 && p.r + 0.5 > can.y - CAN.h - 0.6) return false;
    return !misfit({ k: 'tape', c: p.c, row: p.r, r: 0 }, [], null) && everything.every(t => clear(t, p.c + 0.5, p.r + 0.5));
  }).sort((a, z) => a.i - z.i);
  if (pegs.length < 3) return null;
  const chosen = [], late = pegs.filter(p => p.i > firstHit);
  if (late.length < 2) return null;
  for (let tries = 0; tries < 200 && !chosen.length; tries++) {
    const three = [pick(late), pick(late), pick(pegs)];
    if (three.every((p, i) => three.every((q, j) => i === j || (p.c - q.c) ** 2 + (p.r - q.r) ** 2 >= 5))) chosen.push(...three);
  }
  if (!chosen.length) return null;
  board.washers = chosen.sort((a, z) => a.i - z.i).map(p => [p.c + 0.5, p.r + 0.5]);
  const last = run(board, sol);
  if (last.state !== 'can' || last.got !== 7) return null;

  // How far it wanders, and how much it turns back on itself: what makes a run nice to watch.
  let far = 0, turns = 0, dir = 0;
  for (let i = 1; i < out.trail.length; i++) {
    const dx = out.trail[i][0] - out.trail[i - 1][0], dy = out.trail[i][1] - out.trail[i - 1][1];
    far += Math.sqrt(dx * dx + dy * dy);
    const s = dx > 0.02 ? 1 : dx < -0.02 ? -1 : dir;
    if (s !== dir) { if (dir) turns++; dir = s; }
  }
  if (far < (shelf ? 11 : 17)) return null;
  return { board, t: out.t, far, turns, steady, idle };
}
const W2 = 11;
function clear(t, x, y) {
  return pieces(t).every(([ax, ay, bx, by, r]) => {
    const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy;
    const k = l ? Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / l)) : 0;
    const dx = x - ax - k * vx, dy = y - ay - k * vy;
    return Math.sqrt(dx * dx + dy * dy) > r + 0.42;
  });
}

// How often does a careless player get it? Each tool goes somewhere near where the ball is going just then.
function luck(rnd, board, tries) {
  const start = run(board, [], { path: true }).trail;
  let won = 0, spare = 0;
  for (let n = 0; n < tries; n++) {
    if (HARD && n === 200 && won > 8) return { p: 1, spare: 0 }; // easy: don't spend the other 1,300 tries on it
    const up = [];
    let trail = start;
    const bag = [...board.bag].sort(() => rnd() - 0.5);
    for (let i = 0; i < bag.length; i++) {
      let t = null;
      for (let k = 0; k < 12 && !t; k++) { t = spot(rnd, bag[i], trail); if (misfit(t, [...board.fixed, ...up], board.can)) t = null; }
      if (!t) break;
      up.push(t);
      const out = run(board, up, { path: i < bag.length - 1 });
      if (out.state === 'can') { won++; if (i < bag.length - 1) spare++; break; }
      trail = out.trail;
    }
  }
  return { p: won / tries, spare: spare / tries };
}

if (!isMainThread) {
  const { recipe, seconds, seed } = workerData, rec = RECIPES[recipe], rnd = rngOf(seed);
  const found = [];
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const m = make(rnd, rec);
    if (!m) continue;
    const { p, spare } = luck(rnd, m.board, 1500);
    if (p > (HARD ? 0.03 : 0.35)) continue;
    found.push({ code: pack(m.board), p, spare, t: +m.t.toFixed(2), far: +m.far.toFixed(1), turns: m.turns, steady: m.steady, idle: m.idle });
  }
  parentPort.postMessage(found);
} else {
  const [recipe, seconds = '20', seed = '1'] = process.argv.slice(2);
  const jobs = [0, 1].map(i => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { recipe, seconds: +seconds, seed: +seed * 1000 + i } });
    w.on('message', ok); w.on('error', no);
  }));
  const found = (await Promise.all(jobs)).flat();
  const file = new URL(`../.mined/${recipe}.json`, import.meta.url);
  const had = existsSync(file) ? JSON.parse(readFileSync(file)) : [];
  const seen = new Set(had.map(b => b.code)), all = [...had, ...found.filter(b => !seen.has(b.code))];
  mkdirSync(new URL('../.mined/', import.meta.url), { recursive: true });
  writeFileSync(file, JSON.stringify(all));
  const ps = all.map(b => b.p).sort((a, z) => z - a);
  console.log(recipe, 'new', found.length, 'total', all.length, 'p:', [0, .1, .25, .5, .75, .9].map(q => ps[Math.floor(q * ps.length)]?.toFixed(4)).join(' '));
}
