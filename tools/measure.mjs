// Has the stand-in in tools/player.mjs play every mined board, and writes what it found next to each:
//   node tools/measure.mjs [recipe …]        (reads and writes .mined/*.json; skips what's been done, so it can be stopped)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { World, run, CAN, TOP, R } from '../js/sim.js';
import { unpack } from '../js/code.js';
import { measure } from './player.mjs';

// Why a board shouldn't ship, or ''.
function unfit(b) {
  const w = new World({ tools: [...b.fixed, ...b.sol], can: b.can, washers: b.washers }), k = w.drop(b.drop);
  let high = 9;
  while (k.state === 'fall') { w.step(); high = Math.min(high, k.y); }
  if (k.state !== 'can' || k.got !== 7) return 'no answer';
  if (high <= TOP + R) return 'up to the top';      // against the rail, up by the tin, where it's hard to follow
  if (w.t > 7) return 'long';
  for (let i = 0; i < 240; i++) { w.step(); if (k.y < b.can.y - CAN.h - 0.1) return 'leaves the can'; } // a magnet has it back out
  const bare = run(b, [], { path: true }).trail;
  if (b.washers.every(([x, y]) => bare.some(p => (p[0] - x) ** 2 + (p[1] - y) ** 2 < 0.5))) return 'washers for nothing';
  let ok = 0;
  for (let i = 1; i <= 5; i++) for (const s of [-1, 1]) if (run({ ...b, drop: b.drop + s * i * 0.01 }, b.sol).state === 'can') ok++;
  return ok < 7 ? 'touchy' : '';
}
const seedOf = s => [...s].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, 7);
const dir = new URL('../.mined/', import.meta.url), only = process.argv.slice(2);
for (const f of readdirSync(dir).filter(f => f.endsWith('.json') && (!only.length || only.includes(f.slice(0, -5))))) {
  const list = JSON.parse(readFileSync(new URL(f, dir))); let n = 0;
  for (const m of list) {
    if (m.no !== undefined) continue;
    const b = unpack(m.code);
    m.no = unfit(b);
    if (!m.no) Object.assign(m, measure(b, seedOf(m.code)));
    if (++n % 50 === 0) writeFileSync(new URL(f, dir), JSON.stringify(list));
  }
  writeFileSync(new URL(f, dir), JSON.stringify(list));
  console.log(f, 'measured', n, 'fit', list.filter(m => !m.no).length, 'of', list.length);
}
