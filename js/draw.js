// Everything on the wall. Works in the physics' units (one peg hole apart), scaled to the canvas.
import { W, BENCH, COLS, ROWS, R, START_Y, CAN, BLOW, WRENCH_LEN, TOOLS, heading, pieces, RING } from './sim.js';

export const VIEW = { x: -0.42, y: -1.3, w: W + 0.84, h: BENCH + 1.3 + 0.62 };
const TAU = Math.PI * 2;
// The lines that go round a tool: colour, width, and whether it's broken. Where one won't go the line is red with dark under
// it, and broken, so it doesn't take red to see it.
const CHALK = ['#f7f2df', 0.075, false], WRONG = [['#3a0a04', 0.17, true], ['#ff5a3c', 0.1, true]];
export const PICKED = ['#ffd35c', 0.07, false];
const INK = '#1d3431';

// ---- Tool art, each in its own frame (see TOOLS in sim.js for where the solid parts are) ---------------------------

// A box with round corners: one size, or four going clockwise from the top left. Not with roundRect, which iPhones that stop
// at iOS 15 haven't got.
const rr = (c, x, y, w, h, r) => {
  const [a, b, d, e] = Array.isArray(r) ? r : [r, r, r, r];
  c.beginPath(); c.moveTo(x + a, y); c.arcTo(x + w, y, x + w, y + h, b); c.arcTo(x + w, y + h, x, y + h, d); c.arcTo(x, y + h, x, y, e); c.arcTo(x, y, x + w, y, a); c.closePath();
};
const lin = (c, x0, y0, x1, y1, ...stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
const chrome = (c, y0, y1) => lin(c, 0, y0, 0, y1, '#fbfdfd', '#dfe6e8', '#aeb9bd', '#8b989d', '#c7d0d3');
const edge = (c, w = 0.035, col = 'rgba(28,40,42,.65)') => { c.lineWidth = w; c.strokeStyle = col; c.stroke(); };

// Lettering on a tool that's been flipped over still reads the right way round.
const words = (c, t, x, y, draw) => { c.save(); c.translate(x, y); if (t.f) c.scale(1, -1); draw(); c.restore(); };

const ART = {
  wrench(c, t) {
    const L = WRENCH_LEN[t.s ?? 1], j = L - 0.5;
    c.beginPath(); // shaft
    c.moveTo(0.2, -0.23); c.lineTo(j - 0.3, -0.21); c.lineTo(j - 0.3, 0.21); c.lineTo(0.2, 0.23); c.closePath();
    c.fillStyle = chrome(c, -0.2, 0.2); c.fill(); edge(c);
    c.beginPath(); // box end, with its twelve-point hole
    c.arc(-0.12, 0, 0.39, 0, TAU);
    for (let i = 0; i <= 24; i++) { const a = -i / 24 * TAU, r = i % 2 ? 0.18 : 0.23; c[i ? 'lineTo' : 'moveTo'](-0.12 + Math.cos(a) * r, Math.sin(a) * r); }
    c.fillStyle = chrome(c, -0.42, 0.42); c.fill('evenodd'); edge(c);
    c.save(); c.translate(j, 0); c.rotate(-0.26); c.scale(0.9, 0.86); // open end
    c.beginPath();
    c.moveTo(0.44, -0.21); c.lineTo(-0.02, -0.21); c.quadraticCurveTo(-0.16, 0, -0.02, 0.21); c.lineTo(0.44, 0.21);
    c.lineTo(0.34, 0.4); c.quadraticCurveTo(-0.05, 0.62, -0.36, 0.3); c.lineTo(-0.48, 0); c.lineTo(-0.36, -0.3); c.quadraticCurveTo(-0.05, -0.62, 0.34, -0.4); c.closePath();
    c.fillStyle = chrome(c, -0.5, 0.5); c.fill(); edge(c); c.restore();
    rr(c, 0.62, -0.075, j - 1.4, 0.15, 0.075); c.fillStyle = 'rgba(60,76,82,.28)'; c.fill();
    c.fillStyle = 'rgba(40,54,58,.8)'; c.font = '700 .17px Barlow, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(['10', '13', '15', '17', '19'][t.s ?? 1], 0.62 + (j - 1.4) / 2, 0.01);
  },
  saw(c, t) {
    c.beginPath(); // blade
    c.moveTo(0.3, -0.4); c.lineTo(5.02, -0.4); c.quadraticCurveTo(5.15, -0.4, 5.15, -0.28); c.lineTo(5.15, 0.18);
    const n = 28;
    for (let i = 0; i < n; i++) {
      const x = 5.15 - (i + 1) * 4.4 / n, y = 0.18 + (i + 1) * 0.68 / n;
      c.lineTo(x + 0.03, y - 0.13); c.lineTo(x, y);
    }
    c.lineTo(0.3, 0.86); c.closePath();
    c.fillStyle = lin(c, 0, -0.4, 0, 0.9, '#f4f7f7', '#d5dddf', '#b7c2c5', '#dbe2e3'); c.fill(); edge(c);
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 0.05; c.beginPath(); c.moveTo(1, -0.35); c.lineTo(5, -0.35); c.stroke();
    c.fillStyle = 'rgba(52,70,74,.5)'; c.textAlign = 'left'; c.textBaseline = 'middle';
    words(c, t, 1.16, 0.12, () => { c.font = '.21px "Dela Gothic One", sans-serif'; c.fillText('HANG TIME', 0, -0.09); c.font = '600 .15px Barlow, sans-serif'; c.fillText('8 POINT', 0.02, 0.13); }); // and ends before the nearest place for the second hook
    c.beginPath(); // handle
    c.moveTo(-0.5, -0.4); c.lineTo(0.72, -0.4); c.bezierCurveTo(0.95, -0.28, 0.72, -0.05, 0.86, 0.12); c.bezierCurveTo(1.12, 0.34, 1.02, 0.62, 0.8, 0.88);
    c.lineTo(-0.42, 0.88); c.bezierCurveTo(-0.62, 0.84, -0.56, 0.62, -0.5, 0.5); c.bezierCurveTo(-0.72, 0.2, -0.78, -0.1, -0.7, -0.26); c.quadraticCurveTo(-0.66, -0.4, -0.5, -0.4); c.closePath();
    c.moveTo(-0.28, 0.02); c.bezierCurveTo(-0.34, 0.24, -0.26, 0.5, -0.06, 0.56); c.lineTo(0.12, 0.54); c.bezierCurveTo(0.34, 0.42, 0.24, 0.06, 0.08, -0.06); c.bezierCurveTo(-0.06, -0.14, -0.24, -0.1, -0.28, 0.02); c.closePath();
    c.fillStyle = lin(c, -0.6, -0.4, 0.6, 0.9, '#d49a5b', '#b0713a', '#8c5427'); c.fill('evenodd'); edge(c, 0.04, 'rgba(60,30,10,.75)');
    for (const [x, y] of [[0.5, -0.2], [0.62, 0.32], [0.55, 0.66]]) { c.beginPath(); c.arc(x, y, 0.085, 0, TAU); c.fillStyle = '#e8c56a'; c.fill(); edge(c, 0.02); }
  },
  funnel(c) {
    c.beginPath(); c.moveTo(-1.57, -0.95); c.lineTo(1.57, -0.95); c.lineTo(0.51, 0.22); c.lineTo(0.51, 0.98); c.lineTo(-0.51, 0.98); c.lineTo(-0.51, 0.22); c.closePath();
    c.fillStyle = lin(c, -1.5, 0, 1.5, 0, '#7b888b', '#5d6a6e', '#6d7a7e', '#566367'); c.fill();
    c.strokeStyle = '#d9e0e1'; c.lineJoin = c.lineCap = 'round'; c.lineWidth = 0.15;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 1.5, -0.95); c.lineTo(s * 0.44, 0.2); c.lineTo(s * 0.44, 0.93); c.stroke(); }
    c.strokeStyle = 'rgba(28,40,42,.55)'; c.lineWidth = 0.03;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 1.58, -0.93); c.lineTo(s * 0.52, 0.22); c.lineTo(s * 0.52, 0.98); c.stroke(); }
    c.beginPath(); c.ellipse(0, -0.95, 1.55, 0.12, 0, 0, TAU); c.strokeStyle = '#eef2f2'; c.lineWidth = 0.07; c.stroke();
    c.beginPath(); c.ellipse(0, 0.2, 0.46, 0.06, 0, 0, Math.PI); c.strokeStyle = 'rgba(238,242,242,.5)'; c.lineWidth = 0.04; c.stroke();
  },
  elbow(c, t) {
    const mid = 1.5, tube = (a, b) => { c.beginPath(); c.moveTo(1.5 - b, -1.85); c.arc(1.5, -1.5, b, Math.PI, Math.PI / 2, true); c.lineTo(1.85, -1.5 + b); c.lineTo(1.85, -1.5 + a); c.arc(1.5, -1.5, a, Math.PI / 2, Math.PI); c.lineTo(1.5 - a, -1.85); c.closePath(); };
    // It hangs by a strap: the hook is just outside the bend.
    c.save(); c.rotate(-Math.PI / 4); rr(c, -0.17, -0.17, 0.75, 0.34, 0.17); c.fillStyle = chrome(c, -0.17, 0.17); c.fill(); edge(c, 0.03); c.restore();
    tube(mid - 0.42, mid + 0.42); c.fillStyle = '#8f9c98'; c.fill();
    c.save(); tube(mid - 0.42, mid + 0.42); c.clip(); c.strokeStyle = 'rgba(30,50,48,.28)'; c.lineWidth = 0.3; c.beginPath(); c.moveTo(0.3, -2.1); c.arc(1.5, -1.5, 1.2, Math.PI, Math.PI / 2, true); c.lineTo(2.1, -0.3); c.stroke(); c.restore();
    c.lineCap = 'round'; c.lineJoin = 'round';
    const walls = () => { for (const [r, s] of [[1.92, 1], [1.08, -1]]) { c.beginPath(); c.moveTo(1.5 - r - s * 0.13, -2.13); c.lineTo(1.5 - r, -1.82); c.lineTo(1.5 - r, -1.5); c.arc(1.5, -1.5, r, Math.PI, Math.PI / 2, true); c.lineTo(1.82, -1.5 + r); c.lineTo(2.13, -1.5 + r + s * 0.13); c.stroke(); } };
    c.lineWidth = 0.2; c.strokeStyle = 'rgba(28,40,42,.6)'; walls();
    c.lineWidth = 0.15; c.strokeStyle = '#f6f5ee'; walls();
    c.save(); c.translate(0.42, -0.42); c.rotate(Math.PI / 4); if (t.f) c.scale(1, -1); c.fillStyle = 'rgba(28,48,46,.45)'; c.font = '700 .2px Barlow, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PVC 1½', 0, 0); c.restore();
  },
  tape(c) {
    rr(c, 0.5, 0.62, 0.62, 0.13, 0.03); c.fillStyle = '#e9d36b'; c.fill(); edge(c, 0.025); // the end of the tape
    rr(c, 1.06, 0.6, 0.07, 0.3, 0.02); c.fillStyle = '#cfd7d9'; c.fill(); edge(c, 0.02);
    rr(c, -0.85, -0.85, 1.7, 1.7, 0.27); c.fillStyle = '#26292a'; c.fill(); edge(c, 0.03);
    rr(c, -0.7, -0.7, 1.4, 1.4, 0.2); c.fillStyle = lin(c, -0.7, -0.7, 0.7, 0.7, '#ffd35c', '#f2b01e', '#d48f0c'); c.fill();
    c.beginPath(); c.arc(0, 0, 0.5, 0, TAU); c.fillStyle = '#26292a'; c.fill();
    c.beginPath(); c.arc(0, 0, 0.42, 0, TAU); c.strokeStyle = '#ffd35c'; c.lineWidth = 0.035; c.stroke();
    c.fillStyle = '#ffd35c'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '.28px "Dela Gothic One", sans-serif'; c.fillText('25', 0, -0.2); c.font = '700 .13px Barlow, sans-serif'; c.fillText('FEET', 0, 0.27); // above and below its hook
  },
  magnet(c) {
    const u = (a, b) => { c.beginPath(); c.moveTo(-b, 1.69); c.lineTo(-b, 0.45); c.arc(0, 0.45, b, Math.PI, 0); c.lineTo(b, 1.69); c.lineTo(a, 1.69); c.lineTo(a, 0.45); c.arc(0, 0.45, a, 0, Math.PI, true); c.lineTo(-a, 1.69); c.closePath(); };
    u(0.46, 0.94); c.fillStyle = lin(c, -0.9, 0, 0.9, 0.4, '#e5533d', '#c9301f', '#a92417'); c.fill();
    c.save(); u(0.46, 0.94); c.clip(); c.fillStyle = lin(c, -0.94, 0, 0.94, 0, '#f4f7f7', '#c2ccce', '#eef2f2', '#a9b4b7'); c.fillRect(-1, 1.2, 2, 0.6); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(-1, 1.17, 2, 0.04); c.restore();
    u(0.46, 0.94); edge(c, 0.035, 'rgba(50,10,6,.7)');
    c.beginPath(); c.arc(0, 0.45, 0.8, Math.PI * 1.08, Math.PI * 1.55); c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 0.09; c.lineCap = 'round'; c.stroke();
  },
  gun(c, t) {
    c.beginPath(); c.moveTo(-0.72, 0.2); c.lineTo(-0.16, 0.2); c.lineTo(-0.46, 1.78); c.quadraticCurveTo(-0.5, 1.9, -0.64, 1.88); c.lineTo(-0.96, 1.82); c.quadraticCurveTo(-1.08, 1.8, -1.05, 1.66); c.closePath();
    c.fillStyle = lin(c, -1, 0, -0.2, 0, '#2c3133', '#474e51', '#2a2f31'); c.fill(); edge(c);
    c.beginPath(); c.moveTo(-0.2, 0.38); c.quadraticCurveTo(0.02, 0.6, -0.24, 0.86); c.strokeStyle = '#1d2122'; c.lineWidth = 0.1; c.lineCap = 'round'; c.stroke();
    rr(c, 0.86, -0.29, 0.76, 0.58, 0.05); c.fillStyle = chrome(c, -0.3, 0.3); c.fill(); edge(c);
    rr(c, -1.35, -0.42, 2.3, 0.84, 0.3); c.fillStyle = lin(c, 0, -0.42, 0, 0.42, '#f58a3c', '#e06a1b', '#b64e0e'); c.fill(); edge(c, 0.035, 'rgba(70,28,4,.7)');
    c.fillStyle = 'rgba(60,24,4,.55)'; for (let i = 0; i < 4; i++) { rr(c, -1.12 + i * 0.13, -0.2, 0.06, 0.4, 0.03); c.fill(); }
    c.fillStyle = '#fff3e2'; c.font = '.22px "Dela Gothic One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; words(c, t, 0.46, 0, () => c.fillText('HOT', 0, 0.01));
  },
  hammer(c) {
    c.beginPath(); c.moveTo(-0.28, -0.16); c.bezierCurveTo(0.4, -0.22, 0.9, -0.12, 1.4, -0.12); c.lineTo(3.3, -0.14); c.lineTo(3.3, 0.14); c.lineTo(1.4, 0.12); c.bezierCurveTo(0.9, 0.12, 0.4, 0.22, -0.28, 0.16); c.quadraticCurveTo(-0.36, 0, -0.28, -0.16); c.closePath();
    c.fillStyle = lin(c, 0, -0.18, 0, 0.18, '#e3b273', '#c98d4b', '#9c6530'); c.fill(); edge(c, 0.03, 'rgba(60,30,10,.7)');
    c.beginPath(); c.arc(0, 0, 0.06, 0, TAU); c.fillStyle = INK; c.fill();
    c.beginPath(); // head: claw up, face down
    c.moveTo(3.14, -0.2); c.bezierCurveTo(3.12, -0.6, 3.2, -0.88, 3.5, -1.06); c.bezierCurveTo(3.62, -0.96, 3.6, -0.7, 3.66, -0.2); c.lineTo(3.66, 0.2); c.lineTo(3.6, 0.42); c.lineTo(3.72, 0.52); c.lineTo(3.72, 0.84); c.quadraticCurveTo(3.4, 0.94, 3.08, 0.84); c.lineTo(3.08, 0.52); c.lineTo(3.2, 0.42); c.lineTo(3.14, 0.2); c.closePath();
    c.fillStyle = lin(c, 3.08, 0, 3.72, 0, '#eef2f3', '#aab5b9', '#76848a', '#b9c4c7'); c.fill(); edge(c);
    c.beginPath(); c.moveTo(3.4, -0.98); c.quadraticCurveTo(3.36, -0.6, 3.4, -0.36); c.strokeStyle = 'rgba(28,40,42,.6)'; c.lineWidth = 0.05; c.stroke();
  },
  plate(c, t) {
    const [text, bg, ink] = [['HNG TYM', '#f3efe0', '#1f3f7a'], ['1 SPARE', '#f5c33b', '#25282a'], ['O LOST', '#e8ecea', '#a32a20'], ['XTRA 1', '#2f5d8f', '#f6f0dc']][(t.c * 7 + t.row * 3) % 4];
    rr(c, -1.5, -0.75, 3, 1.5, 0.16); c.fillStyle = bg; c.fill(); edge(c, 0.04);
    rr(c, -1.4, -0.65, 2.8, 1.3, 0.1); edge(c, 0.045, ink);
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 .19px Barlow, sans-serif'; c.fillText('JUNK DRAWER STATE', 0, -0.44);
    c.font = '.56px "Dela Gothic One", sans-serif'; c.fillText(text, 0, 0.1, 2.5);
    for (const x of [-1, 1]) { c.beginPath(); c.arc(x, 0.52, 0.06, 0, TAU); c.fillStyle = '#c9d1d3'; c.fill(); edge(c, 0.02); }
  },
  shelf(c, t) {
    const w = t.w ?? 1.5;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * (w - 0.35), 0.1); c.lineTo(s * (w - 0.35), 0.85); c.moveTo(s * (w - 0.35), 0.75); c.lineTo(s * (w - 0.95), 0.14); c.strokeStyle = '#3a4346'; c.lineWidth = 0.12; c.lineCap = 'round'; c.stroke(); }
    rr(c, -w - 0.12, -0.14, w * 2 + 0.24, 0.28, 0.03); c.fillStyle = lin(c, 0, -0.14, 0, 0.14, '#ecc68c', '#d3a263', '#b07f43'); c.fill(); edge(c, 0.03, 'rgba(70,40,12,.6)');
  },
};
// Room each picture needs around its first hook, in units: left, top, right, bottom.
const BOX = {
  wrench: [-0.8, -0.8, 5.3, 0.8], saw: [-0.95, -0.6, 5.4, 1.1], funnel: [-1.8, -1.3, 1.8, 1.2], elbow: [-0.9, -2.45, 2.45, 0.9], tape: [-1.05, -1.05, 1.35, 1.1],
  magnet: [-1.15, -0.7, 1.15, 1.9], gun: [-1.6, -0.65, 1.85, 2.1], hammer: [-0.55, -1.3, 4, 1.15], plate: [-1.7, -0.95, 1.7, 0.95], shelf: [-4.4, -0.35, 4.4, 1.1],
};
// Where a finger should hold each one: about its middle.
export const MIDDLE = { wrench: [1.5, 0], saw: [2.2, 0.2], funnel: [0, 0], elbow: [0.6, -0.8], tape: [0, 0], magnet: [0, 0.6], gun: [0, 0.4], hammer: [2, 0], plate: [0, 0], shelf: [0, 0] };

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

