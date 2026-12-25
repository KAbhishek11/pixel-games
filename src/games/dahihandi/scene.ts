import { W, H, sx, sy, setView, hash, vnoise, clamp, lerp, type Cam } from '../../engine/iso';
import { SX, SY, box, top, wallX, wallY } from '../../engine/isodraw';
import { drawText, textWidth } from '../../engine/font';
import { paintIsland, slab } from '../../engine/island';
import { shade } from '../cricket/venue';

/**
 * The lane on the day of the festival: two old houses with shops below and
 * terraces on top, dressed with flags and marigolds, and a rangoli on the stones.
 * It comes in three layers so that people can stand between them.
 */
type Ctx = CanvasRenderingContext2D;
export const CAM: Cam = { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 240, oy: 262 };
export const WALL = -64, ROOF = 84, FLOOR = 28;
/** The balcony on each front: x or y from 24 to 62, one floor up. */
export const BAL: [number, number] = [24, 62];
const BACK = WALL - 20, FAR = 70;
const GOLD = ['#f7a823', '#ffd23f'], FLAGS = ['#e8452c', '#ffd23f', '#2f9e6e', '#f7f3e6', '#d8347a', '#3a8fd0'];

// ---- the ground ----
const PAVE = ['#dccdb0', '#d3c3a5', '#c9b898', '#bdab8b'];
const RX = 21, RR = 21;                                                 // the rangoli's middle, and its radius
function rangoli(x: number, y: number): string | null {
  const dx = x - RX, dy = y - RX, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  const petal = (n: number) => Math.abs(Math.cos(a * n / 2));
  if (r > RR) return null;
  if (r > 17.5) return r < 17.5 + petal(16) * 3.5 ? '#f4f1e8' : null;
  if (r > 16) return '#d8347a';
  if (r > 9) return r < 9 + petal(8) * 7 ? (r < 9 + petal(8) * 4.4 ? '#ffd23f' : '#f7862a') : '#2f9e8e';
  if (r > 7.6) return '#f4f1e8';
  if (r > 3) return r < 3 + petal(8) * 4.6 ? '#f4f1e8' : '#d8347a';
  return '#ffd23f';
}
function laneColor(x: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 6), n = vnoise(px * 0.05, py * 0.05, 8), g = rangoli(x, y);
  if (g) return h < 0.1 ? shade(g, 0.9) : g;
  if (hash(Math.floor(px / 2), py, 21) < 0.012) return [GOLD[0], GOLD[1], '#e8452c'][Math.floor(h * 3)];     // fallen petals
  const row = Math.floor(y / 11), off = row & 1 ? 8 : 0, bx = Math.floor((x + off) / 16), fx = (((x + off) % 16) + 16) % 16, fy = ((y % 11) + 11) % 11;
  const near = Math.min(x - WALL, y - WALL), dim = near < 5 ? 0.72 : near < 9 ? 0.86 : 1;                     // the houses darken their feet
  if (fx < 0.7 || fy < 0.7) return shade('#b3a182', dim);
  let i = 1 + (hash(bx, row, 5) < 0.3 ? 1 : 0);
  if (n > 0.62) i--; if (h < 0.04) i++;
  return shade(PAVE[clamp(i, 0, 3)], dim);
}

