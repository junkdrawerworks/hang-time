// What's kept between visits, how to read what an older release kept, and how two copies of the game that are open at
// once share it. Nothing in here touches the page, so the unit tests can run it.
//
// got: board → which washers, on its best run (bits). up: board → what's hanging. lines: board → outlines shown.
// drops: board → drops so far. won: board → how many the first win took (see firstWin). spare: board → the most tools that
// were left over on a win. set: which release's boards the numbers mean (SET in js/boards.js). at: what's open, a board's
// number, 'day', the date of a day that's played late, 'free' or 'guest'. last: the numbered board they were on last,
// whatever is open. free: their own wall in Free hang, packed (js/code.js). freeAt: when they last changed it (ms), or 0 for
// one from before that was kept. tune: the built-in one that's up instead (js/tunes.js), while they have none of their own.
// guest: the last one that came by link.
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
import { pack, unpack, packTool } from './code.js';
import { tuneOf } from './tunes.js';

export const KEY = 'hang-time.v1', COPY = KEY + '.won';
export const bits = m => (m & 1) + (m >> 1 & 1) + (m >> 2 & 1); // how many washers
const fresh = () => ({ set: SET, at: 1, got: {}, up: {}, lines: { 1: 1 }, drops: {}, won: {}, spare: {}, met: {}, day: {}, sound: true, free: '', freeAt: 0, tune: '', guest: '' });
const KNOWN = [...Object.keys(fresh()), 'last'];
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
const isNumber = x => typeof x === 'number' && Number.isFinite(x);
const parse = text => { try { const x = JSON.parse(text); return isMap(x) ? x : null; } catch { return null; } };
const OLD = ['up', 'lines', 'drops', 'won', 'spare']; // what belongs to a board as it was made, and goes when it's remade
export const hasTools = wall => !!unpack(wall)?.sol.length; // whether there's anything on it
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
  if (tuneOf(save.free) >= 0) { save.tune = save.free; save.free = ''; } // an older release kept those as if they were theirs
  if (!(isNumber(save.freeAt) && save.freeAt >= 0 && save.freeAt < 1e15 && save.free)) save.freeAt = 0;
  if (tuneOf(save.tune) < 0 || hasTools(save.free)) save.tune = '';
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
const changedAt = save => Math.max(Date.now(), save.freeAt + 1); // when their wall was changed: later than the last time, whatever the clock says

// What's up in their own Free hang is `wall` now. A built-in tune that's up as it came isn't theirs: it's kept as the tune,
// and going through them all changes nothing about their own wall, here or on another device. The first thing that's done to
// one makes it theirs. Taking down what they had hung is a change like any other, and clearing away a tune isn't one.
export function hangOwn(save, wall) {
  const had = hasTools(save.free), own = tuneOf(wall) < 0;
  if (own ? wall !== save.free && (had || hasTools(wall)) : had) save.freeAt = changedAt(save);
  if (own) save.free = wall; else if (had) save.free = pack({ ...unpack(save.free), sol: [] });
  save.tune = own ? '' : wall;
}
export const upIn = save => save.tune || save.free; // what to hang there the next time, or '' for whatever it opens with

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
  if (had.tune !== undefined && !ours('free')) save.tune = other.tune;
  if (hasTools(save.free)) save.tune = '';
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

