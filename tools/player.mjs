// A stand-in for a person, to measure how hard a board is: how many drops it needs before the ball is in the can.
//
// It hangs a tool where the ball goes, low end towards the can, and drops. After that it changes one thing at a time:
// a hole over, a hole down, one swing, a flip, or somewhere else along the chalk line. What gets the ball nearer the
// can stays, and most of what doesn't goes back. It's no expert, so read its numbers against each other, not as what
// a person would need.
import { World, run, misfit, away, RING, TOOLS, BENCH, CAN, R, G } from '../js/sim.js';

export const rngOf = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const bell = rnd => { let s = -3; for (let i = 0; i < 6; i++) s += rnd(); return s * 1.414; };
const nearest = (trail, x, y) => Math.min(...trail.map(p => Math.hypot(p[0] - x, p[1] - y)));

function guess(rnd, k, trail) { // somewhere by the ball's path
  const p = trail[Math.floor(rnd() * trail.length)], wide = k === 'magnet' || k === 'gun' ? 7 : 4, { turn, flip } = TOOLS[k];
  return { k, c: Math.floor(p[0] + (rnd() - 0.5) * wide), row: Math.floor(p[1] + (rnd() - 0.4) * 3.2), r: turn ? Math.floor(rnd() * 24 / turn) * turn : 0, f: flip && rnd() < 0.5 ? 1 : 0 };
}
// What it can picture before dropping: the ball meets the tool it's about to change, comes off, and flies on in a
// curve. Roughly, and no further than that. Answers how near the can the curve goes.
function picture(b, up, i, rnd, [tx, ty]) {
  const t = up[i], w = new World({ tools: [...b.fixed, ...up], can: b.can }), ball = w.drop(b.drop + bell(rnd) * 0.04), me = b.fixed.length + i;
  let met = false, off = 0, best = 99;
  for (let n = 1; n < 1200 && ball.state === 'fall'; n++) {
    w.step();
    if (n % 4) continue;
    const on = t.k === 'magnet' || t.k === 'gun' ? ball.near > 0 || ball.blown : t.k === 'hammer' ? ball.hits >> me & 1 : away(t, ball.x, ball.y) < 0.45;
    if (on) { met = true; off = 0; } else if (met && ++off > 9) break;
    if (met) best = Math.min(best, Math.hypot(ball.x - tx, ball.y - ty));
  }
  if (!met) return 50 + rnd();
  if (ball.state === 'stuck') return 20 + best;
  let { x, y } = ball, vx = ball.vx * (1 + bell(rnd) * 0.2) + bell(rnd) * 0.6, vy = ball.vy * (1 + bell(rnd) * 0.2) + bell(rnd) * 0.6;
  for (let n = 0; n < 90 && y < BENCH; n++) { x += vx / 60; y += vy / 60; vy += G / 60; if (x < R || x > 12 - R) vx *= -0.34; best = Math.min(best, Math.hypot(x - tx, y - ty)); }
  return best;
}

// One go at a board. ideas: how many changes it pictures before each drop (0: it just tries one).
export function play(b, rnd, { ideas = 3, cap = 100 } = {}) {
  const can = [b.can.x, b.can.y - CAN.h + 0.2], miss = o => (o.state === 'can' ? 0 : 0.5 + nearest(o.trail, ...can) + (o.state === 'stuck' ? 1 : 0));
  const free = run(b, [], { path: true }).trail, turns = free.findIndex(p => Math.abs(p[0] - b.drop) > 0.02);
  let trail = turns < 0 ? free : free.slice(0, turns + 25), up = [], score = 1e9, since = 0, idle = 0;
  for (let drops = 0; drops < cap;) {
    const lost = since > 12; // getting nowhere: start somewhere else
    if (lost) { since = 0; score = 1e9; if (rnd() < 0.35) up = []; }
    const bag = [...b.bag]; for (const t of up) bag.splice(bag.indexOf(t.k), 1);
    const fresh = bag.length && (!up.length || rnd() < 0.6);
    const aim = b.bag.length > 1 && rnd() < 0.1 ? b.washers[Math.floor(rnd() * 3)] : can; // washers show the way, now and then
    let next = null, best = 1e9;
    for (let n = 0; n < Math.max(1, ideas); n++) for (let tries = 0; tries < 20; tries++) {
      const now = up.map(t => ({ ...t })); let i, t;
      if (fresh) {
        t = guess(rnd, bag[Math.floor(rnd() * bag.length)], trail);
        const [x, y] = RING[t.r]; // nobody hangs a ramp uphill on purpose, not often
        if ((t.k === 'wrench' || t.k === 'saw') && rnd() < 0.8 && (y === 0 || x * y * (aim[0] - t.c - 0.5) < 0)) continue;
        i = now.push(t) - 1;
      } else {
        i = Math.floor(rnd() * now.length); t = now[i];
        const { turn, flip } = TOOLS[t.k], q = rnd(), matters = t.k === 'magnet' || t.k === 'gun' || t.k === 'hammer' || trail.some(p => away(t, p[0], p[1]) < 0.7);
        if (lost || !matters || q < 0.12) Object.assign(t, guess(rnd, t.k, trail));
        else if (turn && q < 0.5) t.r = (t.r + (rnd() < 0.5 ? 23 : 1) * turn * (turn === 1 && rnd() < 0.3 ? 2 : 1)) % 24;
        else if (flip && q < 0.58) t.f = t.f ? 0 : 1;
        else if (rnd() < 0.62) t.c += (rnd() < 0.5 ? -1 : 1) * (rnd() < 0.25 ? 2 : 1);
        else t.row += rnd() < 0.5 ? -1 : 1;
      }
      if (misfit(t, [...b.fixed, ...now], b.can)) continue;
      const v = ideas ? picture(b, now, i, rnd, aim) : 0;
      if (v < best) { best = v; next = now; }
      break;
    }
    if (!next) { since++; if (++idle > 60) return { drops: null }; continue; }
    const out = run(b, next, { path: true }), s = miss(out);
    drops++;
    if (out.state === 'can') return { drops, up: next, got: out.got };
    since = s < score - 0.01 ? 0 : since + 1;
    if (s <= score + 0.15 || fresh || rnd() < 0.12) { up = next; score = s; trail = out.trail; }
  }
  return { drops: null };
}

// How hard a board is: the drops needed on a typical go (a geometric mean, so one long hunt doesn't swamp it), how
// many of the wins hang by a hair, how many had a tool left over, and how many took all three washers with them.
export function measure(b, seed, goes = 20, cap = 100) {
  const rnd = rngOf(seed), all = Array.from({ length: goes }, (_, i) => play(b, rnd, { ideas: i % 5 < 3 ? 0 : 3, cap })), won = all.filter(g => g.drops);
  const share = f => +(won.filter(f).length / Math.max(1, won.length)).toFixed(2);
  return {
    drops: +Math.exp(all.reduce((s, g) => s + Math.log(g.drops ?? cap * 1.5), 0) / goes).toFixed(1),
    fluke: share(g => [-0.04, -0.02, 0.02, 0.04].filter(d => run({ ...b, drop: b.drop + d }, g.up).state === 'can').length < 2),
    fewer: share(g => g.up.length < b.bag.length), clean: share(g => g.got === 7),
  };
}
