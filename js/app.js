import { World, RING, TOOLS, COLS, ROWS, W, BENCH, CAN, DT, R, misfit, away, heading, pieces } from './sim.js';
import { Painter, icon, VIEW, MIDDLE, PICKED } from './draw.js';
import { pack, unpack, packTool, unpackTool } from './code.js';
import { BOARDS, CHAPTERS } from './boards.js';
import { DAILY, DAY_ONE } from './daily.js';
import { TUNES, tuneOf } from './tunes.js';
import { KEY, COPY, bits, read, fold, damaged, wins, hasTools, hangOwn, upIn, takeIn, firstWin } from './save.js';
import { drive } from './sync.js';
import { guardEdges } from './edge-guard.js';
import * as snd from './sound.js';

const $ = id => document.getElementById(id);
const SITE = 'https://hang-time.junkdrawer.works/';
// Some people have asked their phone for less motion. The ball and the hammers move as ever, because they are the game.
// Everything that only moves for show starts through show(), so nothing new can forget to ask.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const show = f => { if (!calm.matches) { f(); poke(); } };
const wideLayout = matchMedia('(min-width: 620px) and (min-aspect-ratio: 11/10), (min-width: 540px) and (max-height: 400px)'); // the chest beside the board: css/app.css asks the same

const NAME = { wrench: 'Wrench', saw: 'Handsaw', funnel: 'Funnel', elbow: 'Elbow', tape: 'Tape', magnet: 'Magnet', gun: 'Heat gun', hammer: 'Hammer' };
const THE = { wrench: 'the wrench', saw: 'the handsaw', funnel: 'the funnel', elbow: 'the pipe elbow', tape: 'the tape measure', magnet: 'the magnet', gun: 'the heat gun', hammer: 'the hammer', plate: 'the license plate', shelf: 'the shelf' };
const DOES = {
  wrench: 'A short ramp. The ball bounces and rolls off the low end.',
  saw: 'A long slide. The back is slick and the teeth slow the ball down. Flip it to choose.',
  funnel: 'Catches wide and lets the ball go straight down the middle.',
  elbow: 'Turns a fall into a shot sideways, or a sideways shot into a fall.',
  tape: 'There’s a spring in it. Whatever hits it leaves faster.',
  magnet: 'The ball is steel, so this bends its path. Too close and it keeps the ball.',
  gun: 'Blows the ball the way it’s pointing.',
  hammer: 'Hangs on one hook. It lets go when the ball does and swings from wherever you set it.',
};
const MM = ['10 mm', '13 mm', '15 mm', '17 mm', '19 mm'];
const WONT = { off: 'It has to hang inside the frame.', hook: 'There’s no peg hole there for its second hook.', can: 'The can’s in the way.', tool: 'Something’s already hanging there.' };
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'], upFrom = n => `, up from ${n ? NUMBER[n].toLowerCase() : 'none'}`;

// ---- What's kept (js/save.js says what each part is) -------------------------------------------------------------
const stored = (key = KEY) => { try { return localStorage.getItem(key); } catch { return null; /* not allowed to look */ } };
const save = read(stored()), mine = new Map(); // mine: see fold()
let seen = null;          // the stored text this page has already folded in, or wrote itself
let copied = null;        // and the second copy of what's been won, the same way
let keeping = true;       // whether the browser takes it
let lost = '';            // 'say' once a win hasn't been kept, 'said' once they know
function keep() {
  const now = stored(), copy = stored(COPY);
  if (now !== seen) {
    if (damaged(now)) try { localStorage.setItem(KEY + '.damaged', now); } catch { /* no room for it */ }
    fold(save, now, mine);
  }
  if (copy !== copied) fold(save, copy);
  const text = JSON.stringify(save), won = wins(save);
  drive.changed(won !== copied);
  try { localStorage.setItem(KEY, text); } catch { keeping = false; return; } // no room, or not allowed: play on
  keeping = true; seen = text;
  if (won !== copy) try { localStorage.setItem(COPY, won); } catch { /* no room for it */ }
  copied = won;
  for (const k of mine.keys()) mine.set(k, false);
}
keep(); // an older save goes back the way it was read, with whatever was won that isn't in it

// ---- What's going on -------------------------------------------------------------------------------------------
let mode = 'board';       // 'board', 'day' or 'free'
let id = '1';             // which board, which day, or whose wall in Free hang ('free' is their own, 'guest' came by link)
let board = null;
let up = [];              // the person's tools on the wall
let sel = null;           // the one that's selected
let slider = '';          // or, by the keys in Free hang, 'tin' or 'can'
let drag = null;          // what's in the hand: a tool, the swing handle, the tin, the can or Free hang's slider
let justDragged = false;  // so that the click after a drag out of the drawer hangs nothing
let phase = 'hang';       // 'hang', 'run', 'won'
let world = null, ball = null, over = 0, chalk = null, trail = [], steps = 0, acc = 0, rim = false;
let loose = null;         // a ball that missed, bouncing itself out once the run is over
let back = null;          // a tool that wouldn't go where it was let go, on its way back
let jig = new Map(), canJig = 0, canV = 0, hop = 0, flying = [], rolled = 0, rolledOn = '';
let dripping = false, nextDrip = 0, lastDrip = 0, lastGot = 0;
let lastTurn = {};        // each tool comes out of the drawer the way it last hung
let was = '';             // the wall as it was last kept, packed
let overdue = '';         // the day whose board was opened after it was over
let misses = 0;           // on this board since it was opened, or last done
let past = [], ahead = []; // the ones before it on this board, and the ones that have been undone
let older = null;         // the chalk line of the run before the last one

const cv = $('wall'), painter = new Painter(cv);

const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => keyOf(new Date());
const dayNo = key => Math.round((Date.parse(key + 'T00:00Z') - Date.parse(DAY_ONE + 'T00:00Z')) / 864e5);
const dayName = (key, long) => new Date(key + 'T12:00').toLocaleDateString('en-US', long ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'short', day: 'numeric' });
const daysAgo = key => dayNo(today()) - dayNo(key), whichDay = key => daysAgo(key) === 1 ? 'yesterday' : dayName(key);
const isDay = key => /^\d{4}-\d\d-\d\d$/.test(key) && key >= DAY_ONE && new Date(key + 'T00:00Z').toJSON()?.slice(0, 10) === key; // no 31st of February
// The seven days before today that had a board, the oldest first. They can still be played, late.
const pastDays = () => [7, 6, 5, 4, 3, 2, 1].map(n => { const d = new Date(today() + 'T12:00'); d.setDate(d.getDate() - n); return keyOf(d); }).filter(isDay);
const chapterOf = n => CHAPTERS.find(c => n >= c.from && n <= c.to);
const theChapter = c => 'the ' + c.name.toLowerCase().replace(/^the /, ''); // as it goes in a sentence
const isDone = n => save.got[n] !== undefined;
function tally({ from, to } = { from: 1, to: BOARDS.length }) { // how many of those are done, and with how many washers
  let done = 0, washers = 0;
  for (let n = from; n <= to; n++) if (isDone(n)) { done++; washers += bits(save.got[n]); }
  return { done, washers, of: to - from + 1 };
}
const furthest = () => Math.max(0, ...Object.keys(save.got).filter(k => /^\d+$/.test(k)).map(Number));
// The numbered one to go to from anywhere else: the one they were on last, or the one after it when that's what's next.
function lastBoard() { const n = Math.min(BOARDS.length, save.last ?? furthest() + 1); return isDone(n) && n < BOARDS.length && !isDone(n + 1) ? n + 1 : n; }
const isOpen = n => n <= furthest() + 3 || CHAPTERS.some(c => c.from === n);

