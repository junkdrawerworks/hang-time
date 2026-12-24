// Finds walls that play in time, for Free hang to have ready (js/tunes.js):  node tools/tune.mjs <kind> <seconds> [seed]
// On its own it says how well the ones in there keep time over ten minutes:  node tools/tune.mjs
//
// It hangs a tool where the ball is going, and keeps it if everything there is to hear, the can too, still lands close to
// the beat. Then the next one, until there are enough and there's room for the can. Nobody has to listen for that, but
// whether it's a good tune it can't say.
import { World, TOOLS, misfit, BENCH } from '../js/sim.js';
import { pack, unpack } from '../js/code.js';
import { TUNES } from '../js/tunes.js';
import { through } from './answer.mjs';
import { fileURLToPath } from 'node:url';

// every: seconds between balls. beat: seconds between two beats, which goes into that a whole number of times. tools: how
// many, from and to. sizes: the wrenches to pick from (0 is the shortest, and rings highest). with: what else has to be there.
// off: how far from the beat it may be, in seconds.
const KINDS = {
  slow: { every: 2.4, beat: 0.4, tools: [4, 6], sizes: [2, 3, 4, 4, 3, 1], off: 0.022 },
  busy: { every: 0.9, beat: 0.15, tools: [7, 9], sizes: [0, 0, 1, 1, 2, 3], off: 0.017 },
  drum: { every: 1.6, beat: 0.2, tools: [5, 7], sizes: [0, 1, 2, 3, 4], with: ['tape'], off: 0.018 },
  waltz: { every: 1.5, beat: 0.25, tools: [5, 7], sizes: [0, 1, 2, 3, 4], with: ['elbow', 'funnel'], off: 0.02 }, // three beats, twice
};

// What there is to hear, as js/app.js and js/sound.js have it: not a knock that's too soft, nor the same thing twice in a
// breath. A ball that has gone into the can rattles in there for a moment. That's how the can sounds, and it isn't counted.
function ears(world, heard) {
  const last = new Map();
  world.onHit = (kind, i, surface, speed, ball) => {
    if (kind !== 'in') { if (ball.state !== 'fall') return; const key = (kind === 'ball' ? kind : surface) + i; if (speed < 1.2 || world.t - (last.get(key) ?? -1) < 0.045) return; last.set(key, world.t); }
    heard.push({ t: world.t, i, kind });
  };
}
// How far those are from a beat, at worst and (root mean square) on the whole, once the beat is where it suits them best.
export function offBeat(heard, beat) {
  let s = 0, c = 0;
  for (const { t } of heard) { s += Math.sin(t / beat * 2 * Math.PI); c += Math.cos(t / beat * 2 * Math.PI); }
  const from = Math.atan2(s, c) / 2 / Math.PI, d = heard.map(({ t }) => { const q = t / beat - from; return Math.abs(q - Math.round(q)) * beat; });
  return { rms: Math.sqrt(d.reduce((sum, x) => sum + x * x, 0) / d.length), worst: Math.max(...d), from: from * beat };
}
// Keep dropping, for so many seconds: what's heard, how the balls end up, how many there are at once, and how often two of
// them touch.
export function listen(wall, seconds) {
  const { drop, can, sol, beat: every } = unpack(wall), heard = [], ends = { can: 0, bench: 0, stuck: 0 }, world = new World({ tools: sol, can, maxT: 20 });
  ears(world, heard); let next = 0, dropped = 0, most = 0;
  while (world.t < seconds) {
    if (world.t >= next) { world.drop(drop); dropped++; next += every; }
    world.step();
    world.balls = world.balls.filter(b => { if (b.state !== 'fall' && !b.told) { b.told = true; ends[b.state]++; } return b.state === 'fall' || world.t - b.end < 1.1; });
    most = Math.max(most, world.balls.length);
  }
  return { heard, ends, dropped, most, touched: heard.filter(h => h.kind === 'ball').length };
}
// What one turn sounds like, beat by beat: the wrenches by their notes, other tools by their first letter, the frame as a dot
// and the can as an o.
export function pattern(wall, beat) {
  const { drop, can, sol, beat: every } = unpack(wall), heard = [], world = new World({ tools: sol, can, maxT: 20 }), b = world.drop(drop);
  ears(world, heard); while (b.state === 'fall') world.step();
  const n = Math.round(every / beat), { from } = offBeat(heard, beat), on = Array(n).fill('');
  for (const h of heard) on[((Math.round((h.t - from) / beat) % n) + n) % n] += h.kind === 'in' ? 'o' : h.i < 0 ? '.' : sol[h.i].k === 'wrench' ? 'gedca'[sol[h.i].s ?? 1] : sol[h.i].k[0].toUpperCase();
  return on.map(x => x || '-').join(' ');
}

