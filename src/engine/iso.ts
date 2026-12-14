/** Logical (art-pixel) canvas size. Scaled up by whole device pixels. */
export const W = 480;
export const H = 360;

/** Where games centre their scores and messages: the middle of whatever part of the picture is on screen. */
let hud = W / 2;
export const HX = () => hud;
export const setHX = (x: number) => { hud = Math.round(x); };

/** Screen position of world origin. */
export const OX = 240;
export const OY = 192;

/**
 * The camera. 'iso' is the 2:1 isometric view (world x runs down-right, y
 * down-left, z up). 'behind' looks straight along -x from above: world y runs
 * across the screen and x comes toward the viewer.
 * A game picks its view before it builds or draws anything.
 */
export type View = 'iso' | 'behind';
/** A custom camera: screen x = ox + ax*x + ay*y, screen y = oy + bx*x + by*y - z. */
export interface Cam { ax: number; ay: number; bx: number; by: number; ox: number; oy: number; fine?: number }
let ax = 1, ay = -1, bx = 0.5, by = 0.5, ox = OX, oy = OY, fine = 1;
export function setView(v: View | Cam) {
  if (typeof v === 'object') { ({ ax, ay, bx, by, ox, oy } = v); fine = v.fine ?? 1; }
  else if (v === 'iso') { ax = 1; ay = -1; bx = 0.5; by = 0.5; ox = OX; oy = OY; fine = 1; }
  else { ax = 0; ay = 1.5; bx = 0.75; by = 0; ox = 240; oy = 226; fine = 2; }
}
export const sx = (x: number, y: number) => ox + ax * x + ay * y;
export const sy = (x: number, y: number, z = 0) => oy + bx * x + by * y - z;
/** World ground position under a screen pixel. */
export function unproject(px: number, py: number): [number, number] {
  const u = px + 0.5 - ox, v = py + 0.5 - oy, det = ax * by - ay * bx;
  return [(u * by - ay * v) / det, (ax * v - u * bx) / det];
}
/** Painter's-order key: larger is nearer the viewer. */
export const depth = (x: number, y: number) => bx * x + by * y;
/** Steps per world unit that painters need so a stretched axis has no gaps. */
export const steps = () => fine;

/** Deterministic integer hash -> [0,1). */
export function hash(x: number, y: number, s = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0,1). */
export function vnoise(x: number, y: number, s = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