function say(text) { $('say').textContent = text; fitWords(); if (text) announce(text); }
// The strip under the wall has one height, so that the wall never moves. Words that need more are set smaller, and where
// that isn't enough the button beside them waits for the next ones.
function fitWords() {
  const e = $('say'), on = $('onward'), share = $('tellday'), quiet = !sel && phase === 'hang';
  const over = () => { e.classList.remove('long'); for (let i = 0; i < 2; i++) { if (e.offsetHeight <= $('strip').clientHeight) return false; e.classList.add('long'); } return true; };
  // A board that's done has a way on from it, whenever nothing else is happening there.
  on.hidden = mode !== 'board' || !(isDone(id) || (misses >= 12 && nextOpen() && !learning())) || !quiet;
  on.textContent = +id === BOARDS.length ? 'All boards' : 'Next board';
  // The day's has Share, or for a while a box to copy from in its place, so it's the thing round it that comes and goes.
  share.hidden = mode !== 'day' || !save.day[id]?.done || isLate() || !quiet;
  if (over() && !(on.hidden && share.hidden)) { on.hidden = share.hidden = true; over(); }
}
// What a screen reader is told, on a line of its own that's never seen: the words on screen give way to buttons, and where
// a tool hangs is only in the picture.
function announce(text) { const s = $('status'); s.textContent = s.textContent === text ? text + '\u00a0' : text; } // the same thing again is news too
const placeAt = (x, at = '') => Number.isInteger(x + 0.5) ? `${at}column ${x + 0.5}` : `between columns ${x} and ${x + 1}`;
const called = t => (t.s === undefined ? '' : MM[t.s] + ' ') + THE[t.k].slice(4), capital = t => t[0].toUpperCase() + t.slice(1);
function describe(t) { // "Wrench, column 4, row 6, low end to the right"
  if (t === 'tin') return `The tin, ${placeAt(board.drop)}`;
  if (t === 'can') return `The can, ${placeAt(board.can.x)}`;
  const [x, y] = heading(t).map(v => Math.abs(v) < 0.05 ? 0 : Math.sign(v)), m = t.f ? -1 : 1, way = (x, y) => [y && (y < 0 ? 'up' : 'down'), x && (x < 0 ? 'to the left' : 'to the right')].filter(Boolean).join(' and ');
  const long = !y ? 'level' : !x ? 'upright' : `low end to the ${x === y ? 'right' : 'left'}`; // y goes down
  const lie = {
    wrench: long, saw: `${long}, teeth ${way(x ? 0 : -m * y, m * x)}`, hammer: `head ${way(x, y)}`, gun: `blowing ${way(x, y)}`,
    elbow: `open ${way(m * y, -m * x)} and ${way(x, y)}`, tape: (t.r ?? 0) % 6 ? `turned ${Math.round(Math.atan2(...RING[t.r % 6].slice().reverse()) * 180 / Math.PI)} degrees` : 'square',
  }[t.k];
  return `${capital(called(t))}, column ${t.c + 1}, row ${t.row + 1}${lie ? ', ' + lie : ''}`;
}
// The whole board, when it opens.
function layOut() {
  const fixed = board.fixed.filter(t => t.k !== 'shelf').map(describe);
  announce([$('where').textContent + '.', mode === 'free' ? `${plural(up.length, 'tool')} up.` : '', $('say').textContent, `The ball drops ${placeAt(board.drop, 'at ')}. The can is ${placeAt(board.can.x, 'at ')}${board.can.y < BENCH ? `, on a shelf at row ${Math.round(board.can.y + 0.5)}` : ''}.`, fixed.length ? `Already up: ${fixed.join('; ')}.` : ''].filter(Boolean).join(' '));
}
// The same where the strip has buttons in it (Free hang, or a tool selected): the words take their place for as long as
// they take to read, or until the next thing that's done.
let telling = 0, stood = null; // stood: the button the words took the place of, for somebody who's using the keys
function tell(text) { const b = document.activeElement; if (!byMouse && $('strip').contains(b)) stood = b; say(text); clearTimeout(telling); telling = setTimeout(hush, Math.max(2000, text.length * 55)); strip(); }
function hush() {
  clearTimeout(telling); telling = 0; strip();
  if (stood && document.activeElement === document.body && stood.offsetWidth) stood.focus({ preventScroll: true });
  stood = null;
}
// Free hang starts with one button and what to do with it. The rest comes once something there has been touched.
const newHere = () => mode === 'free' && !save.met.free && !upIn(save);
function touched() { if (mode === 'free' && !save.met.free) { save.met.free = 1; keep(); strip(); } }
function strip() {
  $('first').textContent = `Every wrench is a note. Press Keep dropping, then move ${up.some(t => t.k === 'wrench') ? 'one' : 'something'}.`;
  // A wall of theirs can be shared. In that place there's a button to the built-in tunes when nothing's hanging, and on to the
  // next one while one of those is up as it came. It's never there when it could take down something they've hung.
  const at = tuneOf(was), bare = !up.length, own = !bare && at < 0, tune = $('tune'), share = $('share'), on = document.activeElement, copy = () => $('loose').querySelector('.copy');
  if (!own) copy()?.dispatchEvent(new Event('blur'));
  for (const e of $('loose').children) if (e.id !== 'drip') e.hidden = e.id === 'first' ? !newHere() : newHere() || (e === tune ? own : e.previousElementSibling === tune && !own); // whatever is there: a box to copy from can stand in for Share
  if (copy()) $('clear').hidden = $('beat').parentElement.hidden = true; // they step aside, or there'd be no seeing that it's a link
  $('clear').disabled = bare;
  tune.textContent = bare ? 'First wall' : 'Next tune'; tune.title = bare ? 'The wall Free hang starts with' : `Next tune: ${TUNES[(at + 1) % TUNES.length][0]}`; tune.setAttribute('aria-label', bare ? 'First wall, the one Free hang starts with' : tune.title);
  if ((on === tune || on === share) && on.hidden && !newHere()) (own ? share : tune).focus({ preventScroll: true }); // one stands in for the other, for the keys too
  $('grip').hidden = !sel || !!telling;
  $('loose').hidden = !!sel || !!telling || mode !== 'free';
  $('say').hidden = !telling && (!!sel || mode === 'free');
  fitWords();
  for (const box of $('strip').querySelectorAll('[hidden] .copy')) box.dispatchEvent(new Event('blur')); // put away with its box still up: the button is back for the next time
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function openBoard(n) {
  mode = 'board'; id = String(Math.min(BOARDS.length, Math.max(1, n))); save.at = save.last = +id;
  start(unpack(BOARDS[+id - 1]));
  $('where').textContent = `Board ${id}`;
  greet();
}
function openDay(key, sent) { // today's, or a past day's by its key. sent: the day it was that a link was for
  mode = 'day'; id = key || today(); overdue = id < today() ? id : ''; save.at = overdue || 'day'; save.day[id] ??= {};
  start(unpack(DAILY[Math.max(0, dayNo(id)) % DAILY.length]));
  $('where').textContent = dayName(id);
  greet(sent !== id && sent);
}
// A day's board that was opened on its day is that day's, though it may be finished after midnight. Any other is late: its
// washers count, but not for the days running, and there's nothing to share.
const isLate = () => mode === 'day' && (overdue === id || daysAgo(id) > 1);
function openFree(whose = 'free', sent = '') { // their own wall, or the one that came by link: `sent` when it has just come
  mode = 'free'; id = save.at = whose;
  board = { drop: 5.5, can: { x: 10, y: BENCH }, fixed: [], bag: [], sol: [], washers: [] };
  reset();
  putUp([sent, kept(whose)].find(c => c && unpack(c)) ?? TUNES[0][1]);
  if (sent) { save[whose] = was; mine.set(whose, true); }
  keep();
  $('where').textContent = whose === 'guest' ? 'Sent wall' : 'Free hang';
  say('');
  offerAside(); dress();
  if (whose === 'guest') tell('Somebody sent you this wall. Press Keep dropping to hear it.' + (hasTools(save.free) ? ' Yours is still in Free hang.' : ''));
  layOut();
}
// What an address can ask for. #day=2026-12-24 comes after the text Share makes. Messages are read the next day, or in another
// time zone: for as long as that day's board is in the list it opens that one, late, and otherwise today's, and says that the
// text was about another. #w=… is a wall, and it never touches their own: it has a place of its own in the save, and stays
// there until the next one.
function fromLink() {
  const day = /^#day(?:=(.*))?$/.exec(location.hash), link = /^#w=(.*)/.exec(location.hash);
  if (!day && !link) return false;
  halt(); // before anything else changes: the ball may be in the can
  let code = '';
  if (link) try { code = decodeURIComponent(link[1].replace(/%.?$/, '')); } catch { /* not one of ours */ }
  if (!$('sheet').hidden) hide();
  const b = unpack(code);
  if (day) openDay(pastDays().find(key => key === day[1]), isDay(day[1]) && day[1]);
  else if (b && fitting(b.sol, { ...b, fixed: [] }, true).length) {
    openFree('guest', code);
    if (code.split('|').length < 6) tell('That link was cut short, so some of this wall may be missing.');
  } else { openFree(); tell('That link was cut short, so here’s your own wall.'); }
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* no history in here */ }
  return true;
}
function start(b) {
  board = b;
  reset();
  putUp(save.up[id] ?? '');
  dress();
}
const kept = whose => (whose === 'free' ? upIn(save) : save[whose]); // what's kept of that wall in Free hang
// The wall as a short string: only the tools on a board, and in Free hang the tin, the can and the time it keeps too.
const wall = () => mode === 'free' ? pack({ drop: board.drop, can: board.can, sol: up, beat: +$('beat').value }) : up.map(packTool).join();
function putUp(code) { // hang what one of those says, as far as it fits
  if (mode === 'free') { const b = unpack(code); board.drop = b.drop; board.can = b.can ?? board.can; $('beat').value = b.beat; showBeat(); up = fitting(b.sol, board, true); }
  else up = fitting(code.split(',').map(unpackTool), board);
  was = wall();
}
function fitting(list, b, any) { // the ones that are in the drawer (any number of each in Free hang) and that there's room for
  const on = [], bag = [...b.bag];
  for (const t of list) if (t && (any ? NAME[t.k] : bag.includes(t.k)) && !misfit(t, [...b.fixed, ...on], b.can)) { on.push(t); if (!any) bag.splice(bag.indexOf(t.k), 1); }
  return on;
}
function reset() {
  hush(); misses = 0; past = []; ahead = []; older = null; sel = null; drag = null; justDragged = false; cv.classList.remove('held'); phase = 'hang'; world = null; ball = null; chalk = null; trail = []; loose = back = null; jig.clear(); flying = []; canJig = canV = hop = 0; clearTimeout(popping);
  rain(false);
  $('result').hidden = true;
  snd.quiet();
}
function remember() {
  const now = wall();
  if (now === was) return;
  step(); was = now; store();
}
function step() { past.push(was); if (past.length > 200) past.shift(); ahead = []; }
function store() {
  if (id === 'free') { const at = save.freeAt; hangOwn(save, was); if (save.freeAt !== at && !aside?.whose) setAside(null); }
  else if (mode === 'free') save[id] = was; else save.up[id] = was;
  mine.set(id, true); keep();
}
// Everything that changes the wall goes through remember(), so this takes back any of it: hanging, moving, swinging,
// taking down and Clear, and in Free hang the tin, the can and the time between balls too.
function undo(back = true) {
  const [from, to] = back ? [past, ahead] : [ahead, past];
  if (drag || !from.length) return;
  halt();
  if (phase === 'won') { again(); sayAgain(); }
  const held = sel;
  const other = back && id === 'free' && aside?.wall === from.at(-1), here = was;
  to.push(was); putUp(from.pop()); store();
  if (other) setAside({ wall: here, whose: '' }); // they have changed places
  sel = held && (up.find(t => t.k === held.k && t.c === held.c && t.row === held.row) ?? null);
  if (falling()) refit();
  snd.thunk(); dress(); announce(`${back ? 'Undone' : 'Done again'}. ${plural(up.length, 'tool')} up.`);
}
// Another copy of the game may have kept something since: fold it in, and show it.
function catchUp() {
  const now = stored();
  if (!now || now === seen || damaged(now)) return;
  fold(save, now, mine); seen = now;
  showKept(); refill();
}
function showKept() { // the wall as it's kept now, if that isn't what's on the screen
  const now = mode === 'free' ? kept(id) || was : save.up[id] ?? was;
  if (now !== was && phase === 'hang' && !drag) { sel = null; step(); putUp(now); if (falling()) refit(); }
  dress();
}
// Google Drive (js/sync.js) brings what has been won on another device, and the wall from Free hang if that was changed there
// last. The wall that made way for it is put aside, and Undo brings it back the next time Free hang is opened, or straight
// away if it's open. It stays there until it has been offered and something has been done to the wall since. whose: 'here' or
// 'there' if it's one that they may be looking for, and '' once they've been told, or if it was only an older state.
const ASIDE = KEY + '.aside';
let aside = null;
function readAside(text) { try { aside = JSON.parse(text); } catch { aside = null; } if (typeof aside?.wall !== 'string') aside = null; }
readAside(stored(ASIDE));
function setAside(a) { if (!a && !aside) return; aside = a; try { if (a) localStorage.setItem(ASIDE, JSON.stringify(a)); else localStorage.removeItem(ASIDE); } catch { /* no room for it */ } }
function offerAside() {
  if (id !== 'free' || !aside) return;
  if (past.at(-1) !== aside.wall) past.push(aside.wall);
  if (!aside.whose || !$('sheet').hidden) return; // with the list open they'd miss it: hide() comes back here
  tell(aside.whose === 'here' ? 'This wall is from another device. Undo brings back the one that was here.' : 'Another device had a wall too. Undo hangs that one.'); setAside({ ...aside, whose: '' });
}
function fromDrive(file, at, other) {
  const done = () => (mode === 'board' ? isDone(id) : !!save.day[id]?.done), blank = unstarted() && !past.length, was = wins(save), before = done(), moved = takeIn(save, file, at);
  // One that's waiting to be offered isn't pushed out by another: nobody has seen what came between. Only one from here,
  // which may be nowhere else, goes before one from another device, because that device still has its own.
  if (other && (!aside || (other.whose === 'here' && aside.whose !== 'here')) && (moved || other.whose === 'there')) setAside(other);
  keep();
  if (wins(save) === was) { dress(); return; }
  showKept(); if (moved) offerAside();
  if (mode !== 'free' && phase === 'hang' && !drag) { if (blank && mode === 'board') openBoard(furthest() + 1); else if (done() !== before) greet(); } // a new phone starts where the old one got to
  refill();
}
// A phone keeps an installed game open for days. When it's looked at again and the date has moved on, somebody who had
// finished yesterday's board gets today's.
let asOf = today();
function newDay() {
  if (today() === asOf || drag || phase === 'run') return;
  asOf = today();
  if (mode === 'day' && id < asOf) {
    if (save.day[id]?.done) openDay();
    else { dress(); tell(`This is ${whichDay(id)}’s board. Today’s is in the list.`); }
  } else dress();
  refill();
}