// ---- Google Drive (js/sync.js) ----
// One file there holds what all of somebody's devices have won and counted, and their own wall. These two put a save and
// that file together, with fold(), so nothing goes from either. What's in the save but not in the file is each device's own:
const HERE = ['up', 'at', 'last', 'sound', 'guest', 'tune'];
export const APP = 'hang-time', VERSION = 1; // of the file's shape. A newer one is left alone.
const sorted = x => (isMap(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x);
export const asText = x => JSON.stringify(sorted(x), null, 1);
// So is a wall with nothing on it. Somebody who wants to hear the built-in tunes has to clear theirs first, and that never
// takes it down on their other devices, or in the file.
const shared = save => ({ ...Object.fromEntries(KNOWN.filter(k => !HERE.includes(k)).map(k => [k, save[k]])), ...(!hasTools(save.free) && { free: '', freeAt: 0 }) });
export const sharedText = save => asText(shared(save)); // to see whether there's anything new to send
export const isFile = x => isMap(x) && x.app === APP && isMap(x.got) && x.version >= 1;

// Everything but the wall. Two devices may run two releases. Then the counts in the save and those in the file can be from
// different boards under one number, and only a release that has both knows which. So they stay on their own side until
// this device has that release too. What was won goes across whatever happens.
function add(save, other) {
  const { free, freeAt, ...rest } = shared(other);
  if (other.set !== save.set) for (const k of OLD) delete rest[k];
  fold(save, JSON.stringify({ ...rest, set: save.set }), undefined, save.set, {});
}
const wallOf = x => (hasTools(x.free) ? { free: x.free, freeAt: x.freeAt } : { free: '', freeAt: 0 });
// What the file should hold: `files` is what's there now, nothing if there's no file yet, or more than one if two devices
// made one each at the same moment. The first of them is the one that's kept. first: this device hasn't been put together
// with this file before. seen, at: the wall in the file the last time, and the time on this device's own after that.
//
// The wall that stays is the one that was changed last. theirs says whether this device gets the one that's in the file. It
// does if it has done nothing to its own since the last time. With none up here it does too, unless that's the very one that
// was cleared away here. Its time in the file is always when it was changed and never when something was cleared, or an
// older wall could push out a newer one that's still to come from a third device.
// aside is a wall that had to make way without ever having been on both sides, with `whose` it was, 'here' or 'there', so
// that it can be brought back. One that was only an older state of the same wall has no `whose`. With not one tool in common
// it wasn't that: somebody cleared their wall on the phone and hung another, or listened to the built-in tunes there and
// moved something, and what they had on the computer would be gone from everywhere without a word.
const sameWall = (a, b) => { const on = unpack(a).sol.map(packTool); return unpack(b).sol.some(t => on.includes(packTool(t))); };
export function together(save, files, { first = true, seen = '', at = -1 } = {}, set = SET, redone = REDONE) {
  const text = x => JSON.stringify(x), base = read(text(files[0] ?? shared(save)), set, redone);
  let aside = null, there = wallOf(base);
  for (const extra of files.slice(1)) {
    const x = read(text(extra), set, redone), other = wallOf(x), [stays, goes] = other.freeAt > there.freeAt || !there.free ? [other, there] : [there, other];
    if (x.set > base.set) { for (const k of OLD) base[k] = x[k]; base.set = x.set; }
    add(base, x); there = stays; if (goes.free && goes.free !== seen) aside = { wall: goes.free, whose: 'there' };
  }
  add(base, save);
  const here = wallOf(save), same = !first && here.free === seen && save.freeAt === at;
  const theirs = !!there.free && (here.free ? same || there.freeAt >= here.freeAt : first || there.free !== seen || there.freeAt > save.freeAt);
  const goes = here.free && there.free && here.free !== there.free ? (theirs ? here : there).free : '', known = !first && goes === seen;
  if (goes && theirs) aside = { wall: goes, whose: known && sameWall(goes, there.free) ? '' : 'here' }; else if (goes && !known) aside = { wall: goes, whose: 'there' };
  Object.assign(base, theirs || !here.free ? { ...there, freeAt: there.free ? Math.max(1, there.freeAt) : 0 } : { free: here.free, freeAt: Math.max(here.freeAt, there.freeAt + 1) }); if (aside?.wall === base.free) aside = null;
  return { file: { ...Object.assign({}, ...[...files].reverse()), app: APP, version: VERSION, ...shared(base) }, aside, theirs }; // with whatever a newer release keeps there
}
// And the save, with what's in that file. `at` is the time on its wall when the file was put together, or -1 if it's to
// stay. If it has been changed since, it's the newest there is, and stays too. One that comes from the file has a later time
// here than what it takes the place of, for the other tabs.
export function takeIn(save, file, at = save.freeAt) {
  const x = read(JSON.stringify(file)), was = save.free;
  add(x, save); // that way round, so that where neither is better every device has the file's
  const { set, free, freeAt, ...rest } = shared(x);
  if (set !== save.set) for (const k of OLD) delete rest[k];
  Object.assign(save, rest);
  if (save.freeAt === at && free) { save.free = free; save.freeAt = Math.max(freeAt, free === was ? at : at + 1); save.tune = ''; }
  return save.free !== was; // whether the wall is another one now
}

// Board n is in the can: how many drops the first win took is kept once and never changes, because the count itself goes
// on. It shows how hard the boards are for a real person. Call this before the washers go in got. A board finished
// before any of this was kept is left out, not guessed at, unless it has been remade since: then this is its first win.
export function firstWin(save, n, redone = REDONE) {
  const before = save.got[n] !== undefined && !Object.values(redone).some(list => list.includes(+n));
  if (save.won[n] === undefined && !before) save.won[n] = save.drops[n];
}
