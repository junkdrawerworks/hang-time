// The physics: a steel ball, the tools it hits, and nothing else. No drawing, no sound, no clock.
//
// The same board has to play out the same way on every phone, because the boards were checked by running this very
// file. So it uses only + - * / and Math.sqrt, which every browser rounds identically, and a fixed step. There's no
// Math.sin, Math.hypot or Math.random anywhere in here: angles come from pairs of peg holes instead.
//
// One unit is the gap between two peg holes. y goes down.

export const COLS = 12, ROWS = 15;        // peg holes, at (c + .5, r + .5)
export const W = 12, BENCH = 16.2;        // the frame's inside width, and the top of the workbench
export const TOP = -0.88;                 // the underside of the frame's top rail
export const R = 0.3;                     // the ball
export const G = 26;
export const DT = 1 / 240;
export const START_Y = -0.35;             // where the ball leaves the tin
export const CAN = { half: 0.78, h: 1.5 };
export const WASHER = 0.42;               // how far a washer reaches, on top of the ball
const MAX_T = 12;                         // seconds before a run is called off, unless a World is told otherwise

// A tool that swings hangs on one hook and rests on a second, three-ish holes away. These are the 24 places that
// second hook can go, so they're also the only angles there are.
const QUARTER = [[3, 0], [3, 1], [3, 2], [2, 2], [2, 3], [1, 3]];
export const RING = [];
for (let q = 0; q < 4; q++) for (const [x, y] of QUARTER) {
  RING.push(q === 0 ? [x, y] : q === 1 ? [-y, x] : q === 2 ? [-x, -y] : [y, -x]);
}

// What each surface does to the ball. e: bounce, mu: grip, kick: the speed it always throws back, drag: teeth.
export const MAT = {
  steel:  { e: 0.46, mu: 0.12 },
  blade:  { e: 0.36, mu: 0.10 },
  teeth:  { e: 0.10, mu: 0.60, drag: 7 },
  wood:   { e: 0.34, mu: 0.30 },
  tape:   { e: 0.50, mu: 0.10, kick: 14 },
  tin:    { e: 0.16, mu: 0.12 },
  pipe:   { e: 0.20, mu: 0.04 },
  iron:   { e: 0.30, mu: 0.20 },
  plastic:{ e: 0.34, mu: 0.20 },
  head:   { e: 0.55, mu: 0.15 },
  plate:  { e: 0.40, mu: 0.12 },
  pine:   { e: 0.34, mu: 0.25 },
  can:    { e: 0.22, mu: 0.20 },
};

export const WRENCH_LEN = [3.3, 3.7, 4.1, 4.6, 5.1];

// Shapes, in each tool's own frame: x runs from the first hook toward the second, y is "down" when it hangs level.
// Each piece is a line with a thickness: [ax, ay, bx, by, radius, surface].
const poly = (pts, r, mat, close = true) => pts.slice(0, close ? undefined : -1).map((p, i) => {
  const q = pts[(i + 1) % pts.length];
  return [p[0], p[1], q[0], q[1], r, mat];
});
// A quarter circle without trigonometry: points of the unit circle from the half-angle formula.
const ARC = (() => {
  let pts = [[1, 0], [0, 1]];
  for (let k = 0; k < 3; k++) {
    const next = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]], mx = a[0] + b[0], my = a[1] + b[1], l = Math.sqrt(mx * mx + my * my);
      next.push(a, [mx / l, my / l]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts; // nine points, (1,0) round to (0,1)
})();

function elbow() {
  // The bend's centre is at (1.5, -1.5); the ball goes in at the top, at x = 0, and comes out to the right, at y = 0.
  const at = r => ARC.map(([x, y]) => [1.5 - r * x, -1.5 + r * y]);
  const outer = [[-0.56, -2.15], [-0.42, -1.85], ...at(1.92), [1.85, 0.42], [2.15, 0.56]];
  const inner = [[0.56, -2.15], [0.42, -1.85], ...at(1.08), [1.85, -0.42], [2.15, -0.56]];
  return [...poly(outer, 0.07, 'pipe', false), ...poly(inner, 0.07, 'pipe', false)];
}
const magnet = () => {
  const bend = [...ARC.map(([x, y]) => [-0.7 * x, 0.45 - 0.7 * y]), ...ARC.map(([x, y]) => [0.7 * y, 0.45 - 0.7 * x]).slice(1)];
  return poly([[-0.7, 1.45], ...bend, [0.7, 1.45]], 0.24, 'iron', false);
};

