import { W, H, sx, sy, depth, unproject, hash, vnoise } from '../../engine/iso';
import { SX, SY, wallX, wallY, top, box } from '../../engine/isodraw';
import { textPixels, textWidth } from '../../engine/font';
import { shade } from '../cricket/venue';
import { FOUL, HEAD, PIT, LW, GUTTER } from './lane';

/**
 * A dark, neon-lit bowling alley seen from behind the bowlers. Lanes run along
 * world x up the screen to the pin wall (x = XW), which faces the viewer.
 */
type Ctx = CanvasRenderingContext2D;
export const XW = -112, YW = -62, X1 = 96, Y1 = 62, WALL = 80;
export const LANES = [-45, -15, 15, 45];
export const APPROACH = 62;                      // where the wood ends and the carpet begins
export const LANE_NEON = ['#ff4fa3', '#3ff0ff', '#ffe66b', '#b46bff'];

const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function mix(a: string, b: string, t: number): string {
  const A = rgb(a), B = rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

/** A set of glowing pixels: a soft additive halo plus a bright core, drawn as two layers. */
export class Neon {
  private glow = document.createElement('canvas');
  private core = document.createElement('canvas');
  private g: Ctx; private c: Ctx;
  constructor() {
    this.glow.width = this.core.width = W; this.glow.height = this.core.height = H;
    this.g = this.glow.getContext('2d')!; this.c = this.core.getContext('2d')!;
    this.g.globalCompositeOperation = 'lighter';
  }
  dot(X: number, Y: number, color: string) {
    this.g.fillStyle = color;
    this.g.globalAlpha = 0.035; this.g.fillRect(X - 2, Y - 2, 5, 5);
    this.g.globalAlpha = 0.06; this.g.fillRect(X - 1, Y - 1, 3, 3);
    this.c.fillStyle = mix(color, '#ffffff', 0.5); this.c.fillRect(X, Y, 1, 1);
  }
  at(x: number, y: number, z: number, color: string) { this.dot(SX(x, y), SY(x, y, z), color); }
  line(a: [number, number, number], b: [number, number, number], color: string) {
    const xa = sx(a[0], a[1]), ya = sy(a[0], a[1], a[2]), xb = sx(b[0], b[1]), yb = sy(b[0], b[1], b[2]);
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya))));
    for (let i = 0; i <= n; i++) this.dot(Math.round(xa + (xb - xa) * i / n), Math.round(ya + (yb - ya) * i / n), color);
  }
  /** Text facing the viewer, centred on screen X with its top at Y. */
  label(t: string, X: number, Y: number, scale: number, color: string) {
    const x0 = X - Math.round(textWidth(t, scale) / 2);
    for (const [gx, gy] of textPixels(t)) for (let i = 0; i < scale; i++) for (let j = 0; j < scale; j++) {
      this.dot(x0 + gx * scale + i, Y + gy * scale + j, color);
    }
  }
  /** Keep the halo from spilling onto the page outside the room. */
  clip(room: HTMLCanvasElement) {
    this.g.globalCompositeOperation = 'destination-in'; this.g.globalAlpha = 1;
    this.g.drawImage(room, 0, 0);
  }
  draw(ctx: Ctx, a: number) {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
    ctx.drawImage(this.glow, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.45 + 0.55 * a;
    ctx.drawImage(this.core, 0, 0);
    ctx.globalAlpha = 1;
  }
}

const laneOf = (y: number) => LANES.reduce((m, c) => (Math.abs(y - c) < Math.abs(y - m) ? c : m));
const WOOD = ['#74523b', '#684834', '#7b5940'];
const CARPET_SPECK = ['#b02d70', '#2596a8', '#b89422', '#6a3fb0'];