// The first board, until it's done: whoever is on it may never have seen the game before.
const learning = () => mode === 'board' && id === '1' && save.got[1] === undefined;
const FOLLOW = 'Drag the wrench up onto its outline, then tap Drop.';
// A kind of tool is described once, by name, the first time it turns up; two new ones on a board take turns.
const unmet = () => board.bag.find(k => !save.met[k]);
const unstarted = () => !Object.keys(save.got).length && !Object.values(save.day).some(d => d.done); // nothing has gone in yet, anywhere
function introduce(k) { say(`${NAME[k]}. ${DOES[k]}`); save.met[k] = 1; }
function greet(sent) {
  // A chapter's first board is there to show its tool, so it says what that does until it's done.
  const fresh = (mode === 'board' && CHAPTERS.find(c => c.from === +id)?.kinds[0]) || unmet();
  const day = mode === 'day' ? save.day[id] : null, got = mode === 'board' ? save.got[id] : undefined, missing = 3 - bits((day ? day.got : got) ?? 0), still = `${NUMBER[missing]} washer${missing > 1 ? 's' : ''} still up there.`;
  if (got !== undefined) say(missing ? `You’ve done this one. ${still}` : 'You’ve done this one, washers and all.');
  else if (day && unstarted()) say(`Drag the tool${board.bag.length > 1 ? 's' : ''} up onto the wall, then tap Drop. The ball goes in the can.`); // a day's link is how some people find the game
  else if (sent) say(`That link was for ${dayName(sent)}’s board. This is today’s.`);
  else if (learning()) { say(FOLLOW); save.met.wrench = 1; }
  else if (isLate() && !day.done) say(`This was ${whichDay(id)}’s board. Its washers count, but it’s too late for days running.`);
  else if (id === '2') say('Pull the yellow handle, or tap the tool again, to swing it.');
  else if (day?.done) say(missing ? `You’ve had this one. ${still}` : 'You’ve had this one, washers and all.');
  else if (fresh) introduce(fresh);
  else if (id === '3') say('Stuck? The dashed button up top paints an outline where a tool goes.');
  else if (day) say('Everyone gets this board today.');
  else {
    const plates = board.fixed.filter(t => t.k === 'plate').length, taped = board.fixed.filter(t => t.k !== 'plate' && t.k !== 'shelf').length;
    say(`${NUMBER[board.bag.length]} ${board.bag.length === 1 ? 'tool' : 'tools'} to hang.${taped ? ` The taped one${taped > 1 ? 's stay' : ' stays'} put.` : plates ? ` The plate${plates > 1 ? 's stay' : ' stays'} put.` : ''}`);
  }
  keep(); sayLost(); layOut();
}
function sayAgain() { say('The chalk line is the run that worked.'); sayLost(); }
function sayLost() { if (lost === 'say') { lost = 'said'; say('This browser isn’t keeping your boards, so they’ll be gone when you close it.'); } }

// ---- The chest: drawer, buttons, words --------------------------------------------------------------------------

const left = k => board.bag.filter(x => x === k).length - up.filter(t => t.k === k).length;
let shelfOf = '';
function dress() { // everything outside the canvas
  if (sel || mode !== 'free') slider = '';
  const items = mode === 'free' ? [...[0, 1, 2, 3, 4].map(s => ({ k: 'wrench', s })), ...Object.keys(NAME).slice(1).map(k => ({ k }))] : [...new Set(board.bag)].map(k => ({ k }));
  const want = mode + items.map(i => i.k + (i.s ?? '')).join();
  const drawer = $('drawer');
  if (want !== shelfOf) {
    shelfOf = want;
    drawer.replaceChildren(...items.map(i => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.k = i.k; if (i.s !== undefined) b.dataset.s = i.s;
      const pic = icon(i, 56, 46); pic.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span'); name.textContent = i.s !== undefined ? MM[i.s] : NAME[i.k];
      b.append(pic, name);
      return b;
    }));
    drawer.scrollLeft = 0; makeReady();
  }
  for (const b of drawer.children) {
    const n = mode === 'free' ? 1 : left(b.dataset.k) - !!(drag?.fresh && drag.t.k === b.dataset.k), name = NAME[b.dataset.k];
    b.classList.toggle('out', n < 1);
    b.querySelector('i')?.remove();
    if (n > 1) { const i = document.createElement('i'); i.textContent = n; b.append(i); }
    b.setAttribute('aria-label', mode === 'free' ? `Hang a ${b.dataset.s !== undefined ? b.lastChild.textContent + ' ' : ''}${name.toLowerCase()}` : n < 1 ? `${name}: on the wall` : `Hang the ${name.toLowerCase()}, ${n} left`);
  }
  requestAnimationFrame(lay);

  const running = phase === 'run' && mode !== 'free';
  $('drop').textContent = running ? 'Stop' : 'Drop';
  $('drop').classList.toggle('stop', running);
  $('chest').classList.toggle('won', phase === 'won'); // the card lies over these
  $('strip').inert = $('tray').inert = phase === 'won';
  strip();
  if (sel) {
    const spec = TOOLS[sel.k];
    for (const b of $('grip').children) {
      if (b.dataset.do === 'back' || b.dataset.do === 'on') b.hidden = !spec.turn;
      if (b.dataset.do === 'flip') b.hidden = !spec.flip;
    }
    $('rain').hidden = mode !== 'free';
  }
  $('undo').disabled = !past.length;
  $('fresh').hidden = Object.keys(save.got).length < 3 || !!save.day[today()];
  $('hint').disabled = mode === 'free' || phase === 'won';
  const best = mode === 'board' ? save.got[id] : save.day[id]?.got;
  $('got').replaceChildren(...washersRow(best ?? 0));
  $('got').hidden = mode === 'free'; $('got').setAttribute('aria-label', `${bits(best ?? 0)} of 3 washers`);
  poke();
}
// What the first drag of each tool in the drawer will need, one tool at a time, whenever there's nothing else to do.
const idle = window.requestIdleCallback ?? (f => setTimeout(f, 60)); // Safari hasn't got it
let readying = 0;
function makeReady() {
  const mine = ++readying, list = [...$('drawer').children].map(b => take(b.dataset.k, b.dataset.s));
  const next = () => { if (mine !== readying || !list.length) return; if (drag || world) { setTimeout(next, 400); return; } painter.prepare(list.shift()); idle(next); };
  idle(next);
}
// When there's more in the drawer than fits, the last one in sight is cut in half, so nobody takes it for a full drawer,
// and the side with more fades.
function lay() {
  const d = $('drawer'), n = d.children.length, w = d.clientWidth, half = k => (w - 7 - 6 * k) / (k + 0.5); // how wide they are with k and a half in sight
  let k = 1; while (half(k + 1) >= 56) k++;
  d.style.setProperty('--tile', wideLayout.matches || n * 64 + 8 <= w ? '' : half(k) + 'px');
  const way = d.scrollWidth > w + 2 ? 'pan-x' : d.scrollHeight > d.clientHeight + 2 ? 'pan-y' : 'none'; for (const b of d.children) b.style.touchAction = way;
  fade();
}
function fade() {
  const d = $('drawer'), [at, more] = wideLayout.matches ? [d.scrollTop, d.scrollHeight - d.clientHeight] : [d.scrollLeft, d.scrollWidth - d.clientWidth];
  d.style.setProperty('--before', at > 3 ? '22px' : '0px'); d.style.setProperty('--after', more - at > 3 ? '22px' : '0px');
}
$('drawer').addEventListener('scroll', fade, { passive: true });
function washersRow(mask) {
  return [0, 1, 2].map(i => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 22 22'); s.setAttribute('class', 'w' + (mask >> i & 1 ? ' has' : ''));
    s.innerHTML = '<circle cx="11" cy="11" r="7"/>';
    return s;
  });
}

// ---- Hanging things ---------------------------------------------------------------------------------------------

const others = t => [...board.fixed, ...up.filter(x => x !== t)];
const fits = t => misfit(t, others(t), board.can);

function swing(t, by) { // to the next angle that fits, that way round
  const step = TOOLS[t.k].turn;
  if (!step) return;
  const was = t.r;
  for (let i = 1; i <= 24 / step; i++) {
    t.r = (was + by * step * i + 240) % 24;
    if (!fits(t)) break;
    if (i === 24 / step) t.r = was;
  }
  if (t.r === was) { refuse(t); tell('There’s no other way it can hang from there.'); return; }
  snd.thunk(); ring(t, 0.06); comeRound(t, RING[was]); moved(t);
}
function flip(t) {
  t.f = t.f ? 0 : 1;
  const why = fits(t);
  if (why) { t.f = t.f ? 0 : 1; refuse(t); tell(WONT[why]); return; }
  hung(t); moved(t);
}
const hung = t => { snd.thunk(); knock(t, 10); ring(t, 0.06); }; // it rocks on its hook and settles
const ring = (t, at) => { if (mode === 'free' && t.k === 'wrench') snd.note(t.s, at); }; // Free hang is an instrument, so there a wrench says its note when it's hung, swung or picked
const refuse = t => { snd.nope(); show(() => Object.assign(joggle(t), { v: 3.2, on: 'shake' })); };
function takeDown(t) { up = up.filter(x => x !== t); if (sel === t) sel = null; snd.thunk(); moved(); announce(`${capital(called(t))} taken down.`); }
function moved(t) {
  touched();
  if (t) { lastTurn[t.k] = { r: t.r, f: t.f }; announce(describe(t)); }
  remember();
  if (falling()) refit();
  dress();
}
// The nearest place to where it was let go that it fits, if there's one close by.
function settle(t, fx, fy, far = 1.7) {
  const at = [];
  for (let c = 0; c < COLS; c++) for (let row = 0; row < ROWS; row++) { const d = Math.hypot(c + 0.5 - fx, row + 0.5 - fy); if (d <= far) at.push([d, c, row]); }
  at.sort((a, b) => a[0] - b[0]);
  for (const [, c, row] of at) { const n = { ...t, c, row }; if (!misfit(n, others(t), board.can)) return n; }
  return null;
}
// The outlines that are painted for a tool like this one, where nothing's hanging yet and there's room.
const painted = () => mode === 'free' ? [] : board.sol.slice(0, save.lines[id] ?? 0);
const linesFor = t => painted().filter(o => o.k === t.k && !misfit(o, others(t), board.can));
const onto = (t, o) => ({ ...t, c: o.c, row: o.row, r: o.r, f: o.f });
// Where a tool goes if it's let go with its hook at fx, fy, or null. On an outline it takes the outline's swing as well,
// so that following the line is enough. One that's fresh out of the drawer does from anywhere near it, by the hook or by
// the middle. One that has been up goes one hole over if that's where it's put, so that can be tried.
function landing(t, fx, fy, fresh, no, far) {
  const lines = linesFor(t), [mx, my] = middleOf(t), on = (c, row) => lines.find(o => o.c === c && o.row === row);
  const off = o => { const [ox, oy] = middleOf(o), dx = o.c + 0.5 - fx, dy = o.row + 0.5 - fy; return Math.min(Math.hypot(dx, dy), Math.hypot(dx + ox - mx, dy + oy - my)); };
  const near = fresh && lines.filter(o => off(o) <= 1.6).sort((a, b) => off(a) - off(b))[0], own = near || on(t.c, t.row);
  if (own) return onto(t, own);
  const n = no ? settle(t, fx, fy, far) : { ...t }, there = n && on(n.c, n.row);
  return there ? onto(t, there) : n;
}
function take(k, s) { // a tool out of the drawer, in the hand
  const t = { k, c: 5, row: 6, r: 0, f: 0, ...(lastTurn[k] ?? { r: { wrench: 1, saw: 1, tape: 2, gun: 21, hammer: 0 }[k] ?? 0, f: 0 }) };
  if (s !== undefined) t.s = +s;
  return t;
}
function hangSomewhere(k, s) { // tapped, or picked with the keyboard: hang it on its outline, or near the middle
  if (mode !== 'free' && left(k) < 1) { goRound(1, up.filter(t => t.k === k)); return; }
  const t = take(k, s), line = linesFor(t)[0], n = line ? onto(t, line) : settle(t, 5, 6.5, 12);
  if (!n) { snd.nope(); tell('There’s no room for it.'); return; }
  halt(); if (phase === 'won') return;
  up.push(n); sel = n; hung(n); moved(n);
}
// With the keys: on to the next thing that's hanging, or the one before, and in Free hang the tin and the can as well.
function goRound(by, list = mode === 'free' ? [...up, 'tin', 'can'] : up) {
  if (!list.length || phase === 'won') return;
  halt(); if (phase === 'won') return; if (telling) hush();
  const at = list.indexOf(slider || sel), it = list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length];
  [sel, slider] = typeof it === 'string' ? [null, it] : [it, ''];
  touched(); if (sel) ring(sel); dress(); announce(describe(it));
}
function slide(by) { // the tin or the can, half a hole at a time, over whatever's in the way
  const can = slider === 'can';
  for (let x = (can ? board.can.x : board.drop) + by / 2; can ? x >= 1 && x <= 11 : x >= 0.5 && x <= 11.5; x += by / 2) {
    if (can && up.some(t => misfit(t, [], { x, y: BENCH }))) continue;
    if (can) board.can = { x, y: BENCH }; else board.drop = x;
    snd.thunk(); moved(); announce(describe(slider)); return;
  }
  snd.nope(); announce('That’s as far as it goes.');
}
const middleOf = t => { const [ux, uy] = heading(t), [x, y] = MIDDLE[t.k], m = t.f ? -1 : 1; return [x * ux - y * m * uy, x * uy + y * m * ux]; };