// ---- the houses ----
interface Paint { wall: string; shut: string; door: string; seed: number }
const PINK: Paint = { wall: '#e79a86', shut: '#2f8f83', door: '#7a3f2a', seed: 3 }, BLUE: Paint = { wall: '#74b8c4', shut: '#e0a03a', door: '#8a3a3a', seed: 5 };
const WINDOWS = [[-20], [-50, -28, -4], [-50, -28, -4, 32, 54]], DOORS = [[-44, 3], [33, 53], []];
/** The colour of a house front, a along it and z up it. */
const facade = (p: Paint) => (a: number, z: number): string => {
  const f = Math.min(2, Math.floor(z / FLOOR)), q = z - f * FLOOR, h = hash(a, z, p.seed), w = p.wall;
  const wall = (k: number) => shade(w, k * (vnoise(a * 0.1, z * 0.1, p.seed) > 0.7 ? 0.95 : 1) * (h < 0.03 ? 0.94 : 1));
  // an open shop under the balcony
  if (f === 0 && a >= 26 && a <= 62 && z < 21) {
    if (a === 26 || a === 62 || a === 44) return shade(p.door, 1.1);
    if (z < 7) return z === 6 ? '#d9a86a' : a % 5 === 0 ? '#7d4f30' : '#9a6540';
    if (z === 12 || z === 17) return '#8a5a3a';
    const k = Math.floor(a / 3), s = Math.floor((z - 7) / 5), c = hash(k, s, p.seed);
    return (z - 7) % 5 < 2 + c * 3 ? FLAGS[Math.floor(c * 6)] : '#3f2a26';
  }
  if (z < 5) return shade('#a08a78', a % 9 === 0 ? 0.8 : z === 4 ? 1.12 : 1);                                  // stone footing
  for (const m of DOORS[f]) {
    const d = Math.abs(a - m), t = 18 - (d > 4 ? 2 : d > 2 ? 1 : 0);
    if (d <= 5 && q < t) return d === 5 || q >= t - 1 ? '#f1e3c6' : d === 0 ? shade(p.door, 0.7) : q % 8 === 0 || d === 4 ? shade(p.door, 0.8) : p.door;
  }
  for (const m of WINDOWS[f]) {
    const e = a - m, d = Math.abs(e), t = 21 - (d > 3 ? 2 : d > 1 ? 1 : 0), lit = hash(m, f, p.seed) < 0.45;
    if (f && q >= 6 && q <= 9 && d <= 6 && (hash(m, f, 40 + p.seed) < 0.6)) { if (q > 7) return h < 0.35 ? '#e8452c' : h < 0.5 ? GOLD[1] : '#4f8f3c'; return q === 7 ? '#b5623c' : '#8f4a2c'; }
    if (q === 7 && d <= 8) return '#f4e6cb'; if (q === 6 && d <= 8) return wall(0.74);
    if (q >= 8 && q < 20 && d >= 5 && d <= 7) return q % 2 ? shade(p.shut, 0.82) : p.shut;                      // shutters, folded back
    if (d <= 4 && q >= 8 && q < t) {
      if (d === 4 || q === t - 1) return '#f4e6cb';
      if (e === 0 || q === 14) return '#e3cfa8';
      return lit ? (q > 14 && d > 1 ? '#f7d98a' : '#ffe9ad') : e + q > 15 && e + q < 18 ? '#7f97a4' : '#3c4c5c';
    }
    if (d <= 5 && q >= t && q < t + 2) return wall(1.12);
  }
  if (q === FLOOR - 1) return wall(1.16); if (q === FLOOR - 2) return wall(1.08); if (q === FLOOR - 3) return wall(0.78);
  if (a < WALL + 4 || a > FAR - 5 || Math.abs(a - 14) < 3) return wall(a === WALL + 3 || a === FAR - 5 || a === 16 ? 0.86 : 1.07);   // pilasters
  return wall(1);
};
/** Both houses are the same building, mirrored; `left` is the pink one. */
function eachSide(draw: (left: boolean, p: Paint, wall: (c: Ctx, at: number, a: number, b: number, z0: number, z1: number, col: string | ((a: number, z: number) => string | null)) => void, spot: (d: number, a: number, z: number) => [number, number]) => void) {
  for (const left of [true, false]) draw(left, left ? PINK : BLUE,
    (c, at, a, b, z0, z1, col) => (left ? wallY(c, at, a, b, z0, z1, col) : wallX(c, at, a, b, z0, z1, col)),
    (d, a, z) => (left ? [SX(d, a), SY(d, a, z)] : [SX(a, d), SY(a, d, z)]));
}
function pot(c: Ctx, X: number, Y: number, leaf: string, bloom: string) {
  c.fillStyle = '#b5623c'; c.fillRect(X - 2, Y - 4, 5, 4); c.fillStyle = '#8f4a2c'; c.fillRect(X + 1, Y - 4, 2, 4); c.fillStyle = '#d27a4e'; c.fillRect(X - 3, Y - 5, 7, 1);
  for (let i = 0; i < 26; i++) { const a = hash(i, X, 1) * 6.28, r = hash(i, X, 2) * 4.5; c.fillStyle = i % 7 === 0 ? bloom : i % 3 ? leaf : shade(leaf, 1.25); c.fillRect(Math.round(X + Math.cos(a) * r), Math.round(Y - 9 + Math.sin(a) * r), 2, 2); }
}
function houses(c: Ctx) {
  const tiles = (x: number, y: number) => ((x & 7) === 0 || (y & 7) === 0 ? '#bfae93' : '#d0c0a4');
  top(c, BACK, WALL, BACK, FAR, ROOF, tiles); top(c, WALL, FAR, BACK, WALL, ROOF, tiles);
  eachSide((_, p, wall, spot) => {
    // the far wall of the terrace, and what is kept up there
    wall(c, BACK, BACK, FAR, ROOF, ROOF + 7, shade(p.wall, 0.86)); wall(c, BACK, BACK, FAR, ROOF + 7, ROOF + 9, '#f1e3c6');
    for (const [d, a, bloom] of [[-80, 60, '#e8452c'], [-80, 8, '#ffd23f'], [-80, -14, '#d8347a']] as [number, number, string][]) { const [X, Y] = spot(d, a, ROOF); pot(c, X, Y, '#4f8f3c', bloom); }
  });
  for (const [x, y] of [[-76, 34], [34, -76]]) {                          // a water tank on each
    const X = SX(x, y), Y = SY(x, y, ROOF);
    for (let i = -7; i <= 7; i++) { const e = Math.round(Math.sqrt(49 - i * i) * 0.45); c.fillStyle = i < -4 ? '#4b525c' : i < 0 ? '#3d444e' : i < 4 ? '#313740' : '#272c34'; c.fillRect(X + i, Y - 15 - e, 1, 15 + e * 2); c.fillStyle = '#59616c'; c.fillRect(X + i, Y - 15 - e, 1, e * 2); }
    c.fillStyle = '#272c34'; c.fillRect(X - 2, Y - 18, 5, 2);
  }
  wallX(c, FAR, BACK, WALL, 0, ROOF, (a, z) => shade(PINK.wall, z < 5 ? 0.5 : z % FLOOR > 25 ? 0.8 : vnoise(a * 0.1, z * 0.1, 4) > 0.65 ? 0.66 : 0.7));
  wallY(c, FAR, BACK, WALL, 0, ROOF, (a, z) => shade(BLUE.wall, z < 5 ? 0.46 : z % FLOOR > 25 ? 0.76 : vnoise(a * 0.1, z * 0.1, 6) > 0.65 ? 0.62 : 0.66));
  eachSide((left, p, wall, spot) => {
    const front = facade(p), dim = left ? 1 : 0.94;
    wall(c, WALL, WALL, FAR, 0, ROOF, (a, z) => (dim === 1 ? front(a, z) : shade(front(a, z), dim)));
    // striped awning over the shop
    for (let d = 0; d < 9; d++) for (let a = 25; a <= 63; a++) { const [X, Y] = spot(WALL + d, a, 24 - Math.round(d * 0.7)); c.fillStyle = Math.floor(a / 4) & 1 ? '#f7f3e6' : left ? '#e8452c' : '#2f9e6e'; c.fillRect(X, Y, 1, 2); if (d === 8) c.fillRect(X, Y + 2, 1, a % 4 === 0 ? 1 : 2); }
    // the balcony: brackets and floor
    const [a, b] = BAL;
    if (left) box(c, WALL, WALL + 9, a, b, FLOOR - 2, FLOOR, '#e6d7ba', '#a8957a', '#c4b192'); else box(c, a, b, WALL, WALL + 9, FLOOR - 2, FLOOR, '#e6d7ba', '#c4b192', '#a8957a');
  });
}
/** A string of cloth flags between two pixels. */
function flags(c: Ctx, x0: number, y0: number, x1: number, y1: number, sag: number, seed: number) {
  const n = Math.abs(x1 - x0), at = (x: number) => { const u = (x - x0) / (x1 - x0); return Math.round(lerp(y0, y1, u) + Math.sin(Math.PI * u) * sag); };
  for (let i = 0; i <= n; i++) { c.fillStyle = '#6b5336'; c.fillRect(x0 + i, at(x0 + i), 1, 1); }
  for (let x = x0 + 3, i = seed; x < x1 - 4; x += 7, i++) { const y = at(x + 2), col = FLAGS[i % FLAGS.length]; for (let j = 0; j < 5; j++) { c.fillStyle = j ? col : shade(col, 0.82); c.fillRect(x + (j >> 1), y + 1 + j, 5 - (j >> 1) * 2, 1); } }
}
/** Marigolds strung along a rail: three little loops. */
function swag(c: Ctx, spot: (a: number) => [number, number], a: number, b: number, loops: number) {
  for (let i = a; i <= b; i++) { const [X, Y] = spot(i), u = (i - a) / (b - a) * loops, k = Math.round(Math.abs(Math.sin(u * Math.PI)) * 4); c.fillStyle = GOLD[i & 1]; c.fillRect(X, Y + k, 1, 2); c.fillStyle = '#d9781c'; c.fillRect(X, Y + k + 2, 1, 1); }
}

