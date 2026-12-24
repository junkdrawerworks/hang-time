// What's kept between visits, and how to read what an older release kept. Nothing in here touches the page, so the unit
// tests can run it.
//
// got: board → which washers, on its best run (bits). up: board → what's hanging. lines: board → outlines shown.
// drops: board → drops so far. set: which release's boards those numbers mean (SET in js/boards.js).
import { SET, REDONE } from './boards.js';

export const KEY = 'hang-time.v1';
const fresh = () => ({ set: SET, at: 1, got: {}, up: {}, lines: { 1: 1 }, drops: {}, met: {}, day: {}, sound: true, free: '' });
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);

// The save in the stored text, brought up to these boards. Where a board has been remade under its number, the tools on
// it, its outlines and its count of drops belong to the old one, so they go: the new one would open with its answer
// painted on it. The washers always stay.
export function read(text, set = SET, redone = REDONE) {
  let had = null;
  try { had = JSON.parse(text); } catch { /* not a save */ }
  if (!isMap(had)) return { ...fresh(), set };
  const save = { ...fresh(), ...had }, from = had.set >= 1 ? had.set : 1; // the first release kept no set
  for (const k of ['got', 'up', 'lines', 'drops', 'met', 'day']) if (!isMap(save[k])) save[k] = {};
  for (const s of Object.keys(redone)) if (s > from) for (const n of redone[s]) for (const k of ['up', 'lines', 'drops']) delete save[k][n];
  save.lines[1] ??= 1;
  save.set = Math.max(from, set);
  return save;
}
