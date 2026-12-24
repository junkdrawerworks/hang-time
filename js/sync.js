// Saving to Google Drive, so that what somebody has done here follows them from device to device. The game goes on
// working from localStorage exactly as it did. When somebody turns this on, what they've won and counted, and their own
// wall in Free hang, go into one small file in a "Hang Time" folder in their own Google Drive, and what their other
// devices put there is folded in (js/save.js says how: nothing is ever taken away by it). Nothing about this shows away
// from hang-time.junkdrawer.works, and nobody is ever asked.
import { together, takeIn, sharedText, asText, isFile, VERSION, APP } from './save.js';

// The Google sign-in every junkdrawer.works project shares. Google only takes it from the addresses on its list, so
// anywhere else (localhost, the game as one file) there's nothing to see.
const ORIGINS = ['https://hang-time.junkdrawer.works'];
const CLIENT_ID = ORIGINS.includes(location.origin) ? '897653851078-p5jrh2bto6h3bj0lc4jist3k1vsc1pj4.apps.googleusercontent.com' : '';
// drive.file, as in every junkdrawer.works project: it lets them see the files they made, and nothing else. This one's are
// a folder and one file in it, found by their appProperties and never by name.
const SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com/';
const FOLDER = { name: 'Hang Time', mimeType: 'application/vnd.google-apps.folder', appProperties: { hangtime: 'folder' } };
const FILE = { name: 'Hang Time.json', mimeType: 'application/json', appProperties: { hangtime: 'sync' } };
const KS = 'hang-time.sync', KT = 'junkdrawer.google'; // this device's side of it, and the sign-in, good for an hour
const AGAIN = {}, BUSY = {}, TRIES = 5; // what run() throws to go round again, and when Drive is too busy

const get = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* no room, or not allowed: until the page closes, then */ } };
const wait = ms => new Promise(done => setTimeout(done, ms));
// A short fingerprint of a text (cyrb53, and its length): whether there's anything here that Drive hasn't got.
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + s.length.toString(36);
}

// on, and whose Drive. last: when it last went well. fileId, and wall, the wall in it then, and wallAt, the time on the one
// here. sent: the fingerprint of what was here then. choose: it was stopped here, so the next time Google asks which account
// it's to be.
const fresh = () => ({ on: false, email: '', last: 0, fileId: '', wall: '', wallAt: 0, sent: '', choose: false });
let st = { ...fresh(), ...(get(KS) ?? {}) }, tok = get(KT);
let status = 'off', note = '';  // 'off', 'ok', 'busy', 'tap' (Google wants a tap to sign in again), 'wait' (it goes on by itself later) or 'error'
let busy = null, again = false, client = null, loading = false, timer = 0, due = 0, tried = 0;
let gen = 0;                    // goes up when it's stopped, so that a sync that's under way then leaves both sides alone
let game = null;                // the page's side: see drive.connect()
const keepState = () => put(KS, st);

const good = t => !!t?.token && t.exp - 60000 > Date.now() && String(t.scope ?? '').includes(SCOPE);
const same = (a, b) => !!a && String(a).toLowerCase() === String(b).toLowerCase();
// A sign-in that will do: more than a minute left, and for the account this device saves to. While there's none yet, any.
const usable = t => good(t) && (!st.email || same(t.email, st.email));
const live = () => usable(tok) || (usable(get(KT)) && !!(tok = get(KT)));
function show(s, n = '') { status = s; note = n; draw(); }

// ---- Drive ---------------------------------------------------------------------------------------------------------

