// What's kept between visits, how to read what an older release kept, and how two copies of the game that are open at
// once share it. Nothing in here touches the page, so the unit tests can run it.
//
// got: board → which washers, on its best run (bits). up: board → what's hanging. lines: board → outlines shown.
// drops: board → drops so far. won: board → how many the first win took (see firstWin). spare: board → the most tools that
// were left over on a win. set: which release's boards the numbers mean (SET in js/boards.js). at: what's open, a board's
// number, 'day', the date of a day that's played late, 'free' or 'guest'. last: the numbered board they were on last,
// whatever is open. free: their own wall in Free hang, packed (js/code.js). freeAt: when they last changed it (ms), or 0 for
// one from before that was kept. guest: the last one that came by link.
// (up, lines, drops and spare have the days' boards in them too, by date.)
//
// day: date → done, drops (how many the first win took), got (the washers on the best run), best (which drop that was) and
// lines (the outlines painted by then). late: true when it was done after its day, so it's not one of the days running.
// There's an empty one from when the day's board is opened.
//
// What was won is kept a second time, under a key of its own (COPY): got, won, day and spare, and the set they go with, and
// their wall with its time. The first release doesn't know that key. A tab of it that's still open writes the whole save back
// as it first read it, and with nothing newer open that would be the end of every board won since. It's also what's left when
// the save can't be read.
// fold() takes it in like any other save, so it can only add.
//
// Something new in here needs a line in read(), which has to cope with anything, and a rule in fold().
import { SET, REDONE } from './boards.js';

export const KEY = 'hang-time.v1', COPY = KEY + '.won';
export const bits = m => (m & 1) + (m >> 1 & 1) + (m >> 2 & 1); // how many washers
const fresh = () => ({ set: SET, at: 1, got: {}, up: {}, lines: { 1: 1 }, drops: {}, won: {}, spare: {}, met: {}, day: {}, sound: true, free: '', freeAt: 0, guest: '' });
const KNOWN = [...Object.keys(fresh()), 'last'];
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
const isNumber = x => typeof x === 'number' && Number.isFinite(x);
const parse = text => { try { const x = JSON.parse(text); return isMap(x) ? x : null; } catch { return null; } };
const OLD = ['up', 'lines', 'drops', 'won', 'spare']; // what belongs to a board as it was made, and goes when it's remade
const setOf = had => (had?.set >= 1 ? had.set : 1); // the first release kept no set

// Whether there's something in the stored text that isn't a save: half a file, say. It's put by before it's written over.
export const damaged = text => !!text && !parse(text);

// The save in the stored text, brought up to these boards. Where a board has been remade under its number, the tools on
// it, its outlines, its count of drops and what was left over belong to the old one, so they go: the new one would open with
// its answer painted on it. The washers always stay. Whatever isn't the shape it should be is left out, so nothing in the
// text can stop the game from opening.
export function read(text, set = SET, redone = REDONE) {
  const had = parse(text), save = { ...fresh(), set, ...had }, from = had ? setOf(had) : set;
  const only = (k, ok) => { save[k] = isMap(save[k]) ? { ...save[k] } : {}; for (const n of Object.keys(save[k])) if (!ok(save[k][n])) delete save[k][n]; };
  for (const k of ['got', 'lines', 'drops', 'won']) only(k, isNumber);
  only('spare', x => Number.isInteger(x) && x >= 0); only('up', x => typeof x === 'string'); only('met', x => !!x); only('day', isMap);
  for (const [n, d] of Object.entries(save.day)) { save.day[n] = { ...d }; for (const k of ['drops', 'got', 'best', 'lines']) if (!isNumber(d[k])) delete save.day[n][k]; if (d.late !== true) delete save.day[n].late; }
  for (const k of ['free', 'guest']) if (typeof save[k] !== 'string') save[k] = '';
  if (!(isNumber(save.freeAt) && save.freeAt >= 0 && save.freeAt < 1e15 && save.free)) save.freeAt = 0;
  if (typeof save.sound !== 'boolean') save.sound = true;
  if (typeof save.at !== 'string' || !/^(day|free|guest|\d{4}-\d\d-\d\d)$/.test(save.at)) save.at = Math.max(1, Math.round(+save.at) || 1);
  const last = Math.round(+(save.last ?? had?.at)); // before last was kept, at says it if a board was open
  if (last >= 1) save.last = last; else delete save.last;
  for (const s of Object.keys(redone)) if (s > from) for (const n of redone[s]) for (const k of OLD) delete save[k][n];
  save.lines[1] ??= 1;
  save.set = Math.max(from, set);
  return save;
}