const blank = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
export interface Scene { back: HTMLCanvasElement; rails: HTMLCanvasElement; front: HTMLCanvasElement }
let cached: Scene | null = null;
export function buildScene(): Scene {
  setView(CAM);
  if (cached) return cached;
  const back = paintIsland(slab(88, 88, 1, 6), laneColor, (d, h) => (d <= 1 ? '#97876c' : h < 0.5 ? '#6b5a44' : '#5a4a38'), false);
  const c = back.getContext('2d')!;
  houses(c);

  // in front of the people upstairs: the terrace walls and the balcony rails
  const rails = blank(), g = rails.getContext('2d')!;
  eachSide((left, p, wall, spot) => {
    const w = left ? p.wall : shade(p.wall, 0.94);
    wall(g, WALL, WALL, FAR, ROOF, ROOF + 7, (a, z) => (z < ROOF + 1 ? shade(w, 0.8) : a % 6 < 2 ? shade(w, 1.1) : z > ROOF + 5 || z < ROOF + 2 ? shade(w, 1.04) : shade(w, 0.66)));
    if (left) top(g, WALL - 2, WALL + 1, WALL, FAR, ROOF + 8, '#f6e9cf'); else top(g, WALL, FAR, WALL - 2, WALL + 1, ROOF + 8, '#f6e9cf');
    swag(g, (a) => spot(WALL, a, ROOF + 5), WALL + 4, FAR - 3, 7);
    const [a, b] = BAL, iron = '#4a332c';
    wall(g, WALL + 9, a, b, FLOOR, FLOOR + 10, (q, z) => (z >= FLOOR + 9 ? '#7a5140' : z === FLOOR || q === a || q === b ? iron : q % 4 === 0 || z === FLOOR + 6 && q % 4 === 2 ? iron : null));
    swag(g, (q) => spot(WALL + 9, q, FLOOR + 9), a, b, 4);
  });
  // over the lane, between the houses
  const up = (a: number, z: number): [number, number, number, number] => [Math.round(sx(WALL, a)), Math.round(sy(WALL, a, z)), Math.round(sx(a, WALL)), Math.round(sy(a, WALL, z))];
  flags(g, ...up(-6, 80), 9, 0); flags(g, ...up(18, 82), 12, 3);
  const text = 'GOVINDA AALA RE', w = textWidth(text) + 10, X = 240 - (w >> 1), Y = 128;
  g.fillStyle = '#6b5336'; g.fillRect(X - 6, Y + 1, w + 12, 1);
  g.fillStyle = '#c23a24'; g.fillRect(X, Y, w, 13); g.fillStyle = '#e8452c'; g.fillRect(X + 1, Y + 1, w - 2, 10); g.fillStyle = GOLD[1]; g.fillRect(X, Y + 1, w, 1); g.fillRect(X, Y + 10, w, 1);
  drawText(g, text, 240, Y + 4, '#fff6df', { center: true });

  // in front of the troupe: a stack of loudspeakers on each side
  const front = blank(), s = front.getContext('2d')!;
  for (const left of [true, false]) {
    const cone = (q: number, z: number) => {
      const e = q + 0.5 - 66, lo = z < 16, d = Math.hypot(e, z + 0.5 - (lo ? 8 : 21)), r = lo ? 5 : 3.6;
      if (z === 15 || z === 0) return '#17181d'; return d < 1.5 ? '#c9ced8' : d < r - 1 ? '#50555f' : d < r ? '#7d8390' : '#2b2d35';
    };
    if (left) box(s, -34, -23, 60, 72, 0, 27, '#4a4d57', '#1f2026', cone); else box(s, 60, 72, -34, -23, 0, 27, '#4a4d57', cone, '#1f2026');
  }
  return (cached = { back, rails, front });
}

