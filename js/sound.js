// Every noise in the shop, made on the spot: no sound files.
let ac = null, out = null, on = true, hiss = null, roll = null, last = new Map();
let asleep = false, asked = 0; // put to sleep with the page, and when a browser that's holding the sound back was last asked for it

// Browsers only allow sound after a tap or a key, so this is called from every one of them: a phone call or Siri can take it
// away at any time. (Safari has a state of its own for that, 'interrupted'.) With make false it's only asked for again if it
// has been there before.
export function wake(make = true) {
  if (!on || !(ac || make)) return;
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch { return; }
    // One evens out the loud and the quiet, and the other stops it short of crackling when several tools ring at once.
    const squash = ac.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5;
    const stop = ac.createDynamicsCompressor(); stop.threshold.value = -6; stop.ratio.value = 20; stop.knee.value = 0; stop.attack.value = 0.001; stop.release.value = 0.12;
    out = ac.createGain(); out.gain.value = 0.55; out.connect(squash).connect(stop).connect(ac.destination);
    // Four seconds of noise, round and round. One second is short enough to hear it repeat.
    const noise = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate), d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const bed = (freq, q) => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(out); s.start(); return { f, g }; };
    hiss = bed(2300, 0.5); roll = bed(500, 1.6);
  }
  if (asleep || ac.state !== 'running') { asleep = false; asked = performance.now(); ac.resume().catch(() => {}); }
}
export function sleep() { quiet(); if (ac && !asleep) { asleep = true; ac.suspend().catch(() => {}); } }
// What's struck while there's no sound would all be heard at once when it comes back. Straight after asking it's on its way.
const live = () => on && ac && !asleep && (ac.state === 'running' || performance.now() - asked < 500);
export const setSound = v => { on = v; if (!v) quiet(); };
export function quiet() { if (ac) for (const b of [hiss, roll]) b.g.gain.setTargetAtTime(0, ac.currentTime, 0.04); }

// When the noise that's being made starts. The game works out a frame's worth of knocks at once, so each one brings the time
// it's due, and a tune keeps time however slowly the frames come. The game asks the time once a frame: it moves on while
// the frame is being worked out.
export const now = () => ac?.currentTime ?? 0;
let start = 0;
const ready = (due = 0) => { if (!live()) return false; start = Math.max(ac.currentTime, due); return true; };

function tone(freq, vol, len, { type = 'sine', to = 0, wob = 0, at = 0 } = {}) {
  const t = start + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  if (wob) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 6; lg.gain.value = wob; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + len); }
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
// A struck bar rings at 1, 2.76 and 5.4 times its note, the high ones dying first. That's what makes it sound like metal.
const bar = (f, v, len, at = 0) => { tone(f, v, len, { at }); tone(f * 2.76, v * 0.4, len * 0.45, { at }); tone(f * 5.4, v * 0.2, len * 0.2, { at }); };
const tick = (v, freq = 1800, len = 0.03) => {
  const t = start, s = ac.createBufferSource(), n = Math.ceil(ac.sampleRate * len), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0), f = ac.createBiquadFilter(), g = ac.createGain();
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.9; g.gain.value = v; s.connect(f).connect(g).connect(out); s.start(t);
};
// Short wrenches ring high. Five sizes, five notes that can't clash.
export const NOTES = [783.99, 659.26, 587.33, 523.25, 440];

