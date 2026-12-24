// Boards as short strings, for the board files and for the links people send each other.
//   drop | can | already up | in the drawer | where they went | washers | seconds between balls
// The last is only there on a Free hang wall that doesn't keep the usual time, so everything packed before it was kept
// still reads the same. A copy of the game from then leaves it out.
// A tool is a letter, then its column, row and swing, one base-36 digit each, then 1 if it's flipped. A wrench that
// isn't the ordinary size has its size at the end, and a shelf has its width there.
export const LETTER = { wrench: 'w', saw: 's', funnel: 'f', elbow: 'e', tape: 't', magnet: 'm', gun: 'g', hammer: 'h', plate: 'p', shelf: 'b' };
export const KIND = Object.fromEntries(Object.entries(LETTER).map(([k, l]) => [l, k]));
export const BEAT = 1.6;
const beatOf = s => (Number(s) ? Math.min(2.4, Math.max(0.4, Math.round(Number(s) * 10) / 10)) : BEAT); // what the slider can do
const d36 = n => n.toString(36);

export const packTool = t => LETTER[t.k] + d36(t.c) + d36(t.row) + d36(t.r ?? 0) + (t.f ? 1 : 0)
  + (t.k === 'wrench' && t.s !== undefined && t.s !== 1 ? t.s : t.k === 'shelf' ? Math.round(t.w * 2) : '');
export function unpackTool(s) {
  const m = /^([wsfetmghpb])([0-9a-b])([0-9a-e])([0-9a-n])([01])(\d?)$/.exec(s);
  if (!m) return null;
  const t = { k: KIND[m[1]], c: parseInt(m[2], 36), row: parseInt(m[3], 36), r: parseInt(m[4], 36), f: +m[5] };
  if (t.k === 'wrench' && m[6]) t.s = Math.min(4, +m[6]);
  if (t.k === 'shelf') t.w = Math.min(8, Math.max(2, +m[6] || 3)) / 2;
  return t;
}
const tools = s => (s ? s.split(',').map(unpackTool).filter(Boolean) : []);

export const pack = b => [
  b.drop, b.can ? b.can.x + ',' + b.can.y : '', (b.fixed ?? []).map(packTool).join(), (b.bag ?? []).map(k => LETTER[k]).join(''),
  (b.sol ?? []).map(packTool).join(), (b.washers ?? []).map(([x, y]) => d36(x - 0.5) + d36(y - 0.5)).join(''),
  ...(b.beat && b.beat !== BEAT ? [b.beat] : []),
].join('|');

export function unpack(s) {
  const [drop, can, fixed, bag, sol, washers, beat] = String(s).split('|');
  const [cx, cy] = (can ?? '').split(',').map(Number);
  const x = Number(drop);
  if (!(x >= 0.3 && x <= 11.7)) return null;
  return {
    drop: x,
    can: cx >= 0 && cx <= 12 && cy > 1 && cy < 17 ? { x: cx, y: cy } : null,
    fixed: tools(fixed),
    bag: [...(bag ?? '')].map(l => KIND[l]).filter(Boolean),
    sol: tools(sol),
    washers: (washers ?? '').match(/../g)?.map(p => [parseInt(p[0], 36) + 0.5, parseInt(p[1], 36) + 0.5]) ?? [],
    beat: beatOf(beat),
  };
}