// turn: how many ring steps one tap swings it (0: it only hangs one way). flip: it has two different sides.
export const TOOLS = {
  wrench: { turn: 1, flip: false, shape: t => [[-0.45, 0, WRENCH_LEN[t.s ?? 1] - 0.3, 0, 0.28, 'steel']] },
  saw: {
    turn: 1, flip: true,
    // Handle at the first hook, blade running out past the second. The back is smooth; the other edge has teeth.
    shape: () => [
      [-0.62, -0.30, 5.05, -0.30, 0.1, 'blade'],
      [5.05, -0.30, 5.05, 0.12, 0.1, 'blade'],
      [5.05, 0.12, 0.75, 0.78, 0.1, 'teeth'],
      [0.75, 0.78, -0.5, 0.78, 0.1, 'wood'],
      [-0.5, 0.78, -0.62, -0.30, 0.1, 'wood'],
    ],
  },
  funnel: {
    turn: 0, flip: false,
    shape: () => [
      [-1.5, -0.95, -0.44, 0.2, 0.07, 'tin'], [-0.44, 0.2, -0.44, 0.95, 0.07, 'tin'],
      [1.5, -0.95, 0.44, 0.2, 0.07, 'tin'], [0.44, 0.2, 0.44, 0.95, 0.07, 'tin'],
    ],
  },
  elbow: { turn: 6, flip: true, shape: elbow },
  tape: { turn: 1, flip: false, shape: () => poly([[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]], 0.25, 'tape') },
  magnet: { turn: 0, flip: false, shape: magnet },
  gun: { turn: 1, flip: true, shape: () => [[-0.95, 0, 1.2, 0, 0.4, 'plastic'], [-0.45, 0.35, -0.75, 1.6, 0.27, 'plastic']] },
  hammer: { turn: 1, flip: true, shape: () => [[-0.15, 0, 3.15, 0, 0.13, 'wood'], [3.4, -0.75, 3.4, 0.6, 0.3, 'head']] },
  // These two never go in the drawer: they're already up on the wall.
  plate: { turn: 0, flip: false, shape: () => poly([[-1.4, -0.65], [1.4, -0.65], [1.4, 0.65], [-1.4, 0.65]], 0.1, 'plate') },
  shelf: { turn: 0, flip: false, shape: t => [[-(t.w ?? 1.5), 0, t.w ?? 1.5, 0, 0.14, 'pine']] },
};
export const MAGNET = { y: 1.55, reach: 3.6, pull: 46 };
export const BLOW = { x: 1.6, reach: 5, wide: 0.62, spread: 0.13, push: 78 };
const HAMMER = { len: 3.1, inertia: 9, damp: 0.25 };

const shapes = new Map();
function shapeOf(t) {
  const key = t.k + (t.s ?? '') + '/' + (t.w ?? '');
  let s = shapes.get(key);
  if (!s) shapes.set(key, s = TOOLS[t.k].shape(t));
  return s;
}

// The direction a tool points, as a unit vector.
export function heading(t) {
  const [x, y] = RING[TOOLS[t.k].turn ? (t.r ?? 0) : 0], l = Math.sqrt(x * x + y * y);
  return [x / l, y / l];
}

// A tool on the board is { k: kind, c: column, row, r: ring step, f: 1 if flipped, s: wrench size, w: shelf half-width }.
// Its pieces in board coordinates.
export function pieces(t, dir = heading(t)) {
  const [ux, uy] = dir, m = t.f ? -1 : 1, px = t.c + 0.5, py = t.row + 0.5;
  return shapeOf(t).map(([ax, ay, bx, by, r, mat]) => [
    px + ax * ux - ay * m * uy, py + ax * uy + ay * m * ux,
    px + bx * ux - by * m * uy, py + bx * uy + by * m * ux, r, mat]);
}
export const canPieces = can => {
  const { half, h } = CAN;
  return [
    [can.x - half, can.y - h, can.x - half + 0.03, can.y - 0.1, 0.06, 'can'],
    [can.x + half, can.y - h, can.x + half - 0.03, can.y - 0.1, 0.06, 'can'],
    [can.x - half, can.y - 0.1, can.x + half, can.y - 0.1, 0.06, 'can'],
  ];
};

