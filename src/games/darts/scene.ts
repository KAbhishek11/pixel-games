import { W, H, lerp } from '../../engine/iso';

/**
 * The thrower's arm and the darts, as small 3D models drawn into a depth buffer and lit in a few
 * flat tones, so they stay pixel art but move and shrink with distance properly.
 * Space: x right, y down, z away from your eye, which is level with the bull. The board is at z = 330,
 * where one unit is one pixel.
 */
export type V3 = [number, number, number];
export const CX = 240, CY = 104, R = 60;                       // the board's centre and scoring radius, in pixels
export const T_IN = 33, T_OUT = 37.5, D_IN = 55, BULL = 2.8, OUTER = 6.4;
const DEEP = 330;
/** Where the pinched fingers wait while you aim. */
export const REST: V3 = [25, 52, 134];

const SKIN = [0xf6cfa4, 0xe6b186, 0xcb8f66, 0x9c6547], NAIL = [0xffe6cf, 0xf6cdb0, 0xdca688, 0xb07a5c];
const SHIRT = [0x5a93d6, 0x3f74b8, 0x2f5a94, 0x20406c], CUFF = [0x7fb0e6, 0x5a8fce, 0x3f74b8, 0x2f5a94];
const STEEL = [0xf4f4ee, 0xc4c4bc, 0x8e8e88, 0x5c5c5a], BRASS = [0xf6dc8c, 0xd8b04e, 0xa67f30, 0x6e5220], SHAFT = [0x4a4a50, 0x34343a, 0x242428, 0x18181c];
const RED = [0xf0604e, 0xd9463a, 0xa9302a, 0x7c201e], YEL = [0xffe27a, 0xf2c230, 0xc09420, 0x8a6814];
const LINE = 0x1d1412;

const zb = new Float32Array(W * H), rgb = new Uint32Array(W * H), part = new Uint8Array(W * H);
let x0 = W, y0 = H, x1 = -1, y1 = -1, id = 0;
let layer: HTMLCanvasElement | null = null;

export function clear() {
  if (x1 >= 0) for (let y = y0; y <= y1; y++) { const a = y * W + x0, b = y * W + x1 + 1; zb.fill(0, a, b); part.fill(0, a, b); }
  x0 = W; y0 = H; x1 = -1; y1 = -1; id = 0;
}

function put(px: number, py: number, z: number, col: number) {
  if (px < 0 || py < 0 || px >= W || py >= H) return;
  const i = py * W + px, near = 1 / z;                          // bigger is nearer, and 0 is empty
  if (near <= zb[i]) return;
  zb[i] = near; rgb[i] = col; part[i] = id;
  if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
}

/** A ball, lit from the lamp up ahead and to the left. */
function ball(p: V3, r: number, pal: number[]) {
  const s = DEEP / p[2], X = CX + p[0] * s, Y = CY + p[1] * s, q = Math.max(0.5, r * s);
  for (let py = Math.round(Y - q); py <= Math.round(Y + q); py++) for (let px = Math.round(X - q); px <= Math.round(X + q); px++) {
    const nx = (px - X) / q, ny = (py - Y) / q, d = nx * nx + ny * ny;
    if (d > 1) continue;
    const nz = Math.sqrt(1 - d), l = -nx * 0.5 - ny * 0.72 + nz * 0.48;
    put(px, py, p[2] - nz * r, pal[l > 0.74 ? 0 : l > 0.24 ? 1 : l > -0.22 ? 2 : 3]);
  }
}

/** A tapered limb from a to b. */
function limb(a: V3, b: V3, ra: number, rb: number, pal: number[], own = true) {
  if (own) id++;
  const s = DEEP / Math.min(a[2], b[2]), n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) * 0.6) * s / 1.5));
  for (let i = 0; i <= n; i++) { const u = i / n; ball([lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)], lerp(ra, rb, u), pal); }
}

/** A dart with its point at `tip`, flying along `dir`: steel point, brass barrel, dark shaft, four fins. */
export function dart3(tip: V3, dir: V3) {
  const l = Math.hypot(...dir), d = dir.map((v) => v / l) as V3;
  const at = (k: number, u = 0, v = 0): V3 => [tip[0] - d[0] * k + u, tip[1] - d[1] * k + v, tip[2] - d[2] * k - (d[0] * u + d[1] * v)];
  id++; const me = id;
  limb(at(0), at(8), 0.25, 0.45, STEEL, false);
  limb(at(8), at(23), 1.15, 1.15, BRASS, false);
  for (const k of [11, 14, 17, 20]) limb(at(k), at(k + 0.6), 1.25, 1.25, STEEL, false);
  limb(at(23), at(34), 0.6, 0.6, SHAFT, false);
  const step = 0.35 * tip[2] / DEEP + 0.05;
  for (const [cu, cv, pal, tone] of [[0.71, 0.71, RED, 2], [-0.71, 0.71, RED, 1], [0.71, -0.71, YEL, 1], [-0.71, -0.71, YEL, 0]] as [number, number, number[], number][])
    for (let k = 30; k <= 42; k += Math.max(step, 0.4)) {
      const w = k < 34 ? (k - 30) * 1.05 : k > 40 ? 4.2 - (k - 40) * 0.7 : 4.2;    // swept front, square back
      for (let m = 0; m <= w; m += Math.max(step, 0.15)) { const p = at(k, cu * m, cv * m), s = DEEP / p[2]; put(Math.round(CX + p[0] * s), Math.round(CY + p[1] * s), p[2], pal[m > w - 0.6 ? Math.min(3, tone + 1) : tone]); }
    }
  id = me;
}