const PATIENCE = 30000; // ms: an answer that hasn't come by then (one bar of signal) isn't coming
async function api(method, path, body, type, t = tok) {
  if (!t) throw { auth: true };
  const late = new AbortController(), clock = setTimeout(() => late.abort(), PATIENCE);
  try { return await ask(method, path, body, type, t, late.signal); } finally { clearTimeout(clock); }
}
async function ask(method, path, body, type, t, signal) {
  let r;
  try { r = await fetch(API + path, { method, body, signal, headers: { Authorization: 'Bearer ' + t.token, ...(type ? { 'Content-Type': type } : {}) } }); } catch { throw { net: true }; }
  // Google turned the sign-in down: it's forgotten, unless a newer one has been made meanwhile.
  if (r.status === 401) { if (get(KT)?.token === t.token) put(KT, null); if (tok?.token === t.token) tok = null; throw { auth: true }; }
  if (!r.ok) { const why = await r.json().catch(() => null); throw { http: r.status, reason: String(why?.error?.errors?.[0]?.reason ?? '') }; }
  return r.json().catch(e => { throw e instanceof SyntaxError ? { unreadable: true } : { net: true }; });
}
async function find(what, fields) {
  const [[k, v]] = Object.entries(what.appProperties), q = `appProperties has { key='${k}' and value='${v}' } and trashed=false`;
  return (await api('GET', `drive/v3/files?spaces=drive&orderBy=createdTime&pageSize=10&fields=${encodeURIComponent(`files(${fields})`)}&q=${encodeURIComponent(q)}`))?.files ?? [];
}
const version = async id => String((await api('GET', `drive/v3/files/${id}?fields=version`)).version);
async function read(id) {
  const x = await api('GET', `drive/v3/files/${id}?alt=media`);
  if (!isFile(x)) throw { unreadable: true };
  if (x.version > VERSION) throw { newer: true };
  return x;
}
async function make(text) { // the file, and the folder too the first time, or again if somebody has deleted it
  const [had] = await find(FOLDER, 'id'), { id } = had ?? await api('POST', 'drive/v3/files?fields=id', JSON.stringify(FOLDER), 'application/json'), b = 'hang-time-' + Date.now().toString(36);
  return api('POST', 'upload/drive/v3/files?uploadType=multipart&fields=id,version',
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ ...FILE, parents: [id] })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${b}--`, `multipart/related; boundary=${b}`);
}
// Whose sign-in it is, from Google itself. (The address, and nothing else about them.)
async function whose(t) {
  const email = (await api('GET', 'drive/v3/about?fields=' + encodeURIComponent('user(emailAddress)'), null, null, t))?.user?.emailAddress;
  if (!email) throw { http: 0 };
  return email;
}

// One sync: what's in Drive and what's here are put together, Drive gets it if it hasn't all of it, and so does the game.
async function run(g) {
  if (!st.email) { const t = tok, email = await whose(t); if (g !== gen) return; st.email = t.email = email; keepState(); if (get(KT)?.token === t.token) put(KT, t); }
  const found = await find(FILE, 'id,version'), docs = [], extra = [];
  for (const f of found) {
    // Two devices that each made one at the same moment leave two. The first is kept, since others may have synced with
    // it. One of the others that can't be read is left alone.
    try { docs.push(await read(f.id)); if (f !== found[0]) extra.push(f.id); } catch (e) { if (f === found[0] || !e.unreadable) throw e; }
  }
  if (g !== gen) return;
  let [file] = found;
  const save = game.save(), at = save.freeAt, had = sharedText(save);
  const both = together(save, docs, { first: !file || file.id !== st.fileId, seen: st.wall, at: st.wallAt }), text = asText(both.file);
  // Its wall is in the file from the moment that's written, whatever happens after: if it's cleared here, it's not to come back.
  const known = () => { if (!both.theirs && g === gen) { Object.assign(st, { fileId: file.id, wall: both.file.free ?? '', wallAt: at }); keepState(); } };
  if (!file) { file = await make(text); known(); }
  else if (extra.length || asText(docs[0]) !== text) {
    // Another device may have written since this was read. Drive can't be told to refuse that, so look before and after:
    // either way, it's read again and put together again.
    if (await version(file.id) !== String(file.version)) throw AGAIN;
    const wrote = await api('PATCH', `upload/drive/v3/files/${file.id}?uploadType=media&fields=id,version`, text, 'application/json'); known();
    if (await version(file.id) !== String(wrote.version)) throw AGAIN;
    for (const id of extra) await api('PATCH', `drive/v3/files/${id}`, JSON.stringify({ trashed: true }), 'application/json'); // only once what was in it is in the first
  }
  while (game.busy()) await wait(200); // something's in the hand
  if (g !== gen) return;
  const now = sharedText(game.save()); // what has been played since goes next time
  game.take(both.file, both.theirs ? at : -1, both.aside);
  Object.assign(st, { fileId: file.id, last: Date.now(), wall: both.file.free ?? '', wallAt: save.freeAt, sent: now === had ? hash(sharedText(save)) : '' });
  keepState();
}
// Drive asks for a wait when it's busy, longer each time (its guide, "Resolve errors": 429, 403 with a rate limit in it,
// and 500 to 504). A file that goes away under the page (404) is looked for again.
async function patiently(f, g) {
  for (let n = 1; ; n++) {
    try { return await f(); } catch (e) {
      const full = e?.http === 429 || (e?.http >= 500 && e.http <= 504) || (e?.http === 403 && /ateLimitExceeded$/.test(e.reason));
      if (g !== gen) return;
      if (full && n < 3) { await wait(2000 * n); if (g !== gen) return; } else if (full) throw BUSY;
      else if ((e !== AGAIN && e?.http !== 404) || n >= TRIES) throw e;
    }
  }
}
function trouble(e) {
  if (e === AGAIN) return 'Another device kept saving. Try again in a moment.';
  if (e?.newer) return 'A newer Hang Time made the file in your Drive. Close the game and open it again to get that one.';
  if (e?.unreadable) return 'The file in your Drive can’t be read, so it was left alone. Delete it from the Hang Time folder there and sync again: a new one gets everything that’s here.';
  if (e?.reason === 'storageQuotaExceeded') return 'Your Google storage is full, so Drive can’t take any more. It’s all still here.';
  return e?.http ? `Google Drive said no (error ${e.http}).` : 'Google Drive didn’t answer.';
}
// quiet: a look by itself, which shows only if something comes of it.
function sync(quiet) {
  if (!st.on) return;
  clearTimeout(timer); timer = 0;
  if (!live()) { show('tap'); return; }
  if (!quiet) show('busy');
  if (busy) { again = true; return; }
  const g = gen; tried = Date.now();
  busy = patiently(() => run(g), g).then(() => { if (g === gen) show('ok'); }, e => {
    if (g !== gen) return;
    if (e?.auth) show('tap');
    else if (e?.net) show('wait', 'No connection. It goes to Drive when there is one.');
    else if (e === BUSY) show('wait', 'Google Drive is busy. It tries again in a few minutes.');
    else { if (!e?.http && e !== AGAIN && !e?.newer && !e?.unreadable) console.error(e); show('error', trouble(e)); }
  }).then(() => { busy = null; if (again) { again = false; sync(true); } else if (status === 'ok') changed(true); }); // what has been played meanwhile
}
// The game has kept something. A win or a wall goes to Drive once nothing more has come for a few seconds, and so do the
// drops and the rest of the counting, but there's no hurry for those.
const SOON = 4000, LATER = 45000;
function changed(soon) {
  if (!st.on || !game || busy || (timer && !soon) || hash(sharedText(game.now())) === st.sent) return;
  if (!live()) { show('tap'); return; }
  clearTimeout(timer); timer = setTimeout(sync, soon ? SOON : LATER);
}

// ---- Signing in, in Google's own window --------------------------------------------------------------------------

function load() {
  if (!CLIENT_ID || client || loading) return;
  loading = true;
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => {
    client = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: signedIn, error_callback: e => show(st.on ? 'tap' : 'off', e?.type === 'popup_closed' ? '' : 'Google’s window didn’t open. Try again.') });
    if (note === LOADING) show(status);
  };
  s.onerror = () => { loading = false; s.remove(); if (note === LOADING) show(status, 'Google didn’t answer. Check the connection and try again.'); };
  document.head.append(s);
}
const LOADING = 'Google is still loading. Tap again in a second.';
function signIn() { // only from a tap, or the browser stops the window
  if (!client) { load(); show(status, LOADING); return; }
  const hint = !st.choose && (st.email || tok?.email);
  client.requestAccessToken(hint ? { prompt: '', login_hint: hint } : { prompt: 'select_account' });
}
function signedIn(r) {
  if (!r?.access_token || !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) { show(st.on ? 'tap' : 'off', 'Google Drive wasn’t allowed, so nothing went there. If you try again, leave its box ticked.'); return; }
  const t = { token: r.access_token, exp: Date.now() + (+r.expires_in || 3600) * 1000, scope: r.scope || SCOPE }, g = gen, was = st.on;
  show('busy');
  // Any account can be picked in that window, so ask whose it is before anything goes there.
  patiently(() => whose(t), g).then(email => {
    if (g !== gen) return;
    if (st.email && !same(email, st.email)) { show('error', `That was ${email}, and this device saves to ${st.email}, so nothing went there. To change accounts, stop saving here first.`); return; }
    tok = { ...t, email }; put(KT, tok);
    st.on = true; st.email ||= email; st.choose = false; keepState(); sync();
  }).catch(e => { if (g === gen) show(was ? 'tap' : 'off', e?.auth ? 'Signing in didn’t work. Try again.' : trouble(e)); });
}
function now() { // the button, or the cloud
  tok = get(KT) ?? tok;
  if (!live() || st.choose) { signIn(); return; }
  if (!st.on) { st.on = true; st.email ||= tok.email ?? ''; keepState(); }
  sync();
}
// On this device, and no more than that: what's in Drive stays, and so does what's here. The permission is never taken
// back from here, because every junkdrawer.works project shares it. The sign-in stays too, but turning this on again doesn't
// just go on with it: there'd be no other way to get to another Google account than the one that was picked first.
function stop() { clearTimeout(timer); timer = 0; gen++; again = false; st = { ...fresh(), choose: true }; keepState(); show('off'); }

// ---- In the list of boards ---------------------------------------------------------------------------------------

let line = null, cloud = null, armed = false, seen = null;
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : 'on ' + new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const says = () => ({ busy: 'Saving to Google Drive…', tap: note || 'Google’s sign-in lasts an hour. Tap Sign in to go on saving. Everything’s still here meanwhile.', wait: note, error: note, ok: st.last ? `Saved ${ago(st.last)}.` : '' })[status] ?? note;
const short = () => ({ busy: 'Saving to Google Drive', tap: 'Google Drive: sign in again', wait: 'Google Drive: ' + note, error: 'Google Drive: ' + note })[status] ?? `Saved to Google Drive ${st.last ? ago(st.last) : ''}. Sync now`;
function draw() {
  if (cloud) { cloud.hidden = !st.on; cloud.dataset.is = status; cloud.title = short(); cloud.setAttribute('aria-label', short()); }
  if (!line) return;
  const [p, state, go, off] = line.children;
  p.textContent = st.on ? `Your washers, your days and your wall in Free hang are in your Google Drive${st.email ? `, ${st.email}` : ''}. Turn this on wherever else you play, and it’s all there too.`
    : 'Your washers on every phone and computer you use: the game can keep them in your own Google Drive. It can’t see anything else in there.';
  const words = says(); if (state.textContent !== words) state.textContent = words;
  state.hidden = !words; state.classList.toggle('told', status === 'tap' || status === 'error' || (!st.on && !!note));
  go.textContent = !st.on ? 'Save to Google Drive' : status === 'tap' ? 'Sign in' : 'Sync now';
  off.hidden = !st.on; off.textContent = armed ? 'Tap again to stop' : 'Stop saving here';
}

export const drive = {
  offered: !!CLIENT_ID,
  // now(): the game's save, as it is. save(): the same, with whatever another tab has written since. busy(): not a good
  // moment to change what's on the wall. take(file, at, aside): what came out of a sync (see js/save.js).
  connect(page) { game = page; if (st.on) { status = live() ? 'ok' : 'tap'; if (live()) setTimeout(sync, 0, true); } },
  changed,
  // The line at the foot of the list, and the cloud at the top of it once it's on. The list makes both afresh each time.
  line() {
    armed = false;
    line = document.createElement('section'); line.className = 'wall note'; line.id = 'drive';
    line.innerHTML = '<p></p><p role="status"></p><button type="button" data-drive="now"></button><button type="button" data-drive="stop"></button>';
    line.children[2].addEventListener('click', now);
    line.children[3].addEventListener('click', () => { if (armed) { armed = false; stop(); line.children[2].focus({ preventScroll: true }); } else { armed = true; draw(); } });
    // Google's script is fetched when the button comes into sight, so that it's there for the tap.
    seen?.disconnect(); seen = new IntersectionObserver(all => { if (all.some(e => e.isIntersecting)) { seen.disconnect(); load(); } }); seen.observe(line);
    draw(); return line;
  },
  cloud() {
    cloud = document.createElement('button'); cloud.type = 'button'; cloud.className = 'cloud'; cloud.dataset.drive = 'cloud';
    cloud.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .7-7.94A6 6 0 0 0 6.7 9.1 4.7 4.7 0 0 0 7 18.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><i></i>';
    cloud.addEventListener('click', () => { if (status === 'error') line?.scrollIntoView({ block: 'center' }); now(); }); // where it says what's wrong
    draw(); return cloud;
  },
};

if (CLIENT_ID) {
  // Once the page is up, so that it never waits for Google.
  const start = () => { if (st.on) load(); };
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
  const look = ms => { if (!st.on || busy) return; if (!live()) show('tap'); else if (Date.now() - Math.max(st.last, tried) > ms) sync(true); };
  // Out of sight: what's waiting goes now. (After the game has finished with a ball that was in the can.) Back again: a look.
  document.addEventListener('visibilitychange', () => { if (document.hidden) setTimeout(() => { if (timer) sync(true); }); else look(30000); });
  addEventListener('online', () => { start(); look(0); });
  setInterval(() => { if (!document.hidden) { look(5 * 60000); if (status === 'ok') draw(); } }, 60000);
  addEventListener('storage', e => { // another tab has signed in, stopped, or synced
    if (e.key !== KS && e.key !== KT) return;
    st = { ...fresh(), ...(get(KS) ?? {}) };
    const t = get(KT); if (usable(t)) tok = t; else if (!t && e.key === KT && tok && (e.oldValue ?? '').includes(tok.token)) tok = null;
    if (!st.on) { gen++; clearTimeout(timer); timer = 0; show('off'); } else { load(); if (!busy) show(live() ? 'ok' : 'tap'); }
  });
}