function floorColor(x: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 1);
  if (x > APPROACH) {                                         // carpet: dark with a loud 80s pattern
    let c = '#17162a';
    if (Math.abs(Math.sin(x * 0.33 + y * 0.11) + Math.sin(y * 0.29 - x * 0.07)) < 0.13) c = '#2b2955';
    const k = hash(Math.floor(x / 3), Math.floor(y / 3), 7);
    if (k < 0.08 && h < 0.75) c = CARPET_SPECK[Math.floor(k * 50) % 4];
    else if (h < 0.06) c = '#1f1e38';
    return mix(c, '#000000', Math.max(0, (x - 80) / 60));
  }
  if (x > FOUL + 1.2) {                                       // approach
    const i = (Math.floor(y / 1.7) & 1) + (h < 0.08 ? 1 : 0);
    let c = shade(WOOD[i % 3], 0.9);
    const lc = laneOf(y);
    if (Math.abs(x - 50) < 0.6 && Math.abs(Math.abs(y - lc) % 4 - 2) < 0.6 && Math.abs(y - lc) < 9) c = '#2a1c16';
    return c;
  }
  const c = laneOf(y), d = Math.abs(y - c), li = LANES.indexOf(c);
  if (x < PIT) return '#050408';
  if (x > FOUL) return '#150f14';                             // foul line
  if (d <= LW) {
    let col = WOOD[(Math.floor((y - c + LW) / 1.6) & 1) + (h < 0.07 ? 1 : 0)];
    if (x < HEAD + 5) col = mix(col, '#e8e2d4', 0.16);        // lit pin deck
    for (let k = -3; k <= 3; k++) {                           // aiming arrows and dots
      if (Math.abs(y - c - k * 3) < 0.7 && Math.abs(x - (10 + Math.abs(k) * 2.4)) < 1.3) col = '#2a1a14';
      if (Math.abs(y - c - k * 3) < 0.5 && Math.abs(x - 30) < 0.6) col = '#2a1a14';
    }
    if (vnoise(px * 0.02, py * 0.35, 4) > 0.68) col = shade(col, 1.08);        // polish
    const t = Math.max(0, Math.min(1, (-x - 10) / 90));       // neon reflected in the oil
    return mix(shade(col, 0.92), LANE_NEON[li], 0.04 + 0.13 * t);
  }
  if (d <= GUTTER) return h < 0.1 ? '#1b1824' : '#110f18';
  return h < 0.1 ? '#232032' : '#1c1a28';
}

const endWall = (y: number, z: number): string => {
  const c = laneOf(y), d = Math.abs(y - c);
  if (d <= 13 && z < 13) return z < 1 ? '#0b0a12' : '#040308';               // the pit behind the pins
  if (d <= 14 && z >= 13 && z < 31) {                         // masking unit with the score monitor
    if (d <= 8 && z >= 17 && z < 28) return '#05080b';
    return z === 13 || z === 30 || d > 13 ? '#3d3870' : '#242142';
  }
  let col = d > 14.4 ? '#121024' : '#18162e';
  if (z < 3) col = '#0c0b14';
  const w = Math.min(Math.abs(z - 78), Math.abs(z - 53));     // wash from the neon tubes
  if (w < 7) col = mix(col, z > 65 ? '#ff4fa3' : '#3ff0ff', (7 - w) / 7 * 0.2);
  return hash(y, z, 5) < 0.05 ? shade(col, 0.9) : col;
};

export interface Scene { bg: HTMLCanvasElement; steady: Neon; strips: Neon; sign: Neon; spot: HTMLCanvasElement[] }

