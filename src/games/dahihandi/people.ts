import { shade } from '../cricket/venue';

/**
 * The people of the lane, 21 pixels tall: govindas, neighbours and drummers.
 * Each pose is painted once into a small sprite with a dark line round it, so
 * that a pyramid of forty-five of them still reads as forty-five people.
 * Shoulders are 14 above the feet, which is where the next man stands.
 */
type Ctx = CanvasRenderingContext2D;
export interface Folk { kind: 'govinda' | 'kurta' | 'saree'; top: string; low: string; trim: string; skin: string; band?: string }
export type Act = 'stand' | 'clap' | 'cheer' | 'hold' | 'reach' | 'run' | 'climb' | 'fall' | 'sit' | 'throw' | 'drum';
export type Side = 'front' | 'back';

const S = 35, OX = 17, OY = 29, LINE = '#3b2219', HAIR = '#231815';
const cache = new Map<string, HTMLCanvasElement>();

function paint(k: Folk, act: Act, n: number, side: Side): HTMLCanvasElement {
  const im = document.createElement('canvas'); im.width = im.height = S;
  const c = im.getContext('2d')!;
  /** x from the middle, h up from the feet. */
  const r = (x: number, h: number, w: number, t: number, col: string) => { c.fillStyle = col; c.fillRect(OX + x, OY - h - t + 1, w, t); };
  const skin = k.skin, sk = shade(skin, 0.8), cloth = k.top, cd = shade(cloth, 0.8), lt = shade(cloth, 1.12), low = k.low, ld = shade(low, 0.82);
  const drop = act === 'sit' ? 5 : 0;                                    // sitting down brings everything lower
  const b = (x: number, h: number, w: number, t: number, col: string) => r(x, h - drop, w, t, col);

  // legs
  if (k.kind === 'saree') {
    r(-3, 1, 7, 8, low); r(-4, 0, 9, 3, low); r(2, 1, 2, 8, ld); r(3, 0, 2, 3, ld); r(-1, 1, 1, 6, ld); r(-4, 0, 9, 1, k.trim);
  } else {
    const lift: [number, number] = act === 'run' || act === 'climb' ? (n % 2 ? [3, 0] : [0, 3]) : act === 'fall' ? [2, 0] : [0, 0], out = act === 'fall' ? 2 : 0;
    if (act === 'sit') { r(-6, 0, 5, 3, skin); r(2, 0, 5, 3, sk); r(-7, 0, 2, 2, skin); r(6, 0, 2, 2, sk); }
    else for (const [i, x] of [[0, -3 - out], [1, 1 + out]]) {
      const up = lift[i], bare = k.kind === 'govinda';
      r(x, up, 2, 8 - up, bare ? (i ? sk : skin) : (i ? ld : low)); r(i ? x : x - 1, up, 3, 1, bare ? sk : '#4a2f22');
    }
    b(-3, 5, 7, 3, low); b(2, 5, 2, 3, ld); b(0, 5, 1, 2, ld);
  }
  // body
  b(-3, 8, 7, 6, cloth); b(2, 8, 2, 6, cd); b(-3, 11, 1, 3, lt);
  if (k.kind === 'kurta') { r(-3, 4, 7, 4, cloth); r(2, 4, 2, 4, cd); if (side === 'front') r(0, 10, 1, 4, k.trim); }
  else if (k.kind === 'saree') { for (let i = 0; i < 6; i++) r(-3 + i, 13 - i, 2, 1, k.trim); r(-3, 8, 1, 5, k.trim); }
  else { b(-3, 8, 7, 1, k.trim); if (side === 'front') { b(0, 13, 1, 1, sk); b(-1, 10, 2, 2, '#fff6df'); } else b(-3, 6, 1, 2, k.trim); }

  // arms: 2 wide, sleeve then skin; `s` is the side they are on
  const arm = (s: 1 | -1, pts: [number, number][]) => pts.forEach(([x, h], i) => b(s > 0 ? x : -x - 1 + 0, h, 2, 2, i < 2 ? (s > 0 ? cd : cloth) : (s > 0 ? sk : skin)));
  const DOWN: [number, number][] = [[4, 12], [4, 11], [4, 9], [4, 7]], UP: [number, number][] = [[4, 12], [5, 13], [5, 15], [6, 17], [6, 19]];
  const GRIP: [number, number][] = [[4, 12], [4, 13], [4, 14], [4, 16]], FRONT: [number, number][] = [[4, 12], [4, 11], [3, 10], [1, 10]], WIDE: [number, number][] = [[4, 12], [5, 12], [7, 13], [9, 14]];
  switch (act) {
    case 'hold': arm(-1, GRIP); arm(1, GRIP); break;
    case 'cheer': arm(-1, n % 2 ? UP : UP.map(([x, h]) => [x + 1, h - 1])); arm(1, n % 2 ? UP.map(([x, h]) => [x + 1, h - 1]) : UP); break;
    case 'reach': arm(-1, [[4, 12], [4, 14], [4, 16], [3, 18], [3, 20]]); arm(1, [[4, 12], [4, 14], [4, 16], [3, 18], [3, 20]]); break;
    case 'climb': arm(n % 2 ? 1 : -1, UP); arm(n % 2 ? -1 : 1, [[4, 12], [5, 12], [5, 13]]); break;
    case 'run': arm(n % 2 ? 1 : -1, [[4, 12], [5, 11], [5, 10], [4, 10]]); arm(n % 2 ? -1 : 1, DOWN); break;
    case 'fall': arm(-1, n % 2 ? WIDE : UP); arm(1, n % 2 ? UP : WIDE); break;
    case 'sit': arm(-1, DOWN); arm(1, GRIP); break;
    case 'throw': arm(-1, WIDE); arm(1, WIDE); break;
    case 'clap': if (n % 2) { arm(-1, FRONT); arm(1, FRONT); } else { arm(-1, [[4, 12], [5, 11], [5, 10], [4, 10]]); arm(1, [[4, 12], [5, 11], [5, 10], [4, 10]]); } break;
    case 'drum': arm(-1, n % 2 ? FRONT : [[4, 12], [6, 12], [7, 11]]); arm(1, n % 2 ? [[4, 12], [6, 12], [7, 11]] : FRONT); break;
    default: arm(-1, DOWN); arm(1, DOWN);
  }

  // head
  b(-2, 14, 5, 6, skin); b(2, 14, 1, 5, sk); b(-1, 20, 3, 1, HAIR); b(-2, 18, 5, 2, HAIR);
  if (side === 'back') { b(-2, 15, 5, 5, HAIR); if (k.kind === 'saree') b(-1, 13, 3, 3, HAIR); }
  else {
    b(-1, 16, 1, 1, HAIR); b(1, 16, 1, 1, HAIR); b(0, 14, 1, 1, act === 'fall' || act === 'cheer' ? '#7a2f26' : sk);
    if (k.kind === 'saree') { b(-3, 13, 1, 6, HAIR); b(3, 13, 1, 6, HAIR); b(0, 17, 1, 1, '#c2185b'); }
  }
  if (k.band) {
    if (k.kind === 'kurta') { b(-3, 18, 7, 2, k.band); b(-2, 20, 5, 2, k.band); b(-1, 19, 4, 1, shade(k.band, 1.25)); b(2, 18, 2, 3, shade(k.band, 0.8)); }     // turban
    else { b(-2, 18, 5, 1, k.band); if (side === 'back') { b(0, 16, 1, 2, k.band); b(1, 15, 1, 2, k.band); } }
  }

  // the line round the outside
  const d = c.getImageData(0, 0, S, S), at = (x: number, y: number) => x >= 0 && y >= 0 && x < S && y < S && d.data[(y * S + x) * 4 + 3] > 0;
  c.fillStyle = LINE;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) c.fillRect(x, y, 1, 1);
  return im;
}

/** Feet in the middle at (X, Y). `n` picks the frame of a moving pose. */
export function folk(ctx: Ctx, X: number, Y: number, k: Folk, act: Act = 'stand', n = 0, side: Side = 'front', flip = false) {
  const f = ((Math.floor(n) % 2) + 2) % 2, key = `${k.kind}${k.top}${k.low}${k.trim}${k.skin}${k.band}${act}${f}${side}`;
  let im = cache.get(key);
  if (!im) cache.set(key, im = paint(k, act, f, side));
  X = Math.round(X); Y = Math.round(Y);
  if (!flip) { ctx.drawImage(im, X - OX, Y - OY); return; }
  ctx.save(); ctx.translate(X + OX + 1, Y - OY); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0); ctx.restore();
}
export function shadow(ctx: Ctx, X: number, Y: number) {
  ctx.fillStyle = 'rgba(56,34,22,0.26)';
  ctx.fillRect(Math.round(X) - 5, Math.round(Y) - 1, 13, 3); ctx.fillRect(Math.round(X) - 3, Math.round(Y) + 2, 9, 1);
}