/** Your right arm, thumb and fingers round the grip point g. open 0 = pinching a dart, 1 = just let go. */
export function arm(g: V3, open: number) {
  const o = (x: number, y: number, z: number, ox = 0, oy = 0, oz = 0): V3 => [g[0] + x + ox * open, g[1] + y + oy * open, g[2] + z + oz * open];
  // the wrist is below and behind the grip; the elbow hangs off the bottom of the view
  const wrist = o(10, 25, -9, 0, -3, 2), elbow: V3 = [g[0] * 0.35 + 62, 128 + (g[1] - REST[1]) * 0.8, 92 + (g[2] - REST[2]) * 0.45];
  const on = (u: number): V3 => [lerp(wrist[0], elbow[0], u), lerp(wrist[1], elbow[1], u), lerp(wrist[2], elbow[2], u)];
  limb(on(0), on(0.5), 6.2, 9, SKIN); const skin = id;
  limb(on(0.4), on(1), 10.5, 13, SHIRT); limb(on(0.37), on(0.42), 10.9, 11.1, CUFF);
  // back of the hand
  const save = id; id = skin;
  limb(wrist, o(11, 7, 0, 0, -2, 2), 6.2, 6.6, SKIN, false); limb(o(11, 21, -6), o(16, 10, 1), 6, 5.4, SKIN, false); limb(o(7, 20, -7), o(3, 14, -2), 5, 4.4, SKIN, false);
  id = save;
  const finger = (a: V3, b: V3, c: V3, r: number) => { limb(a, b, r, r * 0.94, SKIN); limb(b, c, r * 0.94, r * 0.8, SKIN, false); };
  finger(o(19, 10, 3), o(21, 3, 11, 1, -5, 4), o(15, 6, 15, 5, -10, 10), 2.9);          // little finger, curled
  finger(o(16, 6, 4), o(18, -3, 12, 0, -5, 5), o(10, 1, 16, 6, -14, 11), 3.2);          // ring
  finger(o(12, 3, 4), o(12, -7, 11, 0, -4, 6), o(3, -1, 13, 5, -15, 13), 3.4);          // middle, on the front of the barrel
  finger(o(8, 3, 2), o(7, -8, 5, 0, -4, 6), o(1.5, -2.4, 6, 3, -15, 13), 3.4);          // index, over the top
  finger(o(2, 14, -3), o(-5, 8, 0, -3, -1, 3), o(-1.6, 1.8, 4, -7, -5, 8), 3.7);        // thumb, underneath
  limb(o(-2.6, 3.2, 1.6, -7, -5, 8), o(-1.8, 1.4, 2.6, -7, -5, 8), 2.1, 1.8, NAIL, false);
}

/** Put everything drawn since clear() on the picture, with a dark line round it and between fingers. */
export function flush(ctx: CanvasRenderingContext2D) {
  if (x1 < 0) return;
  if (!layer) { layer = document.createElement('canvas'); layer.width = W; layer.height = H; }
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(W - 1, x1 + 1); y1 = Math.min(H - 1, y1 + 1);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, g = layer.getContext('2d')!, im = g.createImageData(w, h), d = im.data;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x, j = ((y - y0) * w + x - x0) * 4;
    let col = -1;
    const nb = [x > 0 ? i - 1 : i, x < W - 1 ? i + 1 : i, y > 0 ? i - W : i, y < H - 1 ? i + W : i];
    if (zb[i]) {
      col = rgb[i];
      // where a nearer part overlaps this one, a soft crease in its own colour
      if (nb.some((n) => zb[n] && part[n] !== part[i] && 1 / zb[i] - 1 / zb[n] > 1.2)) col = ((col >> 16 & 255) * 0.55 << 16) | ((col >> 8 & 255) * 0.46 << 8) | ((col & 255) * 0.44);
    } else if (nb.some((n) => zb[n])) col = LINE;
    if (col < 0) continue;
    d[j] = col >> 16 & 255; d[j + 1] = col >> 8 & 255; d[j + 2] = col & 255; d[j + 3] = 255;
  }
  g.clearRect(0, 0, w, h); g.putImageData(im, 0, 0);
  ctx.drawImage(layer, 0, 0, w, h, x0, y0, w, h);
}