export const wins = ({ set, got, won, day, spare, free, freeAt }) => JSON.stringify({ set, got, won, day, spare, ...(freeAt ? { free, freeAt } : {}) }); // what goes in the copy
export const changedAt = save => Math.max(Date.now(), save.freeAt + 1); // when their wall was changed: later than the last time, whatever the clock says

// Folds in what's stored now, which another copy of the game may have written since this page read it: the installed one
// and a tab share it, and both stay open for days. Nothing that was won goes. What's hanging is as whoever moved it last
// left it. `mine` says which walls this page has changed: true until that's been written, then false.
export function fold(save, text, mine = new Map(), set = SET, redone = REDONE) {
  const had = parse(text);
  if (!had) return;
  const other = read(text, set, redone);
  // An older release writes everything back as it first read it, so its walls don't count where this page has its own.
  // From a newer one it's the other way round: this page's counts and walls may be from boards that aren't there now.
  const behind = setOf(had) < save.set, ahead = other.set > save.set;
  if (ahead) { for (const k of OLD) save[k] = {}; save.set = other.set; }
  const ours = k => !ahead && (mine.get(k) || (behind && mine.has(k)));
  for (const n of Object.keys(other.got)) if (save.got[n] === undefined || bits(other.got[n]) > bits(save.got[n])) save.got[n] = other.got[n];
  for (const k of ['lines', 'drops', 'spare']) for (const n of Object.keys(other[k])) save[k][n] = Math.max(save[k][n] ?? 0, other[k][n]);
  for (const n of Object.keys(other.won)) save.won[n] = Math.min(save.won[n] ?? Infinity, other.won[n]);
  for (const n of Object.keys(other.up)) if (!ours(n)) save.up[n] = other.up[n];
  for (const n of Object.keys(other.day)) save.day[n] = oneDay(save.day[n] ?? {}, other.day[n]);
  Object.assign(save.met, other.met);
  if (other.guest && !ours('guest')) save.guest = other.guest;
  // Their own wall is as it was changed last, by the time on it. The first release puts none on.
  if (other.free && (other.freeAt > save.freeAt || (other.freeAt === save.freeAt && !ours('free')))) { save.free = other.free; save.freeAt = other.freeAt; }
  if (save.last === undefined && other.last) save.last = other.last;
  for (const k of Object.keys(other)) if (!KNOWN.includes(k)) save[k] = other[k]; // a newer release's, kept for it
}
// One day's board, played in both: done if either did it, in the fewest drops, with the better run's washers and how that
// run went. It's late only if neither did it on its day.
function oneDay(a, b) {
  const worth = d => (d.got === undefined ? -1 : bits(d.got) * 1e6 - (d.best ?? 1e5)), [top, low] = worth(b) > worth(a) ? [b, a] : [a, b], d = { ...low, ...top };
  if (low.done) d.done = true;
  if (d.done && [a, b].every(x => x.late || !x.done)) d.late = true; else delete d.late;
  if (a.drops && b.drops) d.drops = Math.min(a.drops, b.drops);
  if (top.got !== undefined) for (const k of ['best', 'lines']) if (top[k] === undefined) delete d[k];
  return d;
}

// Board n is in the can: how many drops the first win took is kept once and never changes, because the count itself goes
// on. It shows how hard the boards are for a real person. Call this before the washers go in got. A board finished
// before any of this was kept is left out, not guessed at, unless it has been remade since: then this is its first win.
export function firstWin(save, n, redone = REDONE) {
  const before = save.got[n] !== undefined && !Object.values(redone).some(list => list.includes(+n));
  if (save.won[n] === undefined && !before) save.won[n] = save.drops[n];
}