// Where the swing handle sits: just past the tool's far end.
const REACH = { wrench: 4.1, saw: 5.85, tape: 1.75, gun: 2.35, hammer: 4.35, elbow: 0 };
function handleOf(t) {
  if (TOOLS[t.k].turn !== 1) return null;
  const [x, y] = heading(t), d = t.k === 'wrench' ? [3.7, 4.1, 4.5, 5, 5.5][t.s ?? 1] : REACH[t.k];
  return [Math.min(W, Math.max(0, t.c + 0.5 + x * d)), Math.min(BENCH, Math.max(-0.6, t.row + 0.5 + y * d))];
}

// ---- Fingers and mice --------------------------------------------------------------------------------------------

const spot = e => { const r = cv.getBoundingClientRect(); return painter.toBoard(e.clientX - r.left, e.clientY - r.top); };
function find(x, y, slack) {
  let best = null, near = slack;
  for (const t of [...up, ...board.fixed]) { const d = away(t, x, y); if (d < near) { near = d; best = t; } }
  return best;
}
// A finger is as wide on a small wall as on a big one, where a hole is half as far across again. So what it needs is never
// less than so many pixels, whatever that comes to in holes: to take the handle, to take a tool, and to see what it's
// holding, which is that much above it.
const px = n => n / painter.cell, grasp = touch => touch ? Math.max(0.85, px(22)) : 0.5, slack = touch => touch ? Math.max(0.45, px(11)) : 0.2, lift = () => Math.min(2.2, Math.max(1.5, px(36)));
const offHandle = (x, y) => { const h = sel && handleOf(sel); return h ? Math.hypot(h[0] - x, h[1] - y) : 99; };
const missed = (e, x, y) => e.pointerType !== 'mouse' && offHandle(x, y) < px(34); // a finger that meant the handle: it doesn't let go of the tool
// A new first finger, or the mouse again, with something still in the hand: the end of that drag never came.
let byMouse = false;
for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, () => { snd.wake(); stir(); }, true); // browsers let some of these start the sound, and not the same ones
addEventListener('pointerdown', e => { byMouse = e.pointerType === 'mouse'; if (e.isPrimary) { callOff(); justDragged = false; } }, true);
cv.addEventListener('pointerdown', e => {
  if (e.button || drag) return;
  if (telling) hush();
  if (slider) { slider = ''; poke(); }
  const [x, y] = spot(e), touch = e.pointerType !== 'mouse';
  if (phase === 'won') { if (performance.now() - last.end < 350) return; again(); sayAgain(); } // that was meant for the ball, or a tool
  if (sel) {
    const far = offHandle(x, y), on = far > 0.45 && find(x, y, 0.01); // well off its middle, and on the tool beside it, or on this one: a short tool can be dragged by that end too
    if (far < grasp(touch) && !(up.includes(on) && (on !== sel || far > 0.85))) {
      // It turns as far as the finger goes round the hook, from wherever on the handle it was taken.
      const [ux, uy] = heading(sel), vx = x - sel.c - 0.5, vy = y - sel.row - 0.5, l = Math.hypot(vx, vy) || 1;
      drag = { swing: sel, from: sel.r, was: sel.r, cos: (vx * ux + vy * uy) / l, sin: (vx * uy - vy * ux) / l, sx: e.clientX, sy: e.clientY, id: e.pointerId };
      hold(e); return;
    }
  }
  if (mode === 'free') {
    if (y < 0.15 && Math.abs(x - board.drop) < 1.1) { drag = { tin: x - board.drop, from: board.drop, id: e.pointerId }; hold(e); return; }
    const c = board.can;
    if (Math.abs(x - c.x) < CAN.half + 0.15 && y > c.y - CAN.h - 0.1) { drag = { can: x - c.x, from: c, id: e.pointerId }; hold(e); return; }
  }
  const t = find(x, y, slack(touch));
  if (t && board.fixed.includes(t)) {
    sel = null; dress(); say(t.k === 'shelf' ? 'The shelf stays where it is.' : `Leave ${THE[t.k]}. ${t.k === 'plate' ? 'It’s screwed on.' : 'It’s taped there.'}`); knock(t, 5); snd.nope();
    return;
  }
  if (!t) { if (sel && !missed(e, x, y)) { sel = null; dress(); } return; }
  halt(); if (phase === 'won') return;
  drag = { t, had: sel === t, from: { c: t.c, row: t.row }, dx: x - t.c - 0.5, dy: y - t.row - 0.5, fx: t.c + 0.5, fy: t.row + 0.5, sx: e.clientX, sy: e.clientY, id: e.pointerId, moved: false, touch, far: 0 };
  sel = t;
  hold(e); dress();
});
// Bare wall lets go of a tool that's selected, and so does the red round the board.
addEventListener('pointerdown', e => {
  if (e.button || drag || (e.target !== $('stage') && e.target !== $('app')) || missed(e, ...spot(e))) return;
  if (telling) hush();
  if (sel || slider) { sel = null; slider = ''; dress(); }
});
function hold(e) { back = null; try { cv.setPointerCapture(e.pointerId); } catch { /* already gone */ } cv.classList.add('held'); touched(); poke(); }

$('drawer').addEventListener('pointerdown', e => {
  const b = e.target.closest('button');
  if (!b || e.button || drag) return;
  drag = { tray: b, id: e.pointerId, sx: e.clientX, sy: e.clientY, touch: e.pointerType !== 'mouse' };
});
$('drawer').addEventListener('click', e => { // a tap, or Enter
  const b = e.target.closest('button');
  if (b && !justDragged && !soon(e, 'board')) hangSomewhere(b.dataset.k, b.dataset.s);
});
$('drawer').addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) {
    if (!drag && e.target === cv && e.pointerType === 'mouse') { const [x, y] = spot(e), t = find(x, y, 0.2); cv.classList.toggle('over', !!t && !board.fixed.includes(t)); }
    return;
  }
  const [x, y] = spot(e);
  if (drag.tray) {
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.hypot(dx, dy) < 7 || (drag.touch && drag.tray.style.touchAction === (Math.abs(dx) > Math.abs(dy) ? 'pan-x' : 'pan-y'))) return; // that's a scroll
    const { k, s } = drag.tray.dataset;
    if (mode !== 'free' && left(k) < 1) { drag = null; return; }
    halt(); if (phase === 'won') { drag = null; return; }
    const t = take(k, s), [mx, my] = middleOf(t);
    drag = { t, fresh: true, dx: mx, dy: my + (drag.touch ? lift() : 0), id: drag.id, moved: true };
    sel = null; justDragged = true; back = null;
    dress();
  }
  if (drag.t) {
    if (!drag.fresh) {
      const far = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
      if (!drag.moved && far < 6) return;
      drag.far = Math.max(drag.far, Math.min(1, far / 40));
    }
    if (!drag.moved) { drag.moved = true; if (falling()) refit(); }
    // From the drawer a tool is held a hole and a half above the finger, or more on a small wall, to be seen. One that's up
    // already rises to there as it's pulled away.
    drag.fx = x - drag.dx; drag.fy = y - drag.dy - (drag.touch && !drag.fresh ? lift() * drag.far * drag.far * (3 - 2 * drag.far) : 0);
    drag.out = e.clientY > $('chest').getBoundingClientRect().top + 30 && !wideLayout.matches || x < -1.4 || x > W + 1.4;
    drag.t.c = Math.min(COLS - 1, Math.max(0, Math.round(drag.fx - 0.5))); drag.t.row = Math.min(ROWS - 1, Math.max(0, Math.round(drag.fy - 0.5)));
    drag.no = fits(drag.t);
    // At the edges a long tool can be several holes from where it fits: it slides in from the frame to there.
    const onWall = x > VIEW.x && x < VIEW.x + VIEW.w && y > VIEW.y && y < VIEW.y + VIEW.h;
    drag.to = landing(drag.t, drag.fx, drag.fy, drag.fresh || learning(), drag.no, onWall && (drag.no === 'off' || drag.no === 'hook') ? 5 : undefined);
    drag.bad = !drag.to && onWall; // red: it can't go there
  } else if (drag.swing) {
    if (!drag.going && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    drag.going = true;
    const t = drag.swing, fx = x - t.c - 0.5, fy = y - t.row - 0.5, l = Math.hypot(fx, fy), vx = fx * drag.cos - fy * drag.sin, vy = fx * drag.sin + fy * drag.cos;
    if (l > 0.4) {
      let best = -9, r = t.r;
      RING.forEach(([a, b], i) => { const d = (a * vx + b * vy) / Math.hypot(a, b) / l; if (d > best) { best = d; r = i; } });
      if (r !== t.r) { t.r = r; drag.no = fits(t); if (!drag.no) { drag.was = r; snd.thunk(); if (falling()) refit(); } }
    }
  } else if (drag.tin !== undefined) board.drop = Math.min(11.5, Math.max(0.5, Math.round((x - drag.tin) * 2) / 2));
  else if (drag.can !== undefined) {
    const c = { x: Math.min(11, Math.max(1, Math.round((x - drag.can) * 2) / 2)), y: BENCH };
    drag.block = c.x !== board.can.x && up.find(t => misfit(t, [], c)); // what's in its way
    if (drag.block) { if (!drag.told) snd.nope(); drag.told = true; }
    else if (c.x !== board.can.x) { board.can = c; if (falling()) refit(); }
  } else if (drag.beat) {
    const stops = Math.round((e.clientX - drag.sx) / STOP); if (stops) drag.slid = true;
    if (drag.slid) setBeat(drag.beat - stops / 10); // the short times are on the right
  }
  poke();
});
function letGo(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null; cv.classList.remove('held');
  if (d.tray) return;
  if (d.beat) {
    if (cancelled) setBeat(d.beat); else if (!d.slid) setBeat(d.beat + (e.clientX < knob() ? 0.1 : -0.1));
    remember(); dress(); clearTimeout(reading); reading = setTimeout(() => { $('big').hidden = true; }, cancelled ? 0 : 700); // long enough to read what a tap has made it
    return;
  }
  if (d.swing) {
    const t = d.swing, bad = !cancelled && fits(t);
    if (!d.going && !cancelled) { swing(t, 1); return; } // a tap on the handle is one on the tool
    if (cancelled) t.r = d.from; else if (bad) { const at = RING[t.r]; t.r = d.was; snd.nope(); comeRound(t, at); } else if (t.r !== d.from) ring(t);
    moved(t); if (bad) tell(WONT[bad]);
    return;
  }
  if (d.t) {
    const t = d.t;
    if (!d.moved) { if (d.had && TOOLS[t.k].turn && !cancelled) swing(t, 1); else { if (!cancelled) ring(t); dress(); } return; } // tapped again: swing it one hole on
    if (cancelled) { if (d.fresh) dress(); else { Object.assign(t, d.from); moved(t); } return; }
    if (d.out) { if (d.fresh) dress(); else takeDown(t); return; }
    if (d.to) { Object.assign(t, d.to); if (d.fresh) up.push(t); sel = t; hung(t); moved(t); return; }
    snd.nope(); show(() => { back = { ...d, t: { ...t }, real: t, bad: false, done: 0 }; });
    if (!d.fresh) Object.assign(t, d.from); sel = null; moved(); if (WONT[d.no]) tell(WONT[d.no]);
    return;
  }
  if (cancelled) { if (d.tin !== undefined) board.drop = d.from; else board.can = d.from; }
  moved();
}
function callOff() { if (drag) letGo({ pointerId: drag.id }, true); } // whatever's in the hand goes back where it was
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => { letGo(e, type === 'pointercancel'); if (!drag) setTimeout(() => { justDragged = false; }, 0); }); // after the click
// A mouse leaves the focus on what it pressed. A button would then keep Space for itself, and the wall would draw a ring
// round the whole board at the next key. Somebody who got there with Tab keeps their place.
for (const type of ['pointerup', 'click']) addEventListener(type, e => { if (byMouse && (e.detail || type === 'pointerup') && document.activeElement?.matches('#app button, #wall')) document.activeElement.blur(); });