// A phone's speaker plays next to nothing under 350 Hz or so. Whatever thuds has a quieter part an octave or more up, for that.
const HIT = {
  steel: (v, t) => { bar(NOTES[t?.s ?? 1], v * 0.34, 0.9); tick(v * 0.25, 4200, 0.012); },
  blade: v => { tone(620 + v * 160, v * 0.2, 1.1, { wob: 14, to: 560 }); tone(1730, v * 0.06, 0.5, { wob: 22 }); tick(v * 0.3, 3000, 0.02); },
  teeth: v => tick(v * 0.5, 2600, 0.03),
  wood: v => { tone(210, v * 0.3, 0.09, { to: 150 }); tone(560, v * 0.34, 0.08, { to: 430 }); tick(v * 0.6, 1500); },
  pine: v => { tone(150, v * 0.5, 0.11, { to: 95 }); tone(430, v * 0.34, 0.09, { to: 300 }); tick(v * 0.9, 1100, 0.04); },
  tape: v => { tick(0.7, 1800, 0.02); tone(230, 0.26, 0.34, { type: 'triangle', to: 460, wob: 60 }); tone(460, 0.3, 0.34, { type: 'triangle', to: 920, wob: 110 }); tone(520, 0.08, 0.2, { type: 'square', to: 260 }); },
  tin: v => { bar(930, v * 0.16, 0.22); tick(v * 0.3, 2600, 0.02); },
  pipe: v => { tone(300, v * 0.34, 0.12, { to: 230 }); tone(740, v * 0.16, 0.1, { to: 600 }); tick(v * 0.3, 1500); },
  iron: v => { bar(270, v * 0.4, 0.25); tick(v * 0.4, 1900, 0.02); },
  plastic: v => { tone(260, v * 0.3, 0.07, { to: 180 }); tone(610, v * 0.24, 0.06, { to: 450 }); tick(v * 0.6, 1700, 0.03); },
  head: v => { bar(390, v * 0.4, 0.5); tick(v * 0.4, 2400, 0.02); },
  plate: v => { bar(1180, v * 0.12, 0.35); bar(1570, v * 0.08, 0.25, 0.03); tick(v * 0.3, 3200, 0.03); },
  can: v => { bar(700, v * 0.2, 0.3); tick(v * 0.3, 2200, 0.02); },
  ball: v => { bar(2350, v * 0.09, 0.09); tick(v * 0.35, 5200, 0.01); }, // one against another: a click, not a note
};
// The same thing struck twice in the same breath is heard once. `who` says which one it was: two wrenches are two notes.
export function hit(surface, speed, tool, who = '', due) {
  if (speed < 1.2 || !ready(due)) return;
  if (start - (last.get(surface + who) ?? -1) < 0.045) return;
  last.set(surface + who, start);
  HIT[surface]?.(Math.min(1, 0.18 + speed / 17), tool);
}
export function washer(n, due) { if (ready(due)) bar([1318.5, 1568, 2093][n] ?? 2093, 0.16, 0.7); }
export function landed(all, due) { // into the can, rattling round
  if (!ready(due)) return;
  [0, 0.09, 0.16, 0.215, 0.255, 0.285].forEach((at, i) => bar(620 + (i % 2) * 130, 0.56 * 0.72 ** i, 0.3, at));
  (all ? [523.25, 659.26, 783.99, 1046.5] : [523.25, 783.99]).forEach((f, i) => bar(f, 0.33, 0.9, 0.42 + i * 0.1));
}
// A wrench saying which note it is, in Free hang: softer than a ball would ring it.
export function note(s = 1, at = 0) { if (ready()) bar(NOTES[s], 0.15, 0.9, at); }
// Into the can in Free hang, where nothing is won and it comes round with every ball: one beat, on the lowest wrench's note.
export function tonk(due) { if (ready(due)) { bar(NOTES[4], 0.12, 0.3); tick(0.3, 2200, 0.02); } }
export const leave = () => { if (ready()) { tick(0.45, 3000, 0.015); bar(1250, 0.07, 0.12); } }; // out of the tin
export const thunk = () => { if (ready()) { tone(190, 0.25, 0.07, { to: 130 }); tone(520, 0.16, 0.06, { to: 380 }); bar(1650, 0.05, 0.12, 0.012); tick(0.5, 1900, 0.02); } }; // onto its hooks
export const nope = () => { if (ready()) for (const at of [0, 0.09]) tone(330, 0.2, 0.08, { type: 'triangle', to: 250, at }); }; // two short knocks, for no
// The steady noises: a ball rolling, a saw's teeth, a heat gun running.
export function bed(rolling, surface, blowing) {
  if (!live()) return;
  const t = ac.currentTime, rough = surface === 'teeth';
  roll.f.frequency.setTargetAtTime((rough ? 1500 : surface === 'pipe' ? 330 : surface === 'pine' || surface === 'wood' ? 240 : 900) + rolling * 60, t, 0.02);
  roll.g.gain.setTargetAtTime(rolling ? Math.min(0.32, rolling * (rough ? 0.055 : 0.018)) : 0, t, 0.02);
  hiss.g.gain.setTargetAtTime(blowing === 2 ? 0.13 : blowing ? 0.035 : 0, t, 0.05);
}
