// What a board's own answer does with its tools. The tools that make the boards ask, and so do the tests.
import { World, run, heading, away, misfit, TOOLS, COLS, ROWS, MAGNET, BLOW } from '../js/sim.js';

// The answer's tools in the order the ball meets them, which is the order the outlines are painted in. It's taken from the
// run itself: a hammer has swung somewhere else by the time the ball gets there, and a magnet or a heat gun works from a
// distance, so for those it's when the ball has first been pushed by more than 1 unit a second.
export function inOrder({ sol, ...board }) {
  const all = [...board.fixed, ...sol], w = new World({ tools: all, can: board.can }), b = w.drop(board.drop), push = all.map(() => 0), first = all.map(() => 1e9);
  while (b.state === 'fall') {
    w.step();
    all.forEach((t, i) => {
      if (first[i] < 1e9) return;
      if (t.k === 'magnet') { const d = Math.hypot(t.c + 0.5 - b.x, t.row + 0.5 + MAGNET.y - b.y); if (d < MAGNET.reach) push[i] += MAGNET.pull * (1 - d / MAGNET.reach) / 240; }
      if (t.k === 'gun') { const [x, y] = heading(t), dx = b.x - t.c - 0.5 - x * BLOW.x, dy = b.y - t.row - 0.5 - y * BLOW.x, along = dx * x + dy * y; if (along > -0.3 && along < BLOW.reach && Math.abs(dy * x - dx * y) < BLOW.wide + BLOW.spread * along) push[i] += BLOW.push * (1 - along / BLOW.reach) / 240; }
      if (b.hits >> i & 1 || push[i] > 1) first[i] = w.t;
    });
  }
  const when = t => first[all.indexOf(t)];
  return { ...board, sol: [...sol].sort((a, b) => when(a) - when(b)) };
}

// Whether some of the answer's tools would do without the rest. Leaving out one at a time isn't enough: two hammers can
// undo each other, so that either is needed and both aren't.
export function partWins(b) {
  for (let m = 1; m < (1 << b.sol.length) - 1; m++) if (run(b, b.sol.filter((_, i) => m >> i & 1)).state === 'can') return true;
  return false;
}

// Does the ball go in at one end of the pipe and out at the other, or down the spout of the funnel? Rolling off the outside
// is a waste of one. `trail` wants every step.
export function through(t, trail) {
  const [ux, uy] = heading(t), m = t.f ? -1 : 1; let mouth = false, end = false, bend = false;
  for (const [x, y] of trail) {
    const dx = x - t.c - 0.5, dy = y - t.row - 0.5, lx = dx * ux + dy * uy, ly = (dy * ux - dx * uy) * m;
    if (t.k === 'funnel') { if (Math.abs(lx) < 0.35 && ly > 0.3 && ly < 0.9) return true; continue; }
    const r = Math.hypot(lx - 1.5, ly + 1.5);
    if (Math.abs(lx) < 0.4 && ly < -1.4 && ly > -2.2) mouth = true;
    if (Math.abs(ly) < 0.4 && lx > 1.4 && lx < 2.2) end = true;
    if (lx > 0 && lx < 1.3 && ly > -1.3 && r > 1.1 && r < 1.9) bend = true;
  }
  return mouth && end && bend;
}
// Every tool that's handed out does what it's for: pipes and funnels are gone through, and a magnet or a heat gun works
// from a distance and isn't one more thing to land on.
export function proper(b) {
  const { trail, hits } = run(b, b.sol, { path: true, every: 1 });
  return b.sol.every((t, i) => (t.k === 'elbow' || t.k === 'funnel' ? through(t, trail) : t.k === 'magnet' || t.k === 'gun' ? !(hits >> (b.fixed.length + i) & 1) : true));
}

// In how many places one of the tools does it on its own, and firmly: with the tin a hair to either side as well. And in how
// many it takes all three washers. The stand-in in tools/player.mjs doesn't look for these, and people do. Places the ball
// never comes near are skipped, which leaves about a second's work for a board.
const NEAR = { wrench: 4.3, saw: 5.7, funnel: 2.3, elbow: 3.2, tape: 1.7, magnet: 5.3, gun: 7, hammer: 4.4 };
export function alone(b) {
  const bare = run(b, [], { path: true, every: 2 }).trail, out = { firm: 0, three: 0 }, wins = (t, by) => run({ ...b, drop: b.drop + by }, [t]);
  for (const k of new Set(b.bag)) for (let c = 0; c < COLS; c++) for (let row = 0; row < ROWS; row++) {
    const x = c + 0.5, y = row + 0.5, { turn, flip } = TOOLS[k], by = bare.filter(p => (p[0] - x) ** 2 + (p[1] - y) ** 2 < NEAR[k] ** 2);
    if (!by.length) continue;
    for (let q = 0; q < (turn ? 24 / turn : 1); q++) for (let f = 0; f < (flip ? 2 : 1); f++) {
      const t = { k, c, row, r: q * (turn || 1), f }, [ux, uy] = heading(t);
      const met = k === 'hammer' || by.some(p => away(t, p[0], p[1]) < 0.34)
        || (k === 'magnet' && by.some(p => (p[0] - x) ** 2 + (p[1] - y - MAGNET.y) ** 2 < MAGNET.reach ** 2))
        || (k === 'gun' && by.some(p => { const dx = p[0] - x - ux * BLOW.x, dy = p[1] - y - uy * BLOW.x, along = dx * ux + dy * uy; return along > -0.3 && along < BLOW.reach && Math.abs(dy * ux - dx * uy) < BLOW.wide + BLOW.spread * along; }));
      if (!met || misfit(t, b.fixed, b.can)) continue;
      const o = wins(t, 0); if (o.state !== 'can') continue;
      if (o.got === 7) out.three++;
      if (wins(t, -0.02).state === 'can' && wins(t, 0.02).state === 'can') out.firm++;
    }
  }
  return out;
}