// ---- Does it fit? ----------------------------------------------------------------------------------------------

function gap2(a, b) { // squared distance between two line pieces
  const cross = (ox, oy, px, py, qx, qy) => (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
  const d1 = cross(b[0], b[1], b[2], b[3], a[0], a[1]), d2 = cross(b[0], b[1], b[2], b[3], a[2], a[3]);
  const d3 = cross(a[0], a[1], a[2], a[3], b[0], b[1]), d4 = cross(a[0], a[1], a[2], a[3], b[2], b[3]);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  const pt = (x, y, s) => {
    const vx = s[2] - s[0], vy = s[3] - s[1], l = vx * vx + vy * vy;
    let t = l ? ((x - s[0]) * vx + (y - s[1]) * vy) / l : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - s[0] - t * vx, dy = y - s[1] - t * vy;
    return dx * dx + dy * dy;
  };
  return Math.min(pt(a[0], a[1], b), pt(a[2], a[3], b), pt(b[0], b[1], a), pt(b[2], b[3], a));
}
const touching = (as, bs, slack) => as.some(a => bs.some(b => { const s = a[4] + b[4] - slack; return s > 0 && gap2(a, b) < s * s; }));
// Solid outlines are only edges, so something small could sit inside a big one: check the hub against closed shapes too.
const boxes = { saw: [-0.6, -0.3, 5, 0.7], tape: [-0.6, -0.6, 0.6, 0.6], plate: [-1.4, -0.65, 1.4, 0.65] };
function swallows(t, x, y) {
  const b = boxes[t.k];
  if (!b) return false;
  const [ux, uy] = heading(t), m = t.f ? -1 : 1, dx = x - t.c - 0.5, dy = y - t.row - 0.5;
  const lx = dx * ux + dy * uy, ly = (-dx * uy + dy * ux) * m;
  return lx > b[0] && lx < b[2] && ly > b[1] && ly < b[3];
}

// How far a point is from a tool's solid parts (0 or less: on it). For finding what a finger is on.
export function away(t, x, y) {
  if (swallows(t, x, y)) return -0.1;
  return Math.min(...pieces(t).map(s => Math.sqrt(gap2(s, [x, y, x, y])) - s[4]));
}

// Why a tool can't go where it is, or '' if it can.
export function misfit(t, others, can) {
  const spec = TOOLS[t.k];
  if (t.c < 0 || t.c >= COLS || t.row < 0 || t.row >= ROWS) return 'off';
  if (spec.turn === 1 && t.k !== 'tape' && t.k !== 'gun') {
    const [dx, dy] = RING[t.r ?? 0], c = t.c + dx, r = t.row + dy;
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return 'hook';
  }
  const mine = pieces(t);
  for (const [ax, ay, bx, by, r] of mine) {
    if (Math.min(ax, bx) - r < -0.12 || Math.max(ax, bx) + r > W + 0.12) return 'off';
    if (Math.min(ay, by) - r < 0.05 || Math.max(ay, by) + r > BENCH) return 'off';
  }
  if (can && touching(mine, canPieces(can), 0.02)) return 'can';
  if (can && t.c + 0.5 > can.x - CAN.half && t.c + 0.5 < can.x + CAN.half && t.row + 0.5 > can.y - CAN.h && t.row + 0.5 < can.y) return 'can';
  for (const o of others) {
    if (o === t) continue;
    const theirs = pieces(o);
    if (touching(mine, theirs, 0.04)) return 'tool';
    if (swallows(o, mine[0][0], mine[0][1]) || swallows(t, theirs[0][0], theirs[0][1])) return 'tool';
  }
  return '';
}

// ---- The run ---------------------------------------------------------------------------------------------------

// tools: what's on the board. can: { x, y } (middle of its base). washers: [[x, y], …].
// onHit(kind, index, surface, speed, ball) is called for every knock worth hearing. maxT: how long a ball may take.
export class World {
  constructor({ tools = [], can = null, washers = [], onHit = null, maxT = MAX_T }) {
    this.t = 0;
    this.tools = tools;
    this.can = can;
    this.washers = washers;
    this.onHit = onHit;
    this.maxT = maxT;
    this.balls = [];
    this.magnets = [];
    this.guns = [];
    this.hammers = [];
    this.groups = []; // { i, segs, cx, cy, rr } for a quick "nowhere near it"
    tools.forEach((t, i) => {
      if (t.k === 'hammer') {
        const [x, y] = heading(t);
        // Stood straight up it would balance for ever, so it starts to topple: one way, or the other if it's flipped.
        const m = t.f ? -1 : 1, w = x === 0 && y < 0 ? 0.35 * m : 0;
        this.hammers.push({ i, t, px: t.c + 0.5, py: t.row + 0.5, x, y, w, m, segs: shapeOf(t) });
        return;
      }
      if (t.k === 'magnet') this.magnets.push({ x: t.c + 0.5, y: t.row + 0.5 + MAGNET.y });
      if (t.k === 'gun') { const [x, y] = heading(t); this.guns.push({ i, x, y, px: t.c + 0.5 + x * BLOW.x, py: t.row + 0.5 + y * BLOW.x }); }
      this.group(i, t.k, pieces(t));
    });
    if (can) this.group(-1, 'can', canPieces(can));
  }

  group(i, k, segs) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [ax, ay, bx, by, r] of segs) {
      x0 = Math.min(x0, ax - r, bx - r); x1 = Math.max(x1, ax + r, bx + r);
      y0 = Math.min(y0, ay - r, by - r); y1 = Math.max(y1, ay + r, by + r);
    }
    this.groups.push({ i, k, segs: segs.map(s => [...s.slice(0, 5), MAT[s[5]], s[5]]), x0: x0 - R - 0.1, y0: y0 - R - 0.1, x1: x1 + R + 0.1, y1: y1 + R + 0.1 });
  }

  drop(x, y = START_Y) {
    const b = { x, y, vx: 0, vy: 0, w: 0, a: 0, state: 'fall', rest: 0, born: this.t, got: 0, hits: 0, near: -1, blown: 0 };
    this.balls.push(b);
    return b;
  }

  step() {
    this.t += DT;
    for (const h of this.hammers) {
      h.w += (G / HAMMER.len) * h.x * DT;
      h.w -= h.w * HAMMER.damp * DT;
      const d = h.w * DT, nx = h.x - h.y * d, ny = h.y + h.x * d, l = Math.sqrt(nx * nx + ny * ny);
      h.x = nx / l; h.y = ny / l;
    }
    for (const b of this.balls) if (b.state !== 'out') this.move(b);
    if (this.balls.length > 1) this.jostle();
  }

  move(b) {
    let ax = 0, ay = G;
    b.near = -1;
    // Once it's in the can it stays there, however near a magnet hangs.
    if (b.state !== 'can') for (let i = 0; i < this.magnets.length; i++) {
      const m = this.magnets[i], dx = m.x - b.x, dy = m.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < MAGNET.reach && d > 0.05) {
        const p = MAGNET.pull * (1 - d / MAGNET.reach) / d;
        ax += dx * p; ay += dy * p;
        b.near = d;
      }
    }
    b.blown = 0;
    if (b.state !== 'can') for (const g of this.guns) {
      const dx = b.x - g.px, dy = b.y - g.py, along = dx * g.x + dy * g.y, off = dy * g.x - dx * g.y;
      const wide = BLOW.wide + BLOW.spread * along;
      if (along > -0.3 && along < BLOW.reach && off < wide && off > -wide) {
        const p = BLOW.push * (1 - along / BLOW.reach);
        ax += g.x * p; ay += g.y * p;
        b.blown = 1;
      }
    }
    b.vx += ax * DT; b.vy += ay * DT;
    const air = 1 - 0.03 * DT;
    b.vx *= air; b.vy *= air;
    b.x += b.vx * DT; b.y += b.vy * DT;
    b.a += b.w * DT;

    // The frame, the bench, then everything else, deepest first.
    if (b.x < R) this.bounce(b, 1, 0, R - b.x, MAT.pine, 'frame', -2, 'pine');
    else if (b.x > W - R) this.bounce(b, -1, 0, b.x - W + R, MAT.pine, 'frame', -2, 'pine');
    if (b.y < TOP + R) this.bounce(b, 0, 1, TOP + R - b.y, MAT.pine, 'frame', -2, 'pine');
    if (b.y > BENCH - R) {
      this.bounce(b, 0, -1, b.y - BENCH + R, MAT.pine, 'bench', -3, 'pine');
      if (b.state === 'fall') { b.state = 'bench'; b.end = this.t; }
    }
    for (let pass = 0; pass < 3; pass++) {
      let deep = 0.00001, hit = null, hs = null, nx = 0, ny = 0;
      for (const g of this.groups) {
        if (b.x < g.x0 || b.x > g.x1 || b.y < g.y0 || b.y > g.y1) continue;
        for (const s of g.segs) {
          const vx = s[2] - s[0], vy = s[3] - s[1], l = vx * vx + vy * vy;
          let t = l > 0 ? ((b.x - s[0]) * vx + (b.y - s[1]) * vy) / l : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = b.x - s[0] - t * vx, dy = b.y - s[1] - t * vy, d2 = dx * dx + dy * dy, reach = R + s[4];
          if (d2 >= reach * reach || d2 === 0) continue;
          const d = Math.sqrt(d2);
          if (reach - d > deep) { deep = reach - d; hit = g; hs = s; nx = dx / d; ny = dy / d; }
        }
      }
      if (!hit) break;
      this.bounce(b, nx, ny, deep, hs[5], hit.k, hit.i, hs[6]);
    }
    for (const h of this.hammers) this.whack(b, h);

    for (let i = 0; i < this.washers.length; i++) {
      if (b.got & (1 << i)) continue;
      const dx = b.x - this.washers[i][0], dy = b.y - this.washers[i][1], reach = R + WASHER;
      if (dx * dx + dy * dy < reach * reach) { b.got |= 1 << i; this.onHit?.('washer', i, 'washer', 8, b); }
    }
    const can = this.can;
    if (can && b.state === 'fall' && b.y > can.y - CAN.h + 0.35 && b.y < can.y && b.x > can.x - CAN.half && b.x < can.x + CAN.half) {
      b.state = 'can'; b.end = this.t;
      this.onHit?.('in', -1, 'can', 10, b);
    }
    // Sitting still somewhere it shouldn't be.
    if (b.state === 'fall') {
      if (b.vx * b.vx + b.vy * b.vy < 0.12) b.rest += DT; else b.rest = 0;
      // It can tremble in a magnet's grip or on the hot air for ever, so also ask whether it's getting anywhere.
      // Everywhere it's been in the last second and a half has to fit in a small box: a ball that only happens to be
      // passing the same spot again is still going.
      b.x0 = Math.min(b.x0 ?? b.x, b.x); b.x1 = Math.max(b.x1 ?? b.x, b.x); b.y0 = Math.min(b.y0 ?? b.y, b.y); b.y1 = Math.max(b.y1 ?? b.y, b.y);
      if ((b.count = (b.count ?? 0) + 1) % 360 === 0) {
        if (b.x1 - b.x0 < 0.3 && b.y1 - b.y0 < 0.3) b.rest = 9;
        b.x0 = b.x1 = b.x; b.y0 = b.y1 = b.y;
      }
      if (b.rest > 0.9 || this.t - b.born > this.maxT) { b.state = 'stuck'; b.end = this.t; }
    }
  }

  // The ball against something that doesn't move, along n (pointing at the ball).
  bounce(b, nx, ny, depth, mat, kind, i, surf) {
    b.x += nx * depth; b.y += ny * depth;
    const vn = b.vx * nx + b.vy * ny;
    if (vn >= 0) return;
    const speed = -vn;
    let out = speed > 0.9 ? speed * mat.e : 0;
    if (mat.kick && speed > 0.5 && out < mat.kick) out = mat.kick;
    const jn = speed + out;
    b.vx += nx * jn; b.vy += ny * jn;
    // Grip: turn sliding into rolling, as far as the grip goes. A solid ball: 1 + 1/0.4 = 3.5.
    const tx = -ny, ty = nx, slide = b.vx * tx + b.vy * ty + b.w * -R;
    let jt = -slide / 3.5;
    const most = mat.mu * jn;
    jt = jt > most ? most : jt < -most ? -most : jt;
    b.vx += tx * jt; b.vy += ty * jt;
    b.w -= jt / (0.4 * R);
    if (mat.drag) {
      const along = b.vx * tx + b.vy * ty, lose = along * mat.drag * DT;
      b.vx -= tx * lose; b.vy -= ty * lose;
    }
    b.hits |= i >= 0 ? 1 << i : 0;
    if (this.onHit) this.onHit(kind, i, surf, speed, b);
  }

  // The ball against a swinging hammer: both of them feel it.
  whack(b, h) {
    const dx0 = b.x - h.px, dy0 = b.y - h.py;
    if (dx0 * dx0 + dy0 * dy0 > 20) return;
    for (const s of h.segs) {
      const ax = h.px + s[0] * h.x - s[1] * h.m * h.y, ay = h.py + s[0] * h.y + s[1] * h.m * h.x;
      const bx = h.px + s[2] * h.x - s[3] * h.m * h.y, by = h.py + s[2] * h.y + s[3] * h.m * h.x;
      const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy;
      let t = ((b.x - ax) * vx + (b.y - ay) * vy) / l;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = b.x - ax - t * vx, dy = b.y - ay - t * vy, d2 = dx * dx + dy * dy, reach = R + s[4];
      if (d2 >= reach * reach || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, mat = MAT[s[5]];
      b.x += nx * (reach - d); b.y += ny * (reach - d);
      const rx = b.x - nx * R - h.px, ry = b.y - ny * R - h.py, arm = rx * ny - ry * nx;
      const vn = (b.vx + h.w * ry) * nx + (b.vy - h.w * rx) * ny;
      if (vn >= 0) continue;
      const jn = -(1 + (vn < -0.9 ? mat.e : 0)) * vn / (1 + arm * arm / HAMMER.inertia);
      b.vx += nx * jn; b.vy += ny * jn;
      h.w -= jn * arm / HAMMER.inertia;
      b.hits |= 1 << h.i;
      this.onHit?.('hammer', h.i, s[5], -vn, b);
    }
  }

  // Free hang can have several balls going at once.
  jostle() {
    const n = this.balls.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = this.balls[i], b = this.balls[j];
      if (a.state !== 'fall' || b.state !== 'fall') continue; // one that has landed is on its way out: nothing stands on it
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 >= 4 * R * R || d2 === 0) continue;
      const d = Math.sqrt(d2), push = (2 * R - d) / 2;
      let nx = dx / d, ny = dy / d;
      // They all leave the tin at the same place, so one can land dead on top of another and stay there, a pole of
      // them right up to the tin. Real ones never line up that well.
      if (nx > -0.06 && nx < 0.06) { nx = j % 2 ? 0.06 : -0.06; const l = Math.sqrt(nx * nx + ny * ny); nx /= l; ny /= l; }
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (vn >= 0) continue;
      const jn = -0.95 * vn;
      a.vx -= nx * jn; a.vy -= ny * jn; b.vx += nx * jn; b.vy += ny * jn;
      this.onHit?.('ball', -4, 'steel', -vn, b);
    }
  }
}

// Runs one drop to its end. path: also keep where the ball went, every `every` steps.
export function run(board, tools, { path = false, every = 4 } = {}) {
  const world = new World({ tools: [...(board.fixed ?? []), ...tools], can: board.can, washers: board.washers });
  const b = world.drop(board.drop);
  const trail = path ? [[b.x, b.y]] : null;
  for (let n = 1; b.state === 'fall'; n++) {
    world.step();
    if (path && n % every === 0) trail.push([b.x, b.y, b.vx, b.vy]);
  }
  return { state: b.state, got: b.got, hits: b.hits, t: world.t, x: b.x, y: b.y, vx: b.vx, vy: b.vy, trail };
}