$('say').addEventListener('click', hush); // read it already
$('onward').addEventListener('click', e => { if (soon(e, 'board')) return; mark('board'); if (+id === BOARDS.length) open(); else { openBoard(+id + 1); if (!e.detail) toWall(); } });
$('grip').addEventListener('click', e => {
  const b = e.target.closest('[data-do]');
  if (!b || !sel) return;
  halt();
  ({ back: () => swing(sel, -1), on: () => swing(sel, 1), flip: () => flip(sel), down: () => {
    const { k, s } = sel, tile = [...$('drawer').children].find(b => b.dataset.k === k && (b.dataset.s === undefined || +b.dataset.s === s)); takeDown(sel);
    if (!byMouse || !e.detail) tile?.focus({ preventScroll: true }); // the button that was pressed has gone. (With a mouse, Space would hang it again.)
  } })[b.dataset.do]();
});
const toWall = () => cv.focus({ preventScroll: true }); // for the keys, from a button that has gone
// With a tool in one hand, the other can't press anything. (A key can, and on some phones a second finger.)
$('app').addEventListener('click', e => { if (drag) { e.stopPropagation(); e.preventDefault(); } }, true);
// Somebody going for Stop with Space as the card comes up, or still holding it down from the drop, would press the button
// that has just appeared, and never see the card. So that one is spent. Its keyup is too, because some browsers press a
// button with that.
let spent = false;
addEventListener('keyup', e => { if (e.key === ' ' && spent) { spent = false; e.preventDefault(); } });
addEventListener('keydown', e => {
  if (!e.repeat) spent = false;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && $('sheet').hidden) { e.preventDefault(); undo(!e.shiftKey); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$('sheet').hidden) { if (e.key === 'Escape') shut(); return; }
  const onButton = e.target.closest?.('button, input:not(#beat), a'); // Space means nothing to a slider
  const k = e.key.toLowerCase(), go = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (drag) { if (k === 'escape') callOff(); if (k.length === 1 || go) e.preventDefault(); return; }
  if (k === ' ' && phase === 'won' && (e.repeat || performance.now() - last.end < 350)) { spent = true; e.preventDefault(); return; }
  if (k === ' ' && !onButton) { spent = true; e.preventDefault(); if (e.repeat && mode !== 'free') return; press(); return; }
  if (k === 'h') return $('hint').click();
  if (k === 'm') return $('sound').click();
  if (k === 'escape') { if (sel || slider) { sel = null; slider = ''; dress(); } else stop(); return; }
  if (k === '[' || k === ']' || k === 'n') { goRound(k === '[' ? -1 : 1); return; }
  if (slider && go?.[0] && !e.target.closest?.('input')) { e.preventDefault(); slide(go[0]); return; }
  if (!sel) return;
  if (go && !e.target.closest?.('input')) {
    e.preventDefault(); halt();
    const n = { ...sel };
    // Over anything in the way, to the next place it fits.
    for (let i = 1; i < 15; i++) { n.c = sel.c + go[0] * i; n.row = sel.row + go[1] * i; if (!misfit(n, others(sel), board.can)) { sel.c = n.c; sel.row = n.row; hung(sel); moved(sel); return; } }
    refuse(sel); announce('There’s nowhere for it that way.');
  } else if (k === 'r') { halt(); swing(sel, 1); } else if (k === 'e') { halt(); swing(sel, -1); } else if (k === 'f' && TOOLS[sel.k].flip) { halt(); flip(sel); } else if (k === 'delete' || k === 'backspace') { halt(); takeDown(sel); }
});

// ---- Dropping the ball -------------------------------------------------------------------------------------------

// A frame's worth of steps is worked out at once, so each knock is heard at its own place in the frame, and all of it one
// frame late. That's as long as the longest one lately, so that a tune keeps its time when the frames don't.
let late = 0, due = 0; // due: when the step that's being worked out is heard
function heard(kind, i, surface, speed, b) {
  if (kind === 'washer') { snd.washer(bits(b.got) - 1, due); show(() => flying.push({ x: board.washers[i][0], y: board.washers[i][1], t: 0 })); return; }
  if (kind === 'in') { if (mode === 'free') snd.tonk(due); else snd.landed(b.got === 7, due); show(() => { canV = 2.6 * Math.sign(b.vx || 1); hop = 0.215; }); return; } // and it hops again, less, with the second rattle in snd.landed()
  if (speed < 0.9) { const v = Math.hypot(b.vx, b.vy); if (v > rolled) { rolled = v; rolledOn = surface; } return; }
  snd.hit(kind === 'ball' ? kind : surface, speed, i >= 0 ? world.tools[i] : null, i, due);
  if (i >= 0) knock(world.tools[i], speed);
  if (kind === 'can') { if (b.state === 'fall') rim = true; show(() => { canV += Math.sign(b.vx || 1) * Math.min(1, speed * 0.08); }); }
}
// How a tool stands off from where it hangs: j.a in radians, back to nothing on a spring. It rocks a little when it's
// struck. The slow spring brings something that has a long way to come straight home, and no further.
const SPRING = { rock: [900, 16], shake: [1500, 9], slow: [150, 24.5] }; // shake: three quick rocks, for no
const joggle = t => { const j = jig.get(t) ?? { a: 0, v: 0, on: 'rock' }; jig.set(t, j); return j; };
function knock(t, speed) { show(() => { joggle(t).v += (Math.random() < 0.5 ? -1 : 1) * Math.min(1.7, speed * 0.13); }); }
function comeRound(t, [x, y]) { show(() => { // from pointing that way
  const [ux, uy] = heading(t), j = joggle(t);
  j.a += Math.atan2(ux * y - uy * x, ux * x + uy * y); j.on = Math.abs(j.a) > 0.52 ? 'slow' : 'rock';
}); }
const hammersHome = () => { for (const h of world.hammers) comeRound(h.t, [h.x, h.y]); };

// Long bounces are the point of Free hang, so a ball gets longer there before it's called stuck.
// A tool that's off the wall, in the hand, isn't in their way.
function newWorld() {
  const w = new World({ tools: [...board.fixed, ...up.filter(t => !(drag?.moved && t === drag.t))], can: board.can, washers: board.washers, onHit: heard, maxT: mode === 'free' ? 20 : undefined });
  for (const h of w.hammers) h.r = h.t.r; // the angle it was let go at
  return w;
}
// The wall has changed while balls are falling in Free hang. A hammer that nobody touched swings on from where it is.
function refit() {
  const was = world; world = newWorld(); world.balls = was.balls; world.t = was.t;
  for (const h of world.hammers) { const o = was.hammers.find(o => o.px === h.px && o.py === h.py && o.r === h.r && o.m === h.m); if (o) Object.assign(h, { x: o.x, y: o.y, w: o.w }); }
}
const falling = () => mode === 'free' && world;

// The big button turns into another one under the thumb: Drop into Stop, Stop into the card, Next board into Drop. So a
// tap that comes in the same breath as the last one was meant for what was there before, and does nothing. Keys say
// what they mean, and have no detail.
const last = { board: -1e9, drop: -1e9, end: -1e9 }; // when a board was opened with a tap, a ball dropped, and a run ended
const mark = what => { last[what] = performance.now(); };
const soon = (e, what, ms = 350) => e.detail > 0 && performance.now() - last[what] < ms;

const LONG = Math.round(8 / DT); // no board's own answer takes this long, and few runs that take longer come to anything
function press() {
  if (mode === 'free') {
    if (!world) world = newWorld();
    if (world.balls.length < 40) { world.drop(board.drop); snd.leave(); }
    poke(); return;
  }
  if (phase === 'run') { stop(); return; }
  if (phase === 'won') again();
  older = chalk; loose = back = null; jig.clear();
  sel = null; phase = 'run'; over = 0; trail = []; steps = 0; acc = 0; rim = false;
  save.drops[id] = (save.drops[id] ?? 0) + 1; keep();
  world = newWorld(); ball = world.drop(board.drop); snd.leave(); mark('drop');
  trail.push([ball.x, ball.y]);
  say('');
  dress();
}
$('drop').addEventListener('click', e => { if (soon(e, 'board') || soon(e, 'end') || (phase === 'run' && soon(e, 'drop', 300))) return; press(); });

// The card comes up most of a second after the ball has gone in. Whatever is done in between, it's a win: so halt() can
// end in the card, and whoever goes on after it looks at phase first.
const landed = () => phase === 'run' && ball?.state === 'can';
function halt() { // stop the run where it is, and leave its chalk line
  if (telling) hush();
  if (mode === 'free' || phase !== 'run') return;
  if (landed()) { done(); return; }
  if (steps >= LONG) say('');
  hammersHome();
  phase = 'hang'; chalk = trail; world = null; ball = null; snd.quiet(); dress();
}
function stop() { // the same, by somebody who meant to, and has nothing else in hand
  if (phase !== 'run') return;
  halt(); if (phase === 'hang') say('Stopped. The chalk line is how far it got.');
}
function done() { // the ball has stopped being interesting
  const b = ball, state = b.state, [x] = trail[trail.length - 1]; // the ball has rolled on since it landed
  const seat = state === 'stuck' && under(b);
  mark('end');
  hammersHome();
  if (state !== 'can') {
    const { tools } = world; loose = { world, ball: b, t: 0, acc: 0 };
    world.onHit = (kind, i, surface, speed) => { if (kind !== 'washer' && speed >= 0.9) snd.hit(surface, speed, tools[i], i, due); };
  }
  chalk = trail; world = null; ball = null; snd.quiet();
  if (state === 'can') return won(b);
  phase = 'hang';
  const miss = Math.abs(x - board.can.x) - CAN.half, news = unmet();
  const [line] = board.sol, there = learning() && up.find(t => t.c === line.c && t.row === line.row);
  if (learning() && there?.r !== line.r) say(there ? 'Tap the wrench, then pull the yellow handle until it fills the outline.' : FOLLOW);
  else if (state === 'stuck') say(seat?.k === 'magnet' || b.near > 0 && b.near < 1.4 ? 'The magnet’s keeping that one.' : seat ? `It’s sitting on ${board.fixed.includes(seat) && board.bag.includes(seat.k) ? THE[seat.k].replace('the', 'the taped') : THE[seat.k]}.` : 'It isn’t going anywhere.');
  else if (rim) say('Off the can. So close.');
  else if (board.can.y === BENCH && miss < 1.6) say('Just wide. The chalk line is where it went.');
  else if (news) { introduce(news); keep(); }
  else say(save.drops[id] < 3 ? 'On the bench. The chalk line is where it went.' : `On the bench, ${plural(Math.max(1, Math.round(miss)), 'hole')} ${x < board.can.x ? 'left' : 'right'} of the can.`);
  const more = nudge(++misses, news !== unmet()); if (more) say(`${$('say').textContent.replace(' The chalk line is where it went.', '')} ${more}`); // they know that by now, and there's to be room for the button
  dress();
}
// After a few misses in a row, a second sentence, once each. Never the answer: a way to look at the board, what the washers
// show, the outlines, or leaving it for now.
const nextOpen = () => +id < BOARDS.length && isOpen(+id + 1);
function nudge(n, introduced) { // introduced: a tool has just been, and there isn't room for the longest of these after that
  const lines = save.lines[id] ?? 0;
  if (learning()) return '';
  if (n === 3 && !introduced && up.length === board.bag.length && lines < board.sol.length && board.fixed.some(t => t.k !== 'plate' && t.k !== 'shelf')) return 'Try a drop with nothing hung, to see what’s already there.';
  if (n === 5 && lines < board.sol.length) return 'The washers hang along one way through.';
  if (n === 8 && !lines) { show(() => { $('hint').classList.remove('look'); $('hint').offsetWidth; $('hint').classList.add('look'); }); return 'The dashed button paints an outline where a tool goes.'; }
  if (n === 12 && mode === 'board' && nextOpen()) return `You can leave it for now: the next ${isOpen(+id + 2) && +id + 2 <= BOARDS.length ? 'boards are' : 'board is'} open.`;
  return '';
}
function under(b) { // what it's sitting on: of the tools it's touching, the one that has it from lowest down
  const near = [];
  world.tools.forEach((t, i) => {
    const h = world.hammers.find(h => h.i === i);
    for (const [ax, ay, bx, by, r] of pieces(t, h && [h.x, h.y])) {
      const vx = bx - ax, vy = by - ay, f = Math.max(0, Math.min(1, ((b.x - ax) * vx + (b.y - ay) * vy) / (vx * vx + vy * vy || 1))), dx = b.x - ax - f * vx, dy = b.y - ay - f * vy, d = Math.hypot(dx, dy);
      if (d < r + R + 0.3) near.push({ t, gap: Math.max(0.05, d - r - R), y: b.y - dy + dy / d * r });
    }
  });
  return near.sort((a, b) => a.gap - b.gap || b.y - a.y)[0]?.t;
}

