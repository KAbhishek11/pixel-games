import { W, H, sx, unproject, hash, vnoise, clamp } from './iso';
import { drawText } from './font';

/**
 * The floating slab every scene stands on, painted once into a canvas: a shape
 * (inside where edge() <= 1), a colour for each pixel of it, an earth lip down
 * its front edges and a few loose tufts round the rim.
 */
export const GRASS = ['#93b552', '#7ea546', '#68913b', '#537d32', '#3f672b', '#2f5024'];
export type Painter = (x: number, y: number, px: number, py: number) => string;

/** A rounded slab of half-size a by b, with a slightly ragged edge. */
export const slab = (a: number, b: number, rag = 1, p = 5) => (x: number, y: number, px: number, py: number) =>
  (Math.abs(x / a) ** p + Math.abs(y / b) ** p) ** (1 / p)
  + rag * ((vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.07 + (hash(px, py, 9) - 0.5) * 0.02);

/** Dithered grass, darker where `shade` says (tree shadows). */
export function grass(px: number, py: number, shade = 0): string {
  const h = hash(px, py, 1);
  if (h < 0.012) return h < 0.006 ? '#f3e8a0' : '#f7f4ec';    // wild flowers
  let i = 3 + shade;
  const n = vnoise(px * 0.06, py * 0.06, 3);
  if (n > 0.64) i++; else if (n < 0.3) i--;
  if (h < 0.09) i++; else if (h > 0.94) i--;
  return GRASS[clamp(i, 0, 5)];
}

/** Paint the slab. `lip` colours the front edge: d = rows below the top surface (1..5). */
export function paintIsland(edge: ReturnType<typeof slab>, color: Painter,
  lip: (d: number, h: number) => string = (d, h) => (d <= 1 ? GRASS[5] : d <= 3 ? (h < 0.5 ? '#5d4630' : '#4d3a28') : (h < 0.6 ? '#44331f' : '#5d4630')),
  tufts = true): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H), mask = new Uint8Array(W * H);
  const put = (px: number, py: number, hex: string) => {
    const o = (py * W + px) * 4;
    img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 255;
  };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = unproject(px, py);
    if (edge(x, y, px, py) <= 1) { mask[py * W + px] = 1; put(px, py, color(x, y, px, py)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    if (mask[py * W + px]) continue;
    let d = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { d = k; break; }
    const h = hash(px, py, 4);
    if (d) { put(px, py, lip(d, h)); mask[py * W + px] = 2; continue; }
    if (!tufts) continue;
    const [x, y] = unproject(px, py), v = edge(x, y, px, py);
    if (v < 1.08 && h < (1.08 - v) * 6) put(px, py, GRASS[h < 0.2 ? 3 : 4]);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Floating text that rises and blinks out: the "GOAL!" / "+3" of every game. */
export interface Msg { text: string; color: string; t: number; x: number; y: number; scale: number }
export const say = (text: string, color: string, x: number, y: number, scale = 2): Msg =>
  ({ text, color, t: 0, x: clamp(x, 40, W - 40), y, scale });
/** Ages a message; returns null once it has gone. */
export const tickMsg = (m: Msg | null, dt: number, life = 1.2) => (m && (m.t += dt) < life ? m : null);
export function drawMsg(ctx: CanvasRenderingContext2D, m: Msg | null, outline = '#22301a') {
  if (!m || (m.t > 1 && Math.floor(m.t * 20) % 2)) return;
  drawText(ctx, m.text, m.x, m.y - Math.min(1, m.t * 3) * 8, m.color, { outline, center: true, scale: m.scale });
}

/** A walking body: moves toward (x, y) at speed, turns to face the way it goes. Returns whether it moved. */
export interface Walker { x: number; y: number; f: 1 | -1; step: number }
export function walk(b: Walker, x: number, y: number, speed: number, dt: number): boolean {
  const dx = x - b.x, dy = y - b.y, d = Math.hypot(dx, dy), st = speed * dt;
  if (d <= st || d < 1e-6) { b.x = x; b.y = y; return false; }
  b.x += dx / d * st; b.y += dy / d * st; b.step += st * 0.35;
  const scr = sx(dx, dy) - sx(0, 0);
  if (Math.abs(scr) > 0.3) b.f = scr > 0 ? 1 : -1;
  return true;
}
/** Which way to face to look at a point. */
export const faceTo = (x0: number, y0: number, x1: number, y1: number): 1 | -1 => (sx(x1 - x0, y1 - y0) - sx(0, 0) >= 0 ? 1 : -1);
