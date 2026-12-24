// What a board's own answer does with its tools. The tool that picks the boards asks, and so do the tests.
import { World, heading, MAGNET, BLOW } from '../js/sim.js';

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