function won(b) {
  phase = 'won'; older = null; misses = 0;
  lastGot = b.got;
  const n = save.drops[id] ?? 1, got = b.got, spare = board.bag.length - up.length, first = mode === 'board' ? save.won[id] : 0;
  const best = mode === 'board' ? save.got[id] : save.day[id]?.got, more = best !== undefined && bits(got) > bits(best) ? ` ${NUMBER[bits(got)]} washer${bits(got) > 1 ? 's' : ''}${upFrom(bits(best))}.` : '';
  const most = save.spare[id], fewer = spare > most; // than on any win before: the first one that's kept says nothing
  if (most === undefined || fewer) save.spare[id] = spare;
  const firstTime = mode === 'board' && !isDone(id), had = tally().washers, clean = Object.values(save.got).every(g => g === 7);
  if (mode === 'board') { firstWin(save, id); if (firstTime || bits(got) > bits(best)) save.got[id] = got; }
  else {
    const { late, ...d } = save.day[id] ?? {}; // done again on its day, when they've flown back to where it's still that day, it isn't late any more
    save.day[id] = { ...d, ...(isLate() && (late || !d.done) && { late: true }), done: true, drops: d.drops ?? n };
    if (d.got === undefined || bits(got) > bits(d.got)) Object.assign(save.day[id], { got, best: n, lines: save.lines[id] ?? 0 });
  }
  // The last board missing from a chapter, the last of them all, and the last washer each get a line of their own, once.
  const all = tally(), here = mode === 'board' && chapterOf(+id), part = here && tally(here), everyBoard = firstTime && all.done === all.of, everyWasher = all.washers > had && all.washers === 3 * all.of;
  const chapter = firstTime && part.done === part.of && !everyBoard, on = chapter && [...CHAPTERS.filter(c => c.from > here.to), ...CHAPTERS].find(c => tally(c).done < tally(c).of);
  const score = ({ washers, of }) => washers === 3 * of ? `All ${of} boards, all ${3 * of} washers.` : `${of} boards, ${washers} of ${3 * of} washers.`;
  const ending = everyBoard ? ['That’s every board.', score(all)] : everyWasher ? ['That’s every washer.', score(all)] : chapter && [`That’s ${theChapter(here)}.`, score(part), here === CHAPTERS[0] && !Object.keys(save.day).length ? 'Today’s board is in the list too, a new one every day.' : ''];
  const missing = 3 - bits(got), extras = missing && !ending && mode === 'board' && !save.met.washers && clean; // the first time one is left up there
  if (extras) save.met.washers = 1;
  keep(); dress();
  if (!keeping) lost ||= 'say';
  const late = isLate(), gone = mode === 'day' && id < today(), run = mode === 'day' && !late ? streak() : 0; // gone: it's past midnight
  const newcomer = mode === 'day' && !Object.keys(save.got).length; // the boards that show how it all works are still to come
  const lines = missing && !newcomer && !save.lines[id] ? ' The outlines go past all three.' : ''; // before what there might be no room for
  const bitsOf = [n === 1 ? 'First drop' : `Drop ${n}`, spare ? `with ${spare === 1 ? 'a tool' : spare + ' tools'} to spare${fewer ? upFrom(most) : ''}` : ''].filter(Boolean).join(', ') + '.' + (more || (first && !lines && !fewer ? ` First time: drop ${first}.` : ''));
  const next = mode === 'day' && !late ? lines + (run > 1 ? ` ${run} days running.` : '') + (gone ? ' Today’s board is up.' : more || lines ? '' : ' There’s a new one tomorrow.') : (missing && !more ? ` ${NUMBER[missing]} washer${missing > 1 ? 's' : ''} still up there.${extras ? missing > 1 ? ' They’re extras.' : ' It’s an extra.' : ''}` : '') + lines;
  const box = $('result');
  box.innerHTML = '<div><h2></h2><p></p><div class="row"></div></div><div class="go"></div>';
  box.querySelector('h2').textContent = ending ? ending[0] : missing ? 'In the can.' : 'In the can, washers and all.';
  box.querySelector('p').textContent = ending ? [ending[2] ? '' : bitsOf, ...ending.slice(1)].join(' ').trim() : bitsOf + next; // there isn't room for all three
  box.classList.toggle('long', !!ending[2] || (missing && box.querySelector('p').textContent.length > 60)); // more to say than usual
  box.querySelector('.row').append(...washersRow(got));
  show(() => popIn(box.querySelectorAll('.has')));
  const go = box.querySelector('.go'), btn = (text, cls, f) => { const x = document.createElement('button'); x.type = 'button'; x.className = cls; x.textContent = text; x.addEventListener('click', e => { if (soon(e, 'end')) return; mark('board'); f(e); if (!e.detail && phase === 'hang' && $('sheet').hidden) toWall(); }); go.append(x); return x; };
  const toBoard = cls => { const n = newcomer ? 1 : lastBoard(); return btn(newcomer ? 'Board 1' : `${n === save.last ? 'Back' : 'On'} to board ${n}`, cls, () => openBoard(n)); }, toDay = cls => btn('Today’s board', cls, () => openDay());
  const onlyBoards = late && save.day[today()]?.done; // after a late one: today's, if that's still to do
  const main = mode === 'day' ? onlyBoards ? toBoard('big') : late ? toDay('big') : btn('Share', 'big', shareDay) : chapter ? btn(`${on.from > here.to ? 'On' : 'Back'} to the ${NAME[on.kinds[0]]?.toLowerCase() ?? 'whole shop'}`, 'big', () => { let n = on.from; while (isDone(n)) n++; openBoard(n); }) : everyBoard || everyWasher || +id === BOARDS.length ? btn('All boards', 'big', () => open()) : btn('Next board', 'big', () => openBoard(+id + 1));
  if (newcomer && !onlyBoards) toBoard('plain');
  else if (gone && !late && !missing) toDay('plain');
  else if (mode === 'day' && !missing && !onlyBoards) toBoard('plain');
  else btn(missing && !ending ? 'Try for more' : 'Again', 'plain', () => { again(); sayAgain(); });
  box.hidden = false;
  announce(`${box.querySelector('h2').textContent} ${box.querySelector('p').textContent}`);
  main.focus({ preventScroll: true });
}
// The washers it caught turn up on the card one after another, each with its note.
let popping = 0;
function popIn(list, n = 0) {
  if (!n) list.forEach((w, i) => { w.classList.add('pop'); w.style.setProperty('--wait', 0.3 + i * 0.12 + 's'); });
  if (n < list.length) popping = setTimeout(() => { snd.washer(n); popIn(list, n + 1); }, n ? 120 : 300);
}
function again() { clearTimeout(popping); phase = 'hang'; $('result').hidden = true; dress(); }
function streak() { // days running up to today, or to yesterday while today's is still to do. One that was done late isn't one of them
  let n = 0;
  for (const d = new Date(today() + 'T12:00'); ; d.setDate(d.getDate() - 1)) { const day = save.day[keyOf(d)]; if (day?.done && !day.late) n++; else if (keyOf(d) !== today()) return n; }
}

async function send(text, url, button) {
  const all = text + '\n' + url;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text: all }); return; } catch (err) { if (err.name === 'AbortError' || err.name === 'InvalidStateError') return; } } // closed again, or tapped twice
  try { await navigator.clipboard.writeText(all); button.dataset.words ??= button.textContent; button.textContent = 'Copied'; clearTimeout(+button.dataset.timer); button.dataset.timer = setTimeout(() => { button.textContent = button.dataset.words; }, 1500); } catch { // not allowed to copy (a framed page, say): leave it out to be copied by hand
    const box = document.createElement('input'); box.className = 'copy'; box.readOnly = true; box.value = all.replace('\n', ' '); box.setAttribute('aria-label', 'Copy this');
    box.addEventListener('blur', () => { box.replaceWith(button); strip(); }, { once: true });
    button.replaceWith(box); strip(); box.focus(); box.select(); box.scrollLeft = 0; // all of it, from where it starts
  }
}
// People compare these, so the drops and the washers have to be the same run's, or say that they aren't.
function shareDay(e) {
  const d = save.day[id], got = bits(d.got), row = '🟡'.repeat(got) + '⚪'.repeat(3 - got), lines = d.lines ?? save.lines[id] ?? 0;
  const how = d.best === d.drops ? `${row} in ${plural(d.drops, 'drop')}` : `in the can on drop ${d.drops}, ${row}${d.best ? ` on drop ${d.best}` : ''}`; // a day done before best was kept hasn't got one
  send(`Hang Time, ${dayName(id, true).split(',')[0]} ${dayName(id)}: ${how}${lines ? `, with ${plural(lines, 'outline')}` : ''}`, `${SITE}#day=${id}`, e.currentTarget);
}
$('tellday').firstElementChild.addEventListener('click', shareDay);

$('undo').addEventListener('click', () => { undo(); });
// Whether a tool like this one already hangs just there. An elbow turned a quarter and flipped is the same shape, so it's
// the shape that counts.
const lies = t => pieces(t).map(([ax, ay, bx, by]) => [[ax, ay], [bx, by]].map(p => p.map(v => Math.round(v * 100)).join()).sort().join()).sort().join(' ');
const filled = o => up.some(t => t.k === o.k && lies(t) === lies(o));
$('hint').addEventListener('click', () => {
  if (mode === 'free' || phase === 'won') return;
  halt(); if (phase === 'won') return;
  sel = null;
  const from = save.lines[id] ?? 0, next = board.sol.findIndex((o, i) => i >= from && !filled(o)), n = next < 0 ? from : next; // what's hung right already gets its outline too, and one that says something new comes with it
  if (n >= board.sol.length) say('Every tool has its outline now.');
  else { save.lines[id] = n + 1; say(`Painted an outline for ${THE[board.sol[n].k]}.`); announce(`Painted an outline. ${describe(board.sol[n])}.`); keep(); }
  dress(); $('say').hidden = false;
});
const showSound = () => $('sound').setAttribute('aria-pressed', save.sound);
$('sound').addEventListener('click', () => { save.sound = !save.sound; snd.setSound(save.sound); if (save.sound) { snd.wake(); snd.thunk(); } showSound(); keep(); });

// ---- Free hang ---------------------------------------------------------------------------------------------------

