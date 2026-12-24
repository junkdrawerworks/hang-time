// Looks for a wall of wrenches that plays in time, for Free hang to open with:  node tools/tune.mjs <seconds>
// Every knock you can hear should land on the beat, and there should be plenty of different notes.
import { World, misfit, DT, BENCH } from '../js/sim.js';
import { pack } from '../js/code.js';
let seed = +(process.argv[3] ?? 5);
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const BEAT = 0.2; // seconds: eighth notes, near enough
function play(drop, tools, can) {
  const notes = [], w = new World({ tools, can, onHit: (k, i, s, v) => { if (v > 1.2 && k !== 'in' && !(notes.length && w.t - notes.at(-1).t < 0.045)) notes.push({ t: w.t, i, k, v }); } });
  const b = w.drop(drop), path = [];
  for (let n = 0; b.state === 'fall' && w.t < 9; n++) { w.step(); if (n % 6 === 0) path.push([b.x, b.y, w.t]); }
  return { notes, path, state: b.state, x: b.x };
}
const off = (notes, t0) => { let e = 0; for (const n of notes) { const q = (n.t - t0) / BEAT, d = q - Math.round(q); e += d * d; } return notes.length ? Math.sqrt(e / notes.length) : 1; };
let best = null;
for (const end = Date.now() + (+process.argv[2] || 30) * 1000; Date.now() < end;) {
  const drop = 1.5 + Math.floor(rnd() * 9), up = [];
  let now = play(drop, up, null);
  for (let step = 0; step < 8; step++) {
    let pick = null;
    for (let tries = 0; tries < 140; tries++) {
      const from = now.notes.filter(n => n.i >= 0).at(-1)?.t ?? 0.3, path = now.path.filter(p => p[2] > from + 0.12);
      if (!path.length) break;
      const p = path[Math.floor(rnd() * Math.min(path.length, 40))];
      const t = { k: 'wrench', s: Math.floor(rnd() * 5), c: Math.floor(p[0] + (rnd() - 0.5) * 5), row: Math.floor(p[1] + (rnd() - 0.3) * 2.5), r: Math.floor(rnd() * 24), f: 0 };
      if (misfit(t, up, null)) continue;
      const next = play(drop, [...up, t], null), hits = next.notes.filter(n => n.i >= 0);
      if (next.state !== 'bench' || !hits.some(n => n.i === up.length) || hits.some((n, j) => j < now.notes.filter(m => m.i >= 0).length && n.i !== now.notes.filter(m => m.i >= 0)[j].i)) continue;
      const e = off(hits, hits[0].t);
      if (!pick || e + 0.006 * hits.length < pick.e) pick = { e: e, t, next };
    }
    if (!pick || pick.e > 0.16) break;
    up.push(pick.t); now = pick.next;
    const x = Math.round(Math.min(11, Math.max(1, now.x)) * 2) / 2, can = { x, y: BENCH };
    if (up.length < 5 || up.some(t => misfit(t, [], can))) continue;
    const last = play(drop, up, can), hits = last.notes.filter(n => n.i >= 0);
    if (last.state !== 'can') continue;
    const sizes = new Set(up.map(t => t.s)).size, e = off(last.notes, hits[0].t), score = up.length + sizes * 0.7 + Math.min(hits.length, 14) * 0.15 - e * 16;
    if (!best || score > best.score) { best = { score, e, code: pack({ drop, can, sol: up }), beats: last.notes.map(n => ((n.t - hits[0].t) / BEAT).toFixed(2) + (n.i >= 0 ? 'abcde'[4 - up[n.i].s] : '·')).join(' ') }; console.log(best); }
  }
}