function one(drop, tools, can) { // one ball: what's heard, and where it went
  const heard = [], world = new World({ tools, can, maxT: 20 }), b = world.drop(drop), path = [], all = []; ears(world, heard);
  for (let n = 0; b.state === 'fall' && world.t < 9; n++) { world.step(); all.push([b.x, b.y]); if (n % 6 === 0) path.push([b.x, b.y, world.t]); }
  return { heard, path, all, state: b.state, x: b.x, t: world.t };
}
function find({ every, beat, tools, sizes, with: also, off }, seconds, seed) {
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, any = list => list[Math.floor(rnd() * list.length)], knocks = run => run.heard.filter(h => h.i >= 0);
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const drop = 1.5 + Math.floor(rnd() * 19) / 2, up = [], n = tools[0] + Math.floor(rnd() * (tools[1] - tools[0] + 1)), at = also ? 1 + Math.floor(rnd() * (n - 2)) : -1;
    let now = one(drop, up, null);
    for (let step = 0; step <= n; step++) {
      const good = [], had = knocks(now), from = had.at(-1)?.t ?? 0.25, path = now.path.filter(p => p[2] > from + beat * 0.6 && p[2] < from + 1.3), k = step === at ? 'also' : 'wrench';
      if (!path.length) break;
      const kind = k === 'also' ? any(also) : k;
      for (let tries = 0; tries < 160; tries++) {
        const p = any(path), wide = kind === 'wrench', t = { k: kind, c: Math.floor(p[0] + (rnd() - 0.5) * (wide ? 6 : 3)), row: Math.floor(p[1] + (rnd() - 0.4) * (wide ? 5 : 3)), r: TOOLS[kind].turn ? Math.floor(rnd() * 24 / TOOLS[kind].turn) * TOOLS[kind].turn : 0, f: kind === 'elbow' && rnd() < 0.5 ? 1 : 0 };
        if (wide) t.s = any(sizes);
        if (misfit(t, up, null)) continue;
        // It has to be struck, and to leave everything before it as it was.
        const run = one(drop, [...up, t], null), all = knocks(run), fresh = all.slice(had.length);
        if (run.state !== 'bench' || !fresh.some(h => h.i === up.length) || had.some((h, j) => h.i !== all[j].i || Math.abs(h.t - all[j].t) > 0.001)) continue;
        if ((kind === 'elbow' || kind === 'funnel') && !through(t, run.all)) continue; // that's what they're for
        const { rms } = offBeat(all, beat); if (rms > off * (all.length < 4 ? 0.8 : 1.1)) continue;
        if (fresh.some(h => h.i !== up.length) && rnd() < 0.5) continue; // back onto an older one: sometimes
        good.push({ rms: rms + 0.002 * rnd(), t, run });
      }
      if (!good.length) break;
      good.sort((a, b) => a.rms - b.rms); const pick = good[Math.floor(rnd() * rnd() * Math.min(5, good.length))];
      up.push(pick.t); now = pick.run;
      if (up.length < tools[0] || (also && !up.some(t => t.k !== 'wrench'))) continue;
      for (const x of [0, -0.5, 0.5].map(d => Math.round(Math.min(11, Math.max(1, now.x)) * 2) / 2 + d)) {
        const can = { x, y: BENCH }; if (x < 1 || x > 11 || up.some(t => misfit(t, [], can))) continue;
        const run = one(drop, up, can); if (run.state !== 'can' || run.heard.some(h => h.kind === 'can') || offBeat(run.heard, beat).rms > off) continue;
        const wall = pack({ drop, can, sol: up, beat: every }), all = listen(wall, run.t + every * 6); if (all.touched || all.ends.stuck || all.ends.bench) continue;
        console.log(`${wall}  ${(offBeat(run.heard, beat).rms * 1000).toFixed(1)} ms  ${pattern(wall, beat)}`); break;
      }
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , kind, seconds = 30, seed = 11] = process.argv;
  if (kind) { if (!KINDS[kind]) throw new Error('one of ' + Object.keys(KINDS).join(', ')); find(KINDS[kind], +seconds, +seed); }
  else for (const [name, wall, beat] of TUNES) { const { heard, ends, dropped, most, touched } = listen(wall, 600), { rms, worst } = offBeat(heard, beat); console.log(`${name}: ${(rms * 1000).toFixed(0)} ms off the beat, ${(worst * 1000).toFixed(0)} at worst. ${dropped} balls, ${ends.can} in the can and ${ends.bench + ends.stuck} not, ${most} at once, ${touched} touched. ${(heard.length / 600).toFixed(1)} sounds a second: ${pattern(wall, beat)}`); }
}