// Keep dropping has a button in the strip and a small one beside the swing buttons, which stand there while a tool is
// selected: most of the time, to somebody who's making a tune.
const drips = document.querySelectorAll('.drip');
function rain(yes) { dripping = yes; for (const b of drips) b.setAttribute('aria-pressed', yes); stayUp(); }
for (const b of drips) b.addEventListener('click', () => { touched(); rain(!dripping); if (dripping) { if (!world) world = newWorld(); nextDrip = world.t; } poke(); });
// A phone that's left alone goes to sleep, and the tune with it. So while balls keep dropping and the game is in sight the
// phone is asked to stay awake, for ten minutes after the last touch and no longer, to spare the battery. Coming back to the
// game counts as a touch. Not every browser can ask, and any phone may say no: then it goes to sleep as it always has.
const AWAKE = 10 * 60000; // ms
let lock = null, asking = 0, stirred = 0, doze = 0; // asking: 1 while the phone is being asked, 2 if there's been another touch since
function stir() { stirred = performance.now(); if (dripping) stayUp(); }
async function stayUp() {
  clearTimeout(doze);
  const left = dripping && !document.hidden ? stirred + AWAKE - performance.now() : 0, had = lock;
  if (left <= 0) { lock = null; try { await had?.release(); } catch { /* it has gone already */ } return; }
  doze = setTimeout(stayUp, left);
  if (had) return;
  if (asking) { asking = 2; return; }
  asking = 1;
  let got = null;
  try { got = lock = await navigator.wakeLock.request('screen'); got.addEventListener('release', () => { if (lock === got) lock = null; }); } catch { /* it can't, or it won't */ }
  const again = got || asking === 2; asking = 0;
  if (again) stayUp(); // the balls may have been stopped meanwhile, or the touch that counts has only come now
}
function showBeat() {
  const s = (+$('beat').value).toFixed(1); $('secs').textContent = $('big').textContent = s + ' s'; $('beat').setAttribute('aria-valuetext', s + ' seconds');
  if (dripping) nextDrip = Math.min(nextDrip, Math.max(world.t, lastDrip + +s)); // a shorter time counts from the last ball, not from the next
}
$('beat').addEventListener('input', showBeat);
$('beat').addEventListener('change', () => { remember(); dress(); });
// The slider's 21 stops are a fingertip or two across. So with a finger it isn't where on the slider that counts but how far
// it has gone, STOP pixels for each tenth of a second, and it can go on past the ends. A tap is one tenth, towards the
// finger. The seconds stand large above it meanwhile, out from under the finger. A mouse, the keys and a screen reader have
// the slider as the browser makes it.
const STOP = 9;
let reading = 0;
function setBeat(s) { const v = Math.min(2.4, Math.max(0.4, Math.round(s * 10) / 10)); if (v !== +$('beat').value) { $('beat').value = v; showBeat(); } }
const knob = () => { const r = $('beat').getBoundingClientRect(); return r.right - 8 - (r.width - 16) * (+$('beat').value - 0.4) / 2; }; // the middle of the round thing on it, which is 16 px wide
$('beat').addEventListener('touchstart', e => e.preventDefault(), { passive: false }); // or the browser would move it as well
$('beat').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' || e.button || drag) return;
  e.preventDefault(); // the same, for a pen
  drag = { beat: +$('beat').value, sx: e.clientX, id: e.pointerId };
  clearTimeout(reading); $('big').hidden = false; poke();
});
$('clear').addEventListener('click', e => { up = []; moved(); announce('Cleared.'); if (!e.detail) $('tune').focus({ preventScroll: true }); }); // there's nothing more to clear
$('tune').addEventListener('click', () => {
  catchUp(); // somebody may have hung something in another tab
  const at = tuneOf(was); if (up.length && at < 0) return;
  const [name, code] = TUNES[(at + 1) % TUNES.length];
  step(); putUp(code); store();
  // The balls in the air belong to the last one. They fade where they are, and the new one starts with a ball.
  if (world) { for (const b of world.balls) if (b.state === 'fall') Object.assign(b, { state: 'out', end: world.t - 0.7 }); refit(); nextDrip = world.t; }
  snd.thunk(); dress(); announce(`${name}. ${plural(up.length, 'tool')} up.`);
});
$('share').addEventListener('click', e => send(`A wall${id === 'guest' ? '' : ' I hung'} in Hang Time. Press Keep dropping and listen:`, SITE + '#w=' + encodeURIComponent(wall()), e.currentTarget));

// ---- Every frame -------------------------------------------------------------------------------------------------

let ticking = false, then = 0;
function poke() { if (!ticking) { ticking = true; then = 0; requestAnimationFrame(tick); } }
function tick(now) {
  const dt = then ? Math.min(0.1, (now - then) / 1000) : 1 / 60; // down to ten frames a second it keeps real time
  then = now;
  const busy = advance(dt);
  paint(now / 1000);
  if (busy) requestAnimationFrame(tick); else ticking = false;
}
function advance(dt) {
  let busy = !!drag;
  const now = snd.now();
  rolled = 0;
  if (world && (phase === 'run' || mode === 'free')) {
    busy = true; acc = Math.min(acc + dt, 0.1 + DT); late = Math.max(dt, late - dt * 0.01);
    const grip = drag?.going && world.hammers.find(h => h.t === drag.swing); // a hammer that's held by its handle doesn't swing until it's let go
    while (acc >= DT) {
      acc -= DT; due = now + late - acc;
      if (dripping && world.t >= nextDrip) { world.drop(board.drop); lastDrip = nextDrip; nextDrip += +$('beat').value; if (nextDrip < world.t) nextDrip = world.t + +$('beat').value; }
      if (grip) { [grip.x, grip.y] = heading({ ...grip.t, r: drag.was }); grip.w = 0; }
      world.step();
      if (mode !== 'free' && !trail.end) { // the chalk line stops where the ball lands
        if (ball.state !== 'fall') trail.end = ball.state;
        if (++steps % 4 === 0 || trail.end) trail.push([ball.x, ball.y]);
        if (steps === LONG && !trail.end) say('Going nowhere. Tap Stop when you’ve seen enough.');
      }
    }
    const blow = world.guns.length ? (world.balls.some(b => b.blown) ? 2 : 1) : 0;
    snd.bed(rolled > 0.6 ? rolled : 0, rolledOn, blow);
    if (mode === 'free') {
      world.balls = world.balls.filter(b => b.state === 'fall' || world.t - b.end < 1.1);
      if (!world.balls.length && !dripping) { hammersHome(); world = null; snd.quiet(); }
    } else if (ball.state !== 'fall') {
      over += dt;
      if (over > (ball.state === 'can' ? 0.85 : 0.6)) done();
    }
  }
  if (loose) { // it goes on for a second as it was, fading, or fades where it is
    for (loose.acc += calm.matches ? 0 : dt; loose.acc >= DT;) { loose.acc -= DT; due = now + late - loose.acc; loose.world.step(); }
    if ((loose.t += dt) > 1) loose = null; else busy = true;
  }
  if (back) { if ((back.done += dt / 0.16) >= 1) back = null; else busy = true; }
  // The springs would fly apart on long steps, so a long frame is taken in short ones.
  for (let left = dt; left > 1e-6 && (jig.size || canJig || canV || hop); left -= 1 / 60) spring(Math.min(left, 1 / 60));
  if (jig.size || canJig || canV || hop) busy = true;
  for (const f of flying) f.t += dt;
  flying = flying.filter(f => f.t < 0.5);
  return busy || flying.length > 0;
}
function spring(dt) {
  for (const [t, j] of jig) { const [pull, drag] = SPRING[j.on]; j.v += (-j.a * pull - j.v * drag) * dt; j.a += j.v * dt; if (Math.abs(j.a) + Math.abs(j.v) * 0.03 < 0.002) jig.delete(t); }
  if (hop > 0 && (hop -= dt) <= 0) { hop = 0; canV += 1.3 * Math.sign(canV || 1); }
  canV += (-canJig * 700 - canV * 13) * dt; canJig += canV * dt;
  if (Math.abs(canJig) + Math.abs(canV) * 0.03 < 0.002) canJig = canV = 0;
}
function paint(time) {
  const p = painter, running = !!world, fixed = board.fixed;
  p.background();
  for (const t of painted()) p.outline(t);
  if (drag?.to && drag.moved && !drag.out) p.outline(drag.to, PICKED);
  const line = running && mode !== 'free' ? trail : chalk;
  if (older) p.trail(older, { alpha: 0.28 }); // so what a change did can be seen
  if (line) p.trail(line, { alpha: running ? 0.45 : 0.85 });
  for (const t of [...fixed, ...up]) { if (t === drag?.t && drag.moved) continue; if (t.k === 'gun') p.air(t, calm.matches ? 0 : time, running); if (t.k === 'magnet') p.pull(t, calm.matches ? 0 : time, running); }
  const swung = t => drag?.going && t === drag.swing ? null : world?.hammers.find(h => h.t === t);
  [...fixed, ...up].forEach((t, i) => {
    if ((t === drag?.t && drag.moved) || t === back?.real) return;
    const h = swung(t);
    const j = jig.get(t);
    const how = { jig: j?.a ?? 0, ...(h ? { dir: [h.x, h.y] } : {}) };
    p.tool(t, { ...how, rests: t.k !== 'hammer' || !(running || j?.on === 'slow'), bad: (t === drag?.swing && !!drag.no) || t === drag?.block });
    if (i < fixed.length) p.taped(t, how);
  });
  board.washers.forEach(([x, y], i) => { const got = (ball ? ball.got : phase === 'won' ? lastGot : 0) >> i & 1; p.washer(x, y, { ghost: !!got }); }); // in front of the tools: one behind a funnel couldn't be seen
  if (sel && !drag?.moved && phase !== 'won') {
    p.outline(sel, PICKED, { jig: jig.get(sel)?.a });
    const h = handleOf(sel);
    if (h) handle(...h, sel);
  }
  for (const f of flying) p.washer(f.x, f.y - f.t * 2.4, { spin: f.t * 22, alpha: 1 - f.t * 2 });
  p.tin(board.drop, !running || mode === 'free' || (ball && ball.y > 1.6));
  const can = board.can, inside = b => b.x > can.x - CAN.half - 0.1 && b.x < can.x + CAN.half + 0.1 && b.y > can.y - CAN.h - 0.1 && b.y < can.y + 0.1;
  p.canBack(can, canJig);
  const balls = world ? world.balls : [];
  for (const b of balls) if (inside(b)) p.ball(b.x, b.y, b.a, false);
  p.canFront(can, canJig);
  for (const b of balls) if (!inside(b)) p.ball(b.x, b.y, b.a, true, mode === 'free' && b.end ? 1 - Math.max(0, world.t - b.end - 0.7) / 0.4 : 1);
  if (loose) p.ball(loose.ball.x, loose.ball.y, loose.ball.a, true, (1 - loose.t) / 0.4);
  if (slider) p.around(...(slider === 'tin' ? [board.drop - 1.02, -1.25, 2.04, 1.35] : [board.can.x - 0.98, board.can.y - CAN.h - 0.28, 1.96, CAN.h + 0.36]));
  carry();
}
// What's in the hand has a canvas of its own above everything, so it shows from the moment it leaves the drawer and the
// frame doesn't cut it off. There's something on it only while a tool is being dragged.
function carry() {
  const hand = $('hand'), it = drag?.t && drag.moved ? drag : back;
  hand.hidden = !it;
  if (!it) return;
  const look = painter.k + (it.bad ? 'bad' : ''); // drawn again if that turns, or the wall's size changes
  if (it.drawn !== look) { it.hook = painter.inHand(hand, it.t, it.bad); it.drawn = look; }
  const r = cv.getBoundingClientRect(), [x, y] = it.hook;
  let fx = it.fx, fy = it.fy, faint = it.out || (!it.to && !it.bad); // faint where letting go puts it away
  if (it === back) { // to its hook, or towards the drawer, fast and then slower
    const on = 1 - (1 - back.done) ** 2, [mx, my] = middleOf(back.t), d = $('drawer').querySelector(`[data-k="${back.t.k}"]`).getBoundingClientRect();
    const [tx, ty] = back.fresh ? painter.toBoard(d.left + d.width / 2 - r.left, d.top + d.height / 2 - r.top).map((v, i) => v - [mx, my][i]) : [back.from.c + 0.5, back.from.row + 0.5];
    fx += (tx - fx) * on; fy += (ty - fy) * on; faint = false;
  }
  hand.style.transform = `translate(${r.left + (fx - VIEW.x) * painter.cell - x}px, ${r.top + (fy - VIEW.y) * painter.cell - y}px)`;
  hand.style.opacity = faint ? 0.55 : it === back && back.fresh ? 1 - back.done : 0.96;
}
function handle(x, y, t) {
  const c = painter.c, [ux, uy] = heading(t);
  c.save(); c.translate(x, y);
  c.beginPath(); c.arc(0.04, 0.08, 0.4, 0, 7); c.fillStyle = 'rgba(8,36,33,.4)'; c.fill();
  c.beginPath(); c.arc(0, 0, 0.4, 0, 7); c.fillStyle = '#ffd35c'; c.fill(); c.lineWidth = 0.05; c.strokeStyle = '#6b4a05'; c.stroke();
  c.rotate(Math.atan2(uy, ux)); c.lineWidth = 0.08; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#1c2526';
  c.beginPath(); c.arc(-1.2, 0, 1.2, -0.17, 0.17); c.stroke();
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-0.13, s * 0.12); c.lineTo(-0.02, s * 0.24); c.lineTo(0.12, s * 0.13); c.stroke(); }
  c.restore();
}