// ---- the pot ----
const potArt: Record<string, HTMLCanvasElement> = {};
/** A painted clay pot, 9 pixels in radius, with its middle at (X, Y); `broken` is the neck left on the rope. */
export function drawPot(ctx: Ctx, X: number, Y: number, hot: boolean, broken: boolean) {
  const key = `${hot}${broken}`;
  if (!potArt[key]) {
    const im = potArt[key] = document.createElement('canvas'); im.width = im.height = 31;
    const c = im.getContext('2d')!, o = 15, CLAY = ['#f0a070', '#d8794c', '#b85a36', '#8c3f27'];
    for (let j = -9; j <= 9; j++) for (let i = -10; i <= 10; i++) {
      const neck = j < -5, w = j === -9 || j === -8 ? 6 : neck ? 4 : 9.4 * Math.sqrt(Math.max(0, 1 - ((j - 1.5) / 8) ** 2));
      if (Math.abs(i) > w || broken && j > -4 + (i & 3)) continue;
      const l = -i / 10 * 0.7 - (j - 1) / 9 * 0.7;
      let col = CLAY[l > 0.45 ? 0 : l > 0 ? 1 : l > -0.45 ? 2 : 3];
      if (!neck) {
        if (j === -2 || j === 4) col = shade('#fff3d6', l > -0.2 ? 1 : 0.8);
        else if (j > -2 && j < 4 && Math.abs(((i + 20) % 6) - 3) === Math.abs(j - 1)) col = shade('#ffd23f', l > -0.2 ? 1 : 0.8);
        else if (j > -2 && j < 4) col = shade('#c8352a', l > 0 ? 1.1 : l > -0.45 ? 0.95 : 0.75);
      }
      if (j === -9 && Math.abs(i) < 6) col = '#fffdf4';
      if (j === -6) col = GOLD[(i + 10) & 1];
      c.fillStyle = col; c.fillRect(o + i, o + j, 1, 1);
    }
    if (!broken) { c.fillStyle = '#fffdf4'; c.fillRect(o - 3, o - 10, 7, 1); c.fillRect(o - 5, o - 8, 2, 3); c.fillRect(o + 3, o - 8, 1, 2); }     // curd to the brim, and over it
    const d = c.getImageData(0, 0, 31, 31), at = (x: number, y: number) => x >= 0 && y >= 0 && x < 31 && y < 31 && d.data[(y * 31 + x) * 4 + 3] > 0;
    for (let y = 0; y < 31; y++) for (let x = 0; x < 31; x++) {
      if (at(x, y)) continue;
      const n1 = at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1), n2 = hot && (at(x - 2, y) || at(x + 2, y) || at(x, y - 2) || at(x, y + 2) || at(x - 1, y - 1) || at(x + 1, y - 1) || at(x - 1, y + 1) || at(x + 1, y + 1));
      if (n1 || n2) { c.fillStyle = hot ? '#ffe23a' : '#3b2219'; c.fillRect(x, y, 1, 1); }
    }
  }
  ctx.drawImage(potArt[key], X - 15, Y - 15);
}
