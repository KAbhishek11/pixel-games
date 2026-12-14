import { sx, sy, steps } from './iso';

/**
 * Pixel-exact drawing of isometric shapes in world coordinates: walls, flat
 * surfaces, boxes and lines. Shared by every scene.
 */
type Ctx = CanvasRenderingContext2D;
export const SX = (x: number, y: number) => Math.round(sx(x, y));
export const SY = (x: number, y: number, z = 0) => Math.round(sy(x, y, z));
export type Col = string | ((a: number, b: number) => string | null);

/** Wall on the plane y = yF, running along x. Colour fn gets (x, z). */
export function wallX(c: Ctx, yF: number, xa: number, xb: number, z0: number, z1: number, col: Col) {
  const n = steps();
  for (let i = xa * n; i < xb * n; i++) {
    const x = i / n, X = SX(x, yF), Yb = SY(x, yF);
    if (typeof col === 'string') { c.fillStyle = col; c.fillRect(X, Yb - z1, 1, z1 - z0); continue; }
    for (let z = z0; z < z1; z++) { const k = col(Math.floor(x), z); if (k) { c.fillStyle = k; c.fillRect(X, Yb - z - 1, 1, 1); } }
  }
}
/** Wall on the plane x = xF, running along y. Colour fn gets (y, z). */
export function wallY(c: Ctx, xF: number, ya: number, yb: number, z0: number, z1: number, col: Col) {
  const n = steps();
  for (let i = ya * n; i <= yb * n; i++) {
    const y = i / n, X = SX(xF, y), Yb = SY(xF, y);
    if (typeof col === 'string') { c.fillStyle = col; c.fillRect(X, Yb - z1, 1, z1 - z0); continue; }
    for (let z = z0; z < z1; z++) { const k = col(n === 1 ? y : Math.floor(y), z); if (k) { c.fillStyle = k; c.fillRect(X, Yb - z - 1, 1, 1); } }
  }
}
/** Horizontal surface at height z. Colour fn gets (x, y). */
export function top(c: Ctx, xa: number, xb: number, ya: number, yb: number, z: number, col: Col) {
  const n = steps();
  for (let x = xa; x < xb; x++) for (let i = ya * n; i < yb * n; i++) {
    const y = i / n;
    const k = typeof col === 'string' ? col : col(x, n === 1 ? y : Math.floor(y));
    if (k) { c.fillStyle = k; c.fillRect(SX(x, y), SY(x, y, z), 1, 1); }
  }
}
export function box(c: Ctx, xa: number, xb: number, ya: number, yb: number, z0: number, z1: number, ct: Col, cf: Col, cs: Col) {
  top(c, xa, xb, ya, yb, z1, ct);
  wallX(c, yb, xa, xb, z0, z1, cf);
  wallY(c, xb, ya, yb, z0, z1, cs);
}
/** Straight (or sagging) line between two world points. */
export function wline(c: Ctx, a: [number, number, number], b: [number, number, number], col: string, sag = 0) {
  const xa = sx(a[0], a[1]), ya = sy(a[0], a[1], a[2]), xb = sx(b[0], b[1]), yb = sy(b[0], b[1], b[2]);
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya))));
  c.fillStyle = col;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    c.fillRect(Math.round(xa + (xb - xa) * t), Math.round(ya + (yb - ya) * t + Math.sin(Math.PI * t) * sag), 1, 1);
  }
}


export interface Sprite { im: HTMLCanvasElement; ox: number; oy: number }
/** Render world-space drawing into a small sprite whose origin is world (0,0,0). */
export function sprite(w: number, h: number, ox: number, oy: number, draw: (c: Ctx) => void): Sprite {
  const im = document.createElement('canvas');
  im.width = w; im.height = h;
  const c = im.getContext('2d')!;
  c.translate(ox - Math.round(sx(0, 0)), oy - Math.round(sy(0, 0)));
  draw(c);
  return { im, ox, oy };
}
export const stamp = (c: Ctx, s: Sprite, x: number, y: number, z = 0) => c.drawImage(s.im, SX(x, y) - s.ox, SY(x, y, z) - s.oy);