// ---- The wall of boards ------------------------------------------------------------------------------------------

const X = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
function fill() {
  const page = $('page');
  page.replaceChildren();
  const go = f => () => { mark('board'); f(); shut(); };
  // The bar stays in sight. Once the two cards have gone off the top, they're two small buttons on it.
  const top = el('div', 'top', `<h1>Hang Time</h1><button type="button" class="small" aria-label="Today’s board">Today</button><button type="button" class="small">Free hang</button><button type="button" class="close" aria-label="Back to the wall">${X}</button>`), [day, free] = top.querySelectorAll('.small');
  top.querySelector('.close').addEventListener('click', shut); day.addEventListener('click', go(openDay)); free.addEventListener('click', go(() => openFree()));
  const modes = el('div', 'modes'), key = today(), d = save.day[key], run = streak(), here = mode === 'board' ? +id : lastBoard();
  const card = (title, text, f) => { const b = el('button', 'card'); b.type = 'button'; const h = el('b'), s = el('span'); h.textContent = title; s.textContent = text; b.append(h, s); b.addEventListener('click', go(f)); modes.append(b); };
  const tag = (words, about, done, got, here, f) => { // a hang tag: gold and ticked when it's done, with its washers
    const b = el('button', done ? 'done' : ''), dots = el('em'), washers = done ? bits(got ?? 0) : 0; b.type = 'button';
    for (let i = 0; i < 3; i++) dots.append(el('i', i < washers ? 'has' : ''));
    b.append(...words, dots); b.setAttribute('aria-label', about + (done ? `, done, ${washers} of 3 washers` : '')); if (here) { b.classList.add('here'); b.setAttribute('aria-current', 'true'); }
    b.addEventListener('click', f); return b;
  };
  if (mode !== 'board') card(`Board ${here}`, save.last || furthest() ? 'Carry on where you were.' : 'The first one. Start here.', () => openBoard(here));
  card('Today’s board', `${dayName(key, true)}. ` + (d?.done ? `Done${d.drops ? ` in ${plural(d.drops, 'drop')}` : ''}${run > 1 ? `, ${run} days running` : ''}.` : run > 1 ? `${run} days running. Today’s is waiting.` : 'A new one every day, the same for everyone. Easy on Mondays, hard by Sunday.'), openDay);
  // Under it the days before, for whoever missed one. On the first day there are none, and no row.
  const before = pastDays(), week = el('div', 'week'), under = el('div', 'today'); week.setAttribute('role', 'group'); week.setAttribute('aria-label', 'The days before today');
  for (const k of before) week.append(tag([el('small', '', dayName(k, true).slice(0, 3)), String(+k.slice(8))], dayName(k, true), !!save.day[k]?.done, save.day[k]?.got, mode === 'day' && id === k, go(() => openDay(k))));
  if (before.length) { modes.append(under); under.append(under.previousSibling, week); }
  card('Free hang', 'Every tool, as many as you like. The wrenches are tuned, so hang a few and keep dropping.', () => openFree());
  if (unpack(save.guest)?.sol.length) card('The wall you were sent', 'It came in a link. Change what you like: yours is still in Free hang.', () => openFree('guest'));
  const note = el('section', 'wall note', '<button type="button">How to hang and swing things</button>');
  if (furthest() + 3 < BOARDS.length) note.prepend(el('p', '', 'The next three boards are always open, and so is the first of every chapter.'));
  if (drive.offered) top.querySelector('h1').after(drive.cloud());
  page.append(top, modes, note);
  // How far they've got, by each chapter once there's something in it, and under the title.
  const count = ({ done, of, washers }) => done ? el('small', '', `${done} of ${of}, ${plural(washers, 'washer')}`) : '', all = tally();
  if (all.done) modes.before(el('p', 'tally', `${all.done} of ${all.of} boards, ${plural(all.washers, 'washer')}`));
  let told = null; // the line that says when a shut one opens
  for (const c of CHAPTERS) {
    const s = el('section', 'wall'), h = el('h2'), p = el('p'), g = el('div', 'tags'), about = c.kinds.map(k => (c.kinds.length > 1 ? NAME[k] + '. ' : '') + DOES[k]).join(' ') || c.about;
    h.textContent = c.name; h.append(' ', count(tally(c))); p.textContent = about; p.setAttribute('role', 'status');
    const tell = n => { told?.(); told = () => { p.textContent = about; p.className = ''; }; p.className = 'told'; p.style.minHeight = p.getBoundingClientRect().height + 'px'; p.textContent = `Board ${n} opens once you’ve done board\u00a0${n - 3}.`; p.scrollIntoView({ block: 'nearest' }); }; // in place of what the tool does, so nothing moves
    for (let n = c.from; n <= c.to; n++) {
      const got = save.got[n], shows = isOpen(n), b = tag([String(n)], `Board ${n}`, got !== undefined, got, here === n, shows ? go(() => openBoard(n)) : () => tell(n));
      if (!shows) { b.setAttribute('aria-disabled', 'true'); b.tabIndex = -1; } // a tap says why; Tab goes past
      const more = !shows ? ', not open yet' : got !== undefined && save.won[n] ? `, first time on drop ${save.won[n]}` : ''; if (more) b.setAttribute('aria-label', b.getAttribute('aria-label') + more);
      g.append(b);
    }
    s.append(h, p, g); page.append(s);
  }
  const help = el('section', 'wall', '<h2>What’s in the drawer</h2><p>Drag a tool onto the wall. Tap it to select it, then swing it by the yellow handle or tap it again. Drop as often as you like. In Free hang the tin and the can slide too.</p><p class="keys">On a computer: Space drops, the arrow keys move the selected tool, R and E swing it, F flips it and Delete takes it down. [ and ] go from one tool to the next, and in Free hang to the tin and the can as well. Esc puts back whatever you’re dragging. H paints an outline and M is the sound. Ctrl+Z (or Cmd+Z) undoes, and with Shift it does it again.</p>'), ul = el('ul', 'kinds');
  for (const k of Object.keys(NAME)) { const li = el('li'), t = el('div'); t.innerHTML = '<b></b> '; t.firstChild.textContent = NAME[k] + '.'; t.append(DOES[k]); li.append(icon({ k }, 54, 46), t); ul.append(li); }
  help.append(ul); page.append(help);
  note.querySelector('button').addEventListener('click', () => { const h = help.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); help.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }); });
  if (drive.offered) page.append(drive.line());
  page.append(el('footer', 'jd-foot', '<a href="https://junkdrawer.works/">Part of junkdrawer.works</a> <span aria-hidden="true">·</span> <a href="https://junkdrawer.works/privacy.html">Privacy</a>'));
}
function bar() { // how the bar at the top of the list stands: over what has gone under it, and past the cards or not
  const top = $('page').querySelector('.top'), modes = $('page').querySelector('.modes');
  top?.classList.toggle('over', $('sheet').scrollTop > 4); top?.classList.toggle('past', modes.getBoundingClientRect().bottom < top.getBoundingClientRect().bottom);
}
$('sheet').addEventListener('scroll', bar, { passive: true });
function refill() { // the list, if it's open, with what has changed since
  if ($('sheet').hidden) return;
  const y = $('sheet').scrollTop, on = document.activeElement?.dataset.drive; fill(); $('sheet').scrollTop = y; bar(); ((on && $('page').querySelector(`[data-drive="${on}"]`)) || $('page').querySelector('.close')).focus({ preventScroll: true });
}
let guard = null;
function open() {
  if (!$('sheet').hidden) return;
  callOff(); halt(); rain(false);
  if (mode === 'free') { world = null; snd.quiet(); } // or the balls would go on ringing behind it
  fill(); $('sheet').hidden = false; $('sheet').scrollTop = 0;
  const here = mode === 'board' && $('page').querySelector('.here'); // from anywhere else, the first card goes back to it
  if (here && furthest() >= 6 && here.getBoundingClientRect().bottom > innerHeight - 8) here.scrollIntoView({ block: 'center' });
  bar();
  $('app').inert = true;
  try { if (history.state?.__edgeGuard && guard.adopt()) history.replaceState({ sheet: 1 }, ''); else history.pushState({ sheet: 1 }, ''); } catch { /* no history in here */ }
  $('page').querySelector('.close').focus({ preventScroll: true });
}
function hide() { $('sheet').hidden = true; $('app').inert = false; $('menu').focus({ preventScroll: true }); offerAside(); $('undo').disabled = !past.length; poke(); }
function shut() { if ($('sheet').hidden) return; hide(); try { if (history.state?.sheet) history.back(); } catch { /* */ } }
addEventListener('popstate', () => { if (!$('sheet').hidden) hide(); });
try { if (history.state?.sheet) history.replaceState(null, ''); } catch { /* no history in here */ } // reloaded with the list open: it's shut now
$('menu').addEventListener('click', open);

// ---- Setting up --------------------------------------------------------------------------------------------------

function fit() {
  const s = $('stage'), cs = getComputedStyle(s), px = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight), py = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const app = getComputedStyle($('app')), room = $('app').clientWidth - parseFloat(app.paddingLeft) - parseFloat(app.paddingRight) - $('chest').offsetWidth - 3 * parseFloat(app.columnGap);
  const k = painter.k; painter.resize(wideLayout.matches ? room : s.clientWidth - px, s.clientHeight - py);
  if (painter.k !== k) makeReady();
  if (board) { lay(); fitWords(); paint(performance.now() / 1000); }
}
new ResizeObserver(fit).observe($('stage'));
addEventListener('resize', fit);
for (const turned of [wideLayout, matchMedia('(orientation: portrait)')]) turned.addEventListener('change', callOff);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (landed()) done(); snd.sleep(); stayUp(); then = 0; } else { snd.wake(false); stir(); lookedAt(); } });
addEventListener('pagehide', () => { if (landed()) done(); });
addEventListener('pageshow', lookedAt); addEventListener('focus', lookedAt);
function lookedAt() { catchUp(); newDay(); }
addEventListener('storage', e => { if (e.key === KEY) catchUp(); else if (e.key === ASIDE) readAside(e.newValue); });

guard = guardEdges({ surfaces: [cv, $('drawer')] });
snd.setSound(save.sound); showSound();
addEventListener('hashchange', fromLink); // the game may be open already when the link is tapped
if (fromLink()) { /* that's what they came for */ }
else if (save.at === 'guest' && save.guest) openFree('guest');
else if (save.at === 'free' || save.at === 'guest') openFree();
else if (save.at === 'day' || isDay(save.at)) openDay(pastDays().find(key => key === save.at));
else openBoard(+save.at || 1);
document.fonts?.ready.then(() => { painter.refresh(); shelfOf = ''; dress(); });
Promise.all(['20px "Dela Gothic One"', '700 20px Barlow'].map(f => document.fonts?.load(f))).then(() => { painter.refresh(); shelfOf = ''; dress(); }).catch(() => {});
fit();
drive.connect({ now: () => save, save: () => { keep(); return save; }, busy: () => !!drag, take: fromDrive });

// For the tests and the screenshots.
window.hangTime = { get state() { return { mode, id, phase, up, sel, board, save, balls: world?.balls ?? [], world, chalk, older, steps: [past.length, ahead.length], held: !!drag, moving: [!!loose || !!back, jig.size, flying.length, canJig].join() }; }, openBoard, openDay, openFree, hang(list) { up = list.map(t => ({ ...t })); sel = null; moved(); }, press, painter };
if (location.protocol === 'https:' || location.hostname === 'localhost') { try { navigator.serviceWorker?.register('sw.js').catch(() => {}); } catch { /* a framed copy: no offline there */ } }