export class Painter {
  constructor(canvas) { this.cv = canvas; this.c = canvas.getContext('2d'); this.sprites = new Map(); this.k = 0; }

  // Fits the view into w x h CSS pixels, and answers the size used.
  resize(w, h, dpr = Math.min(3, window.devicePixelRatio || 1)) {
    const cell = Math.max(6, Math.min(w / VIEW.w, h / VIEW.h)), k = cell * dpr;
    this.cell = cell;
    const cw = Math.round(VIEW.w * k), ch = Math.round(VIEW.h * k);
    if (this.cv.width !== cw || this.cv.height !== ch || k !== this.k) {
      this.cv.width = cw; this.cv.height = ch; this.k = k; this.sprites.clear(); this.wall = null;
    }
    this.cv.style.width = VIEW.w * cell + 'px'; this.cv.style.height = VIEW.h * cell + 'px';
    return [VIEW.w * cell, VIEW.h * cell];
  }
  refresh() { this.sprites.clear(); this.wall = null; } // once the fonts are in
  toBoard(px, py) { return [px / this.cell + VIEW.x, py / this.cell + VIEW.y]; }

  sprite(t, how = 'body') {
    const key = `${how}/${t.k}/${t.s ?? ''}/${t.w ?? ''}/${t.f ? 1 : ''}/${t.k === 'plate' ? (t.c * 7 + t.row * 3) % 4 : ''}`;
    let s = this.sprites.get(key);
    if (s) return s;
    const [x0, y0, x1, y1] = BOX[t.k], cv = mk((x1 - x0) * this.k, (y1 - y0) * this.k), c = cv.getContext('2d');
    if (how === 'body') { c.scale(this.k, this.k); c.translate(-x0, -y0); ART[t.k](c, t); }
    else { // the same shape in one colour: its shadow
      c.drawImage(this.sprite(t).cv, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#0c2623'; c.fillRect(0, 0, cv.width, cv.height);
      const soft = mk(cv.width, cv.height), sc = soft.getContext('2d');
      sc.filter = `blur(${0.09 * this.k}px)`; sc.drawImage(cv, 0, 0);
      s = { cv: soft, x0, y0, w: x1 - x0, h: y1 - y0 };
      this.sprites.set(key, s);
      return s;
    }
    s = { cv, x0, y0, w: x1 - x0, h: y1 - y0 };
    this.sprites.set(key, s);
    return s;
  }

  frame() { this.c.setTransform(this.k, 0, 0, this.k, -VIEW.x * this.k, -VIEW.y * this.k); }

  // The painted board, its frame and the bench: the same every frame, so drawn once.
  background() {
    if (!this.wall) {
      this.wall = mk(this.cv.width, this.cv.height);
      const c = this.wall.getContext('2d');
      c.setTransform(this.k, 0, 0, this.k, -VIEW.x * this.k, -VIEW.y * this.k);
      const top = -1.22;
      rr(c, -0.42, top - 0.08, W + 0.84, BENCH - top + 0.08, 0.12); c.fillStyle = lin(c, 0, top, 0, BENCH, '#dcae6d', '#c48f4e'); c.fill();
      c.fillStyle = lin(c, 0, top, 0, BENCH, '#6fa99f', '#5b978d', '#4b8379'); c.fillRect(0, top + 0.34, W, BENCH - top - 0.34);
      // Roller marks, and light from a lamp up and to the left.
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 46; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '10,50,45'},${0.012 + rnd() * 0.022})`; const w = 0.5 + rnd() * 1.4; c.fillRect(rnd() * W - w / 2, top + 0.34, Math.min(w, W), BENCH + 1); }
      c.save(); c.beginPath(); c.rect(0, top + 0.34, W, BENCH - top - 0.34); c.clip();
      const g = c.createRadialGradient(3.2, 1.5, 0.5, 5, 6, 13); g.addColorStop(0, 'rgba(255,248,214,.30)'); g.addColorStop(0.5, 'rgba(255,248,214,.05)'); g.addColorStop(1, 'rgba(6,34,31,.30)');
      c.fillStyle = g; c.fillRect(0, top, W, BENCH + 2);
      c.fillStyle = 'rgba(8,36,33,.32)'; c.fillRect(0, top + 0.34, W, 0.1); c.fillRect(0, top, 0.09, 20);
      c.restore();
      for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
        const x = col + 0.5, y = row + 0.5;
        c.beginPath(); c.arc(x, y + 0.025, 0.115, 0, TAU); c.fillStyle = 'rgba(214,242,235,.35)'; c.fill();
        c.beginPath(); c.arc(x, y, 0.105, 0, TAU); c.fillStyle = '#173a36'; c.fill();
      }
      // Frame: grain and screws.
      c.strokeStyle = 'rgba(110,66,22,.25)'; c.lineWidth = 0.025;
      for (const x of [-0.32, -0.2, -0.1, W + 0.1, W + 0.22, W + 0.33]) { c.beginPath(); c.moveTo(x, top); c.bezierCurveTo(x + 0.05, 5, x - 0.05, 10, x, BENCH); c.stroke(); }
      for (const [x, y] of [[-0.21, 0.4], [W + 0.21, 0.4], [-0.21, BENCH - 0.8], [W + 0.21, BENCH - 0.8]]) { c.beginPath(); c.arc(x, y, 0.09, 0, TAU); c.fillStyle = '#b9a064'; c.fill(); edge(c, 0.02); c.beginPath(); c.moveTo(x - 0.05, y - 0.05); c.lineTo(x + 0.05, y + 0.05); c.stroke(); }
      // Bench.
      rr(c, -0.42, BENCH, W + 0.84, 0.62, [0.04, 0.04, 0.12, 0.12]); c.fillStyle = lin(c, 0, BENCH, 0, BENCH + 0.62, '#c98a4c', '#9b6330', '#7b4b21'); c.fill();
      c.fillStyle = 'rgba(255,230,180,.5)'; c.fillRect(-0.42, BENCH, W + 0.84, 0.05);
      c.strokeStyle = 'rgba(60,30,8,.28)'; c.lineWidth = 0.03; for (const y of [0.2, 0.32, 0.47]) { c.beginPath(); c.moveTo(-0.4, BENCH + y); c.bezierCurveTo(3, BENCH + y + 0.06, 8, BENCH + y - 0.06, W + 0.4, BENCH + y); c.stroke(); }
      c.fillStyle = 'rgba(8,36,33,.28)'; c.fillRect(0, BENCH - 0.12, W, 0.12);
    }
    this.c.setTransform(1, 0, 0, 1, 0, 0); this.c.drawImage(this.wall, 0, 0);
    this.frame();
  }

  // One tool. dir: which way it points (a hammer swings), jig: how far off that it is just now, in radians, rests: whether
  // it's leaning on its second hook.
  tool(t, { dir = heading(t), jig = 0, x = t.c + 0.5, y = t.row + 0.5, alpha = 1, lift = 0, bad = false, hooks = true, rests = true } = {}) {
    const c = this.c, a = Math.atan2(dir[1], dir[0]) + jig, put = (s, dx, dy) => {
      c.save(); c.translate(x + dx, y + dy); c.rotate(a); if (t.f) c.scale(1, -1); c.drawImage(s.cv, s.x0, s.y0, s.w, s.h); c.restore();
    };
    const [hx, hy] = RING[t.r ?? 0], second = hooks && rests && (t.k === 'saw' || t.k === 'hammer' || (t.k === 'wrench' && hx * hx + hy * hy < (WRENCH_LEN[t.s ?? 1] + 0.1) ** 2)); // the shortest wrench doesn't reach the furthest ones
    if (second && t.k === 'wrench') this.hook(x + hx, y + hy); // its jaw sits over it
    c.globalAlpha = 0.42 * alpha; put(this.sprite(t, 'shadow'), 0.13 + lift, 0.2 + lift * 1.4);
    c.globalAlpha = bad ? 0.6 : alpha; put(this.sprite(t), 0, 0);
    c.globalAlpha = 1;
    if (bad) for (const look of WRONG) this.outline(t, look, { x, y, jig });
    c.globalAlpha = 1;
    if (hooks && t.k !== 'shelf' && t.k !== 'plate') {
      this.hook(x, y);
      if (second && t.k !== 'wrench') this.hook(x + hx, y + hy);
    }
  }
  // The one in somebody's hand goes on a canvas of its own, just big enough, at the wall's scale. Answers where its hook
  // is on there, in CSS pixels.
  inHand(cv, t, bad) {
    const [x0, y0, x1, y1] = BOX[t.k], [ux, uy] = heading(t), m = t.f ? -1 : 1, xs = [], ys = [], wall = this.c, dpr = this.k / this.cell;
    for (const x of [x0, x1]) for (const y of [y0, y1]) { xs.push(x * ux - y * m * uy); ys.push(x * uy + y * m * ux); }
    const left = Math.min(...xs) - 0.3, top = Math.min(...ys) - 0.3; // and more at the other sides, for its shadow
    cv.width = Math.ceil((Math.max(...xs) + 0.7 - left) * this.k); cv.height = Math.ceil((Math.max(...ys) + 0.8 - top) * this.k);
    cv.style.width = cv.width / dpr + 'px'; cv.style.height = cv.height / dpr + 'px';
    this.c = cv.getContext('2d'); this.c.setTransform(this.k, 0, 0, this.k, -left * this.k, -top * this.k);
    this.tool(t, { x: 0, y: 0, lift: 0.14, hooks: false, bad });
    this.c = wall;
    return [-left * this.cell, -top * this.cell];
  }
  hook(x, y) {
    const c = this.c; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, y - 0.02); c.lineTo(x, y + 0.13); c.strokeStyle = 'rgba(12,30,28,.5)'; c.lineWidth = 0.17; c.stroke();
    c.beginPath(); c.moveTo(x, y - 0.03); c.lineTo(x, y + 0.1); c.strokeStyle = '#d9b45a'; c.lineWidth = 0.12; c.stroke();
    c.beginPath(); c.arc(x - 0.015, y - 0.04, 0.03, 0, TAU); c.fillStyle = '#fff2c4'; c.fill();
  }
  // The marker line round a tool's place, like a real shop wall.
  line(t, colour, wide, dashed) {
    const gap = 0.1, key = `line/${t.k}/${t.f ? 1 : ''}/${t.s ?? ''}/${t.w ?? ''}/${colour}/${wide}/${dashed}`;
    let s = this.sprites.get(key);
    if (!s) {
      const body = this.sprite(t), pad = 0.3, w = body.w + pad * 2, h = body.h + pad * 2;
      const cv = mk(w * this.k, h * this.k), c = cv.getContext('2d'), stamp = r => { for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; c.drawImage(body.cv, (pad + Math.cos(a) * r) * this.k, (pad + Math.sin(a) * r) * this.k); } };
      stamp(gap + wide); c.globalCompositeOperation = 'source-in'; c.fillStyle = colour; c.fillRect(0, 0, cv.width, cv.height);
      c.globalCompositeOperation = 'destination-out'; stamp(gap); c.drawImage(body.cv, pad * this.k, pad * this.k);
      if (dashed) { // a checkerboard of it is taken out, turned a little so that no side runs along the squares
        c.scale(this.k, this.k); c.translate(w / 2, h / 2); c.rotate(0.35);
        const n = Math.ceil((w + h) / 2 / 0.3); for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) if ((i + j) % 2 === 0) c.fillRect(i * 0.3, j * 0.3, 0.3, 0.3);
      }
      this.sprites.set(key, s = { cv, x0: body.x0 - pad, y0: body.y0 - pad, w, h });
    }
    return s;
  }
  outline(t, look = CHALK, { x = t.c + 0.5, y = t.row + 0.5, jig = 0 } = {}) {
    const s = this.line(t, ...look), c = this.c, [ux, uy] = heading(t);
    c.save(); c.translate(x, y); c.rotate(Math.atan2(uy, ux) + jig); if (t.f) c.scale(1, -1); c.drawImage(s.cv, s.x0, s.y0, s.w, s.h); c.restore();
  }
  // Everything that dragging a tool like this one needs. Drawn for the first time in the middle of a drag, it held the drag up.
  prepare(t) { this.sprite(t); this.sprite(t, 'shadow'); for (const look of [PICKED, ...WRONG]) this.line(t, ...look); }
  around(x, y, w, h) { rr(this.c, x, y, w, h, 0.16); this.c.strokeStyle = '#ffd35c'; this.c.lineWidth = 0.07; this.c.stroke(); } // the tin or the can, when it's the one the keys move
  taped(t, { dir = heading(t), jig = 0 } = {}) { // a strip of masking tape: this one was here already. It goes where the tool goes
    if (t.k === 'plate' || t.k === 'shelf') return;
    const c = this.c, [ux, uy] = heading(t), round = Math.atan2(ux * dir[1] - uy * dir[0], ux * dir[0] + uy * dir[1]) + jig, m = t.f ? -1 : 1, [mx, my] = t.k === 'elbow' ? [0.42, -0.42] : t.k === 'magnet' ? [0, -0.02] : t.k === 'funnel' ? [0, 0.55] : t.k === 'hammer' ? [1.5, 0] : MIDDLE[t.k];
    c.save(); c.translate(t.c + 0.5, t.row + 0.5); c.rotate(round); c.translate(mx * ux - my * m * uy, mx * uy + my * m * ux); c.rotate(-0.5 + ((t.c * 5 + t.row) % 4) * 0.12);
    c.fillStyle = 'rgba(10,30,28,.25)'; c.fillRect(-0.72, -0.12, 1.5, 0.36);
    c.beginPath(); c.moveTo(-0.75, -0.18); for (let i = 0; i <= 4; i++) c.lineTo(0.75 + (i % 2 ? 0.05 : 0), -0.18 + i * 0.09); for (let i = 4; i >= 0; i--) c.lineTo(-0.75 - (i % 2 ? 0.05 : 0), -0.18 + i * 0.09); c.closePath();
    c.fillStyle = 'rgba(240,224,180,.95)'; c.fill();
    c.fillStyle = '#3d3a30'; c.font = '700 .23px Barlow, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LEAVE IT', 0, 0.015);
    c.restore();
  }
  onBoard() { const c = this.c; c.beginPath(); c.rect(0, -0.88, W, BENCH + 0.88); c.clip(); } // and not over the frame or the bench
  air(t, time, on) { // where a heat gun blows. With the time standing still so does this, in the colour it has when it's on
    const c = this.c, [ux, uy] = heading(t);
    c.save(); this.onBoard(); c.translate(t.c + 0.5, t.row + 0.5); c.rotate(Math.atan2(uy, ux)); c.translate(BLOW.x, 0); c.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const f = ((i / 7 + (on ? time * 1.7 : 0)) % 1), x = f * BLOW.reach, w = (BLOW.wide + BLOW.spread * x) * 0.8;
      c.globalAlpha = (on ? 0.6 : 0.3) * (1 - f) * Math.min(1, f * 6 + 0.2); c.strokeStyle = on ? '#ffd9a0' : '#e9fff9'; c.lineWidth = 0.06;
      c.beginPath(); c.moveTo(x - 0.16, -w); c.quadraticCurveTo(x + 0.22, 0, x - 0.16, w); c.stroke();
    }
    c.restore(); c.globalAlpha = 1;
  }
  pull(t, time, on) { // and where a magnet reaches
    const c = this.c, x = t.c + 0.5, y = t.row + 0.5 + 1.55;
    c.save(); this.onBoard(); c.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const f = on ? 1 - ((i / 3 + time * 0.9) % 1) : (i + 1) / 3.2, r = 0.7 + f * 1.9;
      c.globalAlpha = (on ? 0.5 : 0.26) * (1 - f * 0.7); c.strokeStyle = '#e9fff9'; c.lineWidth = 0.055;
      c.beginPath(); c.arc(x, y, r, Math.PI * 0.22, Math.PI * 0.78); c.stroke();
    }
    c.restore(); c.globalAlpha = 1;
  }
  tin(x, ready = true) { // the tin of bearings the ball comes out of
    const c = this.c;
    c.fillStyle = 'rgba(8,36,33,.3)'; rr(c, x - 0.8, -0.98, 1.84, 0.58, 0.1); c.fill();
    c.beginPath(); c.moveTo(x - 0.52, -0.62); c.lineTo(x - 0.4, -0.02); c.lineTo(x + 0.4, -0.02); c.lineTo(x + 0.52, -0.62); c.closePath(); c.fillStyle = '#2c3335'; c.fill();
    if (ready) this.ball(x, START_Y, 0);
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x + s * 0.56, -0.66); c.lineTo(x + s * 0.42, 0); c.strokeStyle = '#cfd7d9'; c.lineWidth = 0.1; c.lineCap = 'round'; c.stroke(); }
    rr(c, x - 0.92, -1.24, 1.84, 0.66, 0.1); c.fillStyle = lin(c, x - 0.9, 0, x + 0.9, 0, '#a32a20', '#d24a34', '#b83425', '#8d2118'); c.fill(); edge(c, 0.035, 'rgba(50,10,6,.7)');
    c.fillStyle = '#f7e7c4'; c.font = '.2px "Dela Gothic One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('BEARINGS', x, -0.96); c.font = '700 .13px Barlow, sans-serif'; c.fillText('LOOSE  ·  ⅝ IN', x, -0.74);
  }
  canBack(can, jig = 0) {
    const c = this.c, { half: w, h } = CAN, y = can.y - h;
    c.fillStyle = 'rgba(8,30,28,.35)'; c.beginPath(); c.ellipse(can.x + 0.25, can.y - 0.02, w + 0.25, 0.13, 0, 0, TAU); c.fill();
    c.save(); c.translate(can.x, can.y - Math.abs(jig) * CAN.half); c.rotate(jig); c.translate(-can.x, -can.y); // on its edge
    c.beginPath(); c.ellipse(can.x, y, w + 0.04, 0.17, 0, 0, TAU); c.fillStyle = '#2b3031'; c.fill(); c.restore();
  }
  canFront(can, jig = 0) {
    const c = this.c, { half: w, h } = CAN, y = can.y - h, x = can.x;
    c.save(); c.translate(can.x, can.y - Math.abs(jig) * CAN.half); c.rotate(jig); c.translate(-can.x, -can.y); // on its edge
    const body = () => { c.beginPath(); c.moveTo(x - w - 0.04, y); c.ellipse(x, y, w + 0.04, 0.17, 0, Math.PI, 0, true); c.lineTo(x + w + 0.02, can.y - 0.06); c.ellipse(x, can.y - 0.06, w + 0.02, 0.1, 0, 0, Math.PI); c.closePath(); };
    body(); c.fillStyle = lin(c, x - w, 0, x + w, 0, '#9aa5a8', '#eef2f2', '#c2cbcd', '#818d91'); c.fill();
    c.save(); body(); c.clip(); c.beginPath(); c.moveTo(x - 1, y + 0.33); c.quadraticCurveTo(x, y + 0.5, x + 1, y + 0.33); c.lineTo(x + 1, can.y - 0.22); c.quadraticCurveTo(x, can.y - 0.05, x - 1, can.y - 0.22); c.closePath();
    c.fillStyle = lin(c, x - w, 0, x + w, 0, '#7a3d14', '#c8702a', '#a9581d', '#6c3410'); c.fill();
    c.fillStyle = '#fbeccb'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '.29px "Dela Gothic One", sans-serif'; c.fillText('COFFEE', x, y + 0.86, 1.3);
    c.font = '700 .13px Barlow, sans-serif'; c.fillText('NOW BEARINGS', x, y + 1.1); c.restore();
    body(); edge(c, 0.035);
    c.beginPath(); c.ellipse(x, y, w + 0.04, 0.17, 0, 0, TAU); c.strokeStyle = '#f4f7f7'; c.lineWidth = 0.07; c.stroke(); c.restore();
  }
  washer(x, y, { spin = 0, alpha = 1, ghost = false, r = 0.34 } = {}) {
    const c = this.c, sx = Math.max(0.12, Math.abs(Math.cos(spin)));
    if (ghost) { c.globalAlpha = 0.5; c.beginPath(); c.arc(x, y + 0.14, r, 0, TAU); c.setLineDash([0.1, 0.1]); c.strokeStyle = '#f7f2df'; c.lineWidth = 0.05; c.stroke(); c.setLineDash([]); c.globalAlpha = 1; return; }
    c.save(); c.globalAlpha = alpha; c.translate(x, y + 0.14);
    c.beginPath(); c.ellipse(0.08, 0.12, r * sx, r, 0, 0, TAU); c.fillStyle = 'rgba(8,36,33,.35)'; c.fill();
    c.beginPath(); c.ellipse(0, 0, r * sx, r, 0, 0, TAU); c.moveTo(r * 0.45 * sx, 0); c.ellipse(0, 0, r * 0.45 * sx, r * 0.45, 0, 0, TAU, true); c.fillStyle = lin(c, -r, -r, r, r, '#fff0b0', '#e8b93c', '#b17f16'); c.fill('evenodd'); edge(c, 0.03, 'rgba(80,50,4,.75)');
    c.restore(); c.globalAlpha = 1;
    if (!spin && alpha === 1) this.hook(x, y - 0.02);
  }
  ball(x, y, a, shadow = true, alpha = 1) {
    const c = this.c; c.globalAlpha = Math.max(0, Math.min(1, alpha));
    if (shadow) { c.beginPath(); c.arc(x + 0.12, y + 0.18, R, 0, TAU); c.fillStyle = 'rgba(8,36,33,.32)'; c.fill(); }
    const g = c.createRadialGradient(x - 0.1, y - 0.12, 0.02, x, y, R); g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#dce4e7'); g.addColorStop(0.72, '#7e8d93'); g.addColorStop(0.92, '#48565b'); g.addColorStop(1, '#8fa0a5');
    c.beginPath(); c.arc(x, y, R, 0, TAU); c.fillStyle = g; c.fill(); edge(c, 0.03, 'rgba(18,30,33,.8)');
    c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.arc(0, 0, R * 0.72, -0.5, 0.5); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 0.05; c.lineCap = 'round'; c.stroke(); c.restore(); c.globalAlpha = 1;
  }
  trail(points, { colour = '#f7f2df', alpha = 0.85, upto = 1e9 } = {}) { // chalk dots, evenly spaced
    const c = this.c; let gone = 0.3; c.fillStyle = colour;
    for (let i = 1; i < points.length && i < upto; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], l = Math.hypot(bx - ax, by - ay);
      while (gone < l) { const f = gone / l; c.globalAlpha = alpha; c.beginPath(); c.arc(ax + (bx - ax) * f, ay + (by - ay) * f, 0.065, 0, TAU); c.fill(); gone += 0.42; }
      gone -= l;
    }
    if (points.end === 'stuck') { // and a ring round where it got no further
      const [x, y] = points[points.length - 1];
      c.globalAlpha = alpha; c.beginPath(); c.arc(x, y, R, 0, TAU); c.strokeStyle = colour; c.lineWidth = 0.08; c.stroke();
    }
    c.globalAlpha = 1;
  }
  peg(x, y, good) { const c = this.c; c.beginPath(); c.arc(x, y, 0.24, 0, TAU); c.strokeStyle = good ? '#ffd35c' : '#ff5a3c'; c.lineWidth = 0.08; c.stroke(); }
}

// A picture of one tool for the drawer, as a canvas.
export function icon(t, w, h, dpr = Math.min(3, window.devicePixelRatio || 1)) {
  const cv = mk(w * dpr, h * dpr), c = cv.getContext('2d');
  // Tight round the solid parts, rather than the roomy BOX.
  let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
  const [ux, uy] = [1, 0], flat = { ...t, c: -0.5, row: -0.5 };
  for (const [ax, ay, bx, by, r] of pieces(flat, [ux, uy])) { x0 = Math.min(x0, ax - r, bx - r); x1 = Math.max(x1, ax + r, bx + r); y0 = Math.min(y0, ay - r, by - r); y1 = Math.max(y1, ay + r, by + r); }
  if (t.k === 'wrench') { y0 = -0.5; y1 = 0.5; if (t.s !== undefined) { const slack = (5.1 - WRENCH_LEN[t.s]) / 2; x0 -= slack; x1 += slack; } } // side by side, the sizes should show
  if (t.k === 'gun') { x0 = -1.4; x1 = 1.65; y1 = 1.9; }
  const long = x1 - x0 > 3.4 && t.k !== 'elbow', a = long ? -0.5 : 0, cw = long ? (x1 - x0) * Math.cos(a) + (y1 - y0) * 0.5 : x1 - x0, ch = long ? (x1 - x0) * Math.sin(-a) + (y1 - y0) * 0.9 : y1 - y0;
  const k = Math.min(w * dpr / cw, h * dpr / ch) * 0.94;
  c.translate(cv.width / 2, cv.height / 2); c.scale(k, k); c.rotate(a); c.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
  ART[t.k](c, t);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  return cv;
}
export const spec = k => TOOLS[k];