let cached: Scene | null = null;
export function buildScene(): Scene {
  if (cached) return cached;
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  const g = bg.getContext('2d')!;
  const img = g.createImageData(W, H);
  const solid = new Uint8Array(W * H);
  const put = (px: number, py: number, hex: string) => {
    const [r, gg, b] = rgb(hex), o = (py * W + px) * 4;
    img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
  };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = unproject(px, py);
    if (x >= XW && x <= X1 && y >= YW && y <= Y1) { solid[py * W + px] = 1; put(px, py, floorColor(x, y, px, py)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {             // slab edge
    if (solid[py * W + px]) continue;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && solid[(py - k) * W + px]) { put(px, py, k <= 1 ? '#2a2740' : '#0d0c14'); break; }
  }
  g.putImageData(img, 0, 0);

  wallY(g, XW, YW, Y1, 0, WALL, endWall);
  top(g, XW - 3, XW, YW, Y1 + 0.5, WALL, '#2c2950');          // wall cap

  // ---- neon ----
  const steady = new Neon(), strips = new Neon(), sign = new Neon();
  LANES.forEach((c, i) => {
    const col = LANE_NEON[i];
    for (const e of [-1, 1]) for (let x = PIT + 1; x <= FOUL; x += 0.5) strips.at(x, c + e * 14.4, 0, col);   // LED strips beside each lane
    for (let k = -9; k <= 9; k += 0.5) {                      // chevrons over the pins
      steady.at(XW, c + k, 37 + Math.abs(k) * 0.9, col);
      steady.at(XW, c + k, 42 + Math.abs(k) * 0.9, mix(col, '#ffffff', 0.3));
    }
    for (let k = -12; k <= 12; k += 2) steady.at(XW, c + k, 12, '#d6dcff');  // pin deck lights
  });
  for (let y = YW + 3; y <= Y1 - 3; y += 0.5) { steady.at(XW, y, 78, '#ff4fa3'); steady.at(XW, y, 53, '#3ff0ff'); }
  sign.label('BOWL', SX(XW, 0), SY(XW, 0, 74), 3, '#ff4fa3');
  for (let y = -15; y <= 15; y += 0.5) sign.at(XW, y, 57, '#3ff0ff');
  for (const e of [-1, 1]) {                                  // lightning bolts either side of the sign
    const zig: [number, number][] = [[29, 74], [23, 66], [27, 66], [20, 58]];
    for (let i = 0; i < zig.length - 1; i++) steady.line([XW, e * zig[i][0], zig[i][1]], [XW, e * zig[i + 1][0], zig[i + 1][1]], '#ffe66b');
    for (let i = 0; i < 5; i++) {                             // and a few stars
      const y = e * (36 + hash(i, e + 2, 30) * 22), z = 58 + hash(i, e + 5, 31) * 16, col = LANE_NEON[(i + (e > 0 ? 2 : 0)) % 4];
      steady.at(XW, y, z, col); steady.at(XW, y + 0.7, z, col); steady.at(XW, y - 0.7, z, col); steady.at(XW, y, z + 1, col); steady.at(XW, y, z - 1, col);
    }
  }
  for (let y = -61; y <= -55; y += 0.5) steady.at(84, y, 1, '#b46bff');       // glow under the counter
  for (const n of [steady, strips, sign]) n.clip(bg);

  // soft moving light pools, one per colour
  const spot = ['#ff4fa3', '#3ff0ff', '#b46bff'].map((col) => {
    const c = document.createElement('canvas');
    c.width = 72; c.height = 36;
    const s = c.getContext('2d')!;
    const [r, gg, b] = rgb(col);
    for (let y = 0; y < 36; y++) for (let x = 0; x < 72; x++) {
      const d = Math.hypot((x - 36) / 36, (y - 18) / 18);
      if (d < 1) { s.fillStyle = `rgba(${r},${gg},${b},${((1 - d) ** 2 * 0.5).toFixed(3)})`; s.fillRect(x, y, 1, 1); }
    }
    return c;
  });

  cached = { bg, steady, strips, sign, spot };
  return cached;
}

// ---- furniture (drawn every frame, depth-sorted with the people) -----------
export interface Prop { key: number; draw: (ctx: Ctx, now: number) => void }

const BALLS = ['#e0343f', '#3f8fe0', '#3fd07a', '#e0a83f', '#b46bff', '#f06aa8'];
export function drawBall(ctx: Ctx, X: number, Y: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(X - 1, Y - 5, 3, 1); ctx.fillRect(X - 2, Y - 4, 5, 3); ctx.fillRect(X - 1, Y - 1, 3, 1);
  ctx.fillStyle = shade(color, 0.65); ctx.fillRect(X + 1, Y - 2, 2, 1); ctx.fillRect(X, Y - 1, 2, 1);
  ctx.fillStyle = mix(color, '#ffffff', 0.6); ctx.fillRect(X - 1, Y - 4, 1, 1);
}

export function props(): Prop[] {
  const out: Prop[] = [];
  for (const b of [-30, 30]) {                                // ball returns between lane pairs
    out.push({ key: depth(58, b), draw: (g) => {
      box(g, 46, 58, b - 3, b + 3, 0, 5, '#2f2c46', '#1f1d30', '#161420');
      wallY(g, 58, b - 3, b + 3, 4, 5, '#4a4570');
      for (let i = 0; i < 3; i++) drawBall(g, SX(48.5 + i * 3.6, b), SY(48.5 + i * 3.6, b, 5) + 1, BALLS[(i + (b > 0 ? 3 : 0)) % 6]);
    } });
  }
  for (const [y0, y1] of [[-58, -36], [-24, -6], [6, 24], [36, 58]]) {        // benches facing the lanes
    out.push({ key: depth(70, y1), draw: (g) => {
      box(g, 66, 70, y0, y1, 0, 5, '#523576', '#2f2149', '#241a38');
      box(g, 69, 70, y0, y1, 5, 11, '#5e3f86', '#2f2149', '#2c1f44');
    } });
  }
  for (const [x, y] of [[80, -22], [82, 24]]) {               // high tables with drinks
    out.push({ key: depth(x + 6, y), draw: (g) => {
      box(g, x + 2, x + 4, y + 2, y + 4, 0, 9, '#1d1b2c', '#1d1b2c', '#14121e');
      box(g, x, x + 6, y, y + 6, 9, 10, '#3d3960', '#27243e', '#1c1a2e');
      g.fillStyle = '#3ff0ff'; g.fillRect(SX(x + 2, y + 2), SY(x + 2, y + 2, 10) - 2, 1, 2);
      g.fillStyle = '#ff9a4f'; g.fillRect(SX(x + 4, y + 4), SY(x + 4, y + 4, 10) - 2, 1, 2);
    } });
  }
  [[87, -61, 0], [78, -34, 1]].forEach(([x, y, k]) => {       // arcade cabinets, screens flickering
    out.push({ key: depth(x + 7, y), draw: (g, now) => {
      box(g, x, x + 7, y, y + 6, 0, 17, '#30245a', '#1f1838', '#171230');
      wallY(g, x + 7, y, y + 6, 6, 8, '#473d78');
      wallY(g, x + 7, y, y + 6, 15, 17, '#ffe66b');
      const f = Math.floor(now * 6);
      wallY(g, x + 7, y + 1, y + 5, 9, 15, (a, z) => {
        const v = hash(a + f * 3, z + k * 7, f);
        return v < 0.2 ? '#ff4fa3' : v < 0.45 ? '#3ff0ff' : v < 0.55 ? '#ffe66b' : '#12213a';
      });
    } });
  });
  out.push({ key: depth(84, -55), draw: (g) => {                     // snack counter
    box(g, 66, 84, -61, -55, 0, 9, '#43365f', '#261f3d', '#1b1730');
    wallY(g, 84, -61, -55, 8, 9, '#5a4a80');
    g.fillStyle = '#e8e2d0'; g.fillRect(SX(70, -58), SY(70, -58, 9) - 2, 2, 2);
    g.fillStyle = '#ff4fa3'; g.fillRect(SX(79, -58), SY(79, -58, 9) - 3, 1, 3);
  } });
  return out;
}
