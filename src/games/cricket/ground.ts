import { W, H, OX, OY, sx, sy, hash, vnoise } from '../../engine/iso';
import { textWidth } from '../../engine/font';
import { type Venue, type Spectator, type Score, wallText, person, blueKit, goldKit, UMPIRE } from './venue';

/** Field is a superellipse in world space; the boundary rope sits inside it. */
const FIELD_A = 125, FIELD_B = 80;
export const ROPE = 0.9;
export const fieldR = (x: number, y: number) =>
  Math.cbrt(Math.abs(x / FIELD_A) ** 3 + Math.abs(y / FIELD_B) ** 3);
export const inField = (x: number, y: number) => fieldR(x, y) <= 1;
export const inRope = (x: number, y: number, k = 1) => fieldR(x, y) <= ROPE * k;

export const PITCH_HALF = 50;   // pitch runs x = -50..50
export const STUMPS = 46;       // stumps at x = +/-46
export const CREASE = 40;       // popping crease

/** Trees/bushes: world position, canopy size, seed. */
export const TREES: { x: number; y: number; size: number; seed: number }[] = [
  { x: -100, y: -52, size: 1, seed: 3 },
  { x: 86, y: -62, size: 0.85, seed: 11 },
  { x: 108, y: 44, size: 0.45, seed: 23 },
  { x: -62, y: 73, size: 0.4, seed: 31 },
];

const GRASS = ['#93b552', '#7ea546', '#68913b', '#537d32', '#3f672b', '#2f5024'];
const PITCH = ['#e4d2a2', '#d8c28c', '#c9b077', '#b59a64'];
const LINE = '#f4eedc';

const rgb = (hex: string): [number, number, number] =>
  [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Edge value: <= 1 is solid ground. Noise makes the border ragged. */
function edge(x: number, y: number, px: number, py: number) {
  return fieldR(x, y) + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.07 + (hash(px, py, 9) - 0.5) * 0.02;
}

function groundColor(x: number, y: number, px: number, py: number): string {
  const ax = Math.abs(x), ay = Math.abs(y);
  const h = hash(px, py, 1);

  // pitch
  if (ax <= PITCH_HALF && ay <= 7) {
    if (Math.abs(ax - CREASE) < 0.55) return LINE;
    if (Math.abs(ax - STUMPS) < 0.55 && ay <= 5) return LINE;
    let i = 1;
    if (h < 0.16) i = 0; else if (h > 0.86) i = 2;
    if (Math.abs(ax - CREASE) < 9 && ay < 4 && h > 0.45) i++;          // worn patches
    if (vnoise(px * 0.2, py * 0.2, 2) > 0.7) i++;
    if (ay > 6.2) i = 3;
    return PITCH[Math.min(3, i)];
  }

  const r = fieldR(x, y);
  if (Math.abs(r - ROPE) < 0.008) return h < 0.85 ? LINE : '#cfc8b2';

  let i: number;
  if (r < ROPE) {
    i = (Math.floor((x + 500) / 13) & 1) ? 1 : 2;                        // mowing stripes
    if (ax < 60 && ay < 15) i = 1;                                       // the square
  } else {
    i = 3;                                                               // rough beyond the rope
    if (h < 0.012) return h < 0.006 ? '#f3e8a0' : '#f7f4ec';             // wild flowers
  }
  const n = vnoise(px * 0.06, py * 0.06, 3);
  if (n > 0.64) i++; else if (n < 0.3) i--;
  if (h < 0.09) i++; else if (h > 0.94) i--;
  if (r > 0.97) i += h < 0.4 ? 2 : 1;

  for (const t of TREES) {                                               // tree shadows
    const dx = (x - (t.x + 9 * t.size)) / (17 * t.size), dy = (y - (t.y - 3 * t.size)) / (11 * t.size);
    if (dx * dx + dy * dy < 1) { i += 1; break; }
  }
  return GRASS[Math.max(0, Math.min(5, i))];
}

/** Paint the static diorama once. Returns the canvas and a solid-ground mask. */
export function buildGround(): { canvas: HTMLCanvasElement; mask: Uint8Array } {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const mask = new Uint8Array(W * H);
  const world = (px: number, py: number): [number, number] => {
    const dx = px + 0.5 - OX, dy = py + 0.5 - OY;
    return [dy + dx / 2, dy - dx / 2];
  };
  const put = (px: number, py: number, hex: string) => {
    const [r, g, b] = rgb(hex), o = (py * W + px) * 4;
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
  };

  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = world(px, py);
    if (edge(x, y, px, py) <= 1) { mask[py * W + px] = 1; put(px, py, groundColor(x, y, px, py)); }
  }
  // earth lip under the near edges, then loose tufts fading into the page
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    if (mask[py * W + px]) continue;
    let depth = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { depth = k; break; }
    const h = hash(px, py, 4);
    if (depth) {
      put(px, py, depth <= 1 ? GRASS[5] : depth <= 3 ? (h < 0.5 ? '#5d4630' : '#4d3a28') : (h < 0.6 ? '#44331f' : '#5d4630'));
      mask[py * W + px] = 2;
      continue;
    }
    const [x, y] = world(px, py);
    const e = edge(x, y, px, py);
    if (e < 1.1 && h < (1.1 - e) * 5) { put(px, py, GRASS[h < 0.2 ? 3 : 4]); mask[py * W + px] = 2; }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, mask };
}

/** Procedural tree sprite. Anchor is the trunk base at (w/2, h-1). */
export function makeTree(size: number, seed: number): HTMLCanvasElement {
  const w = 52, h = 60;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const cx = w / 2, cy = h - 1 - 26 * size - 6;
  const R = (i: number) => hash(seed, i, 77);

  // trunk
  const th = Math.round(24 * size + 4);
  for (let i = 0; i < th; i++) {
    const wob = i > th * 0.6 ? 0 : Math.round(Math.sin(i * 0.4 + seed) * 0.6);
    ctx.fillStyle = '#6d4c30'; ctx.fillRect(cx - 1 + wob, h - 1 - i, 2, 1);
    ctx.fillStyle = '#4c3421'; ctx.fillRect(cx + 1 + wob, h - 1 - i, 1, 1);
  }
  if (size < 0.6) { // bush: no visible trunk
    ctx.clearRect(0, 0, w, h);
  }

  const blobs: [number, number, number][] = [];
  const n = size < 0.6 ? 4 : 7;
  const by = size < 0.6 ? h - 1 - 7 * size - 2 : cy;
  for (let i = 0; i < n; i++) {
    blobs.push([cx + (R(i) - 0.5) * 26 * size, by + (R(i + 20) - 0.5) * 14 * size, (6 + R(i + 40) * 5) * size + 2]);
  }
  const inside = (x: number, y: number) => blobs.some(([bx, bb, br]) => (x - bx) ** 2 + ((y - bb) * 1.15) ** 2 < br * br);
  const leaf = ['#9dbb5c', '#7ea548', '#5c8739', '#426b2e', '#2c4f25'];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    let best = 1e9, lit = 0;
    for (const [bx, bb, br] of blobs) {
      const d = Math.hypot(x - bx, y - bb) / br;
      if (d < best) { best = d; lit = ((bx - x) * 0.55 + (bb - y) * 0.85) / br; }
    }
    let i = 2 - lit * 2.2 + (hash(x, y, seed) - 0.5) * 1.6;
    if (!inside(x, y + 1)) i = 4;
    else if (!inside(x - 1, y - 1)) i -= 0.8;
    ctx.fillStyle = leaf[Math.max(0, Math.min(4, Math.round(i)))];
    ctx.fillRect(x, y, 1, 1);
  }
  return c;
}

type Ctx = CanvasRenderingContext2D;

/** Scoreboard standing along the far side; text is skewed onto the iso plane. */
function drawScoreboard(ctx: Ctx, score: Score) {
  const x0 = -52, y = -74, w = 44, hgt = 19;
  const X = Math.round(sx(x0, y)), Y = Math.round(sy(x0, y)) - 30;
  for (let i = 0; i < w; i++) {
    const cy = Y + (i >> 1);
    ctx.fillStyle = i === 0 || i === w - 1 ? '#6b5a48' : '#2a2c2e';
    ctx.fillRect(X + i, cy, 1, hgt);
    ctx.fillStyle = '#8a745c'; ctx.fillRect(X + i, cy, 1, 1); ctx.fillRect(X + i, cy + hgt - 1, 1, 1);
    if (i === 4 || i === w - 5) { ctx.fillStyle = '#5a4634'; ctx.fillRect(X + i, cy + hgt, 1, 30 - hgt + 1); }
  }
  const put = (s: string, row: number, color: string) => {
    const ox = Math.round((w - textWidth(s)) / 2);
    wallText(ctx, s, X + ox, Y + row + ((ox + 1) >> 1), color, 1);
  };
  put(`${score.runs}-${score.wkts}`, 3, '#f6edc8');
  put(`${Math.floor(score.balls / 6)}.${score.balls % 6}`, 11, '#c9c2a6');
}

function drawSightscreen(ctx: Ctx) {
  const x = -112;
  for (let i = 0; i <= 24; i++) {
    const y = 12 - i;
    const X = Math.round(sx(x, y)), Y = Math.round(sy(x, y));
    ctx.fillStyle = i % 6 === 0 ? '#c9c7bd' : '#f4f2ea';
    ctx.fillRect(X, Y - 24, 1, 21);
    ctx.fillStyle = '#b5b2a6'; ctx.fillRect(X, Y - 25, 1, 1);
    if (i === 2 || i === 22) { ctx.fillStyle = '#8a8779'; ctx.fillRect(X, Y - 3, 1, 4); }
  }
}

/** A crowd standing one or two deep around the far half of the boundary. */
function crowd(): Spectator[] {
  const out: Spectator[] = [];
  let n = 0;
  for (let deg = 196; deg <= 344; deg += 3.6) {
    // leave gaps for the trees and the scoreboard
    if ((deg > 211 && deg < 229) || (deg > 249 && deg < 273) || (deg > 299 && deg < 316)) continue;
    const rows = hash(Math.round(deg * 10), 1, 50) < 0.6 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const a = (deg + (hash(n, 2, 51) - 0.5) * 2.4) * Math.PI / 180;
      const k = r ? 0.978 : 0.945;
      const c = Math.cos(a), s = Math.sin(a);
      out.push({
        x: FIELD_A * k * Math.sign(c) * Math.abs(c) ** (2 / 3),
        y: FIELD_B * k * Math.sign(s) * Math.abs(s) ** (2 / 3),
        look: person(n * 7 + 3, { cap: n % 3 === 0 }),
      });
      n++;
    }
  }
  return out;
}

let cached: Venue | null = null;
export function groundVenue(): Venue {
  if (cached) return cached;
  const g = buildGround();
  const trees = TREES.map((t) => makeTree(t.size, t.seed));
  cached = {
    ground: g.canvas, mask: g.mask, inField, inRope,
    fielders: [[-10, -52], [-75, -38], [-80, 40], [0, 56], [88, -30], [92, 28]],
    spectators: crowd(),
    kits: (mode) => ({ field: mode === 'bat' ? goldKit : blueKit, bat: mode === 'bat' ? blueKit : goldKit, umpire: UMPIRE }),
    bowlerEnd: 'stumps',
    bestKey: 'pg.cricket.best',
    props: (ctx, _now, score) => [
      ...TREES.map((t, i) => ({ key: t.x + t.y, draw: () => {
        const im = trees[i];
        ctx.drawImage(im, Math.round(sx(t.x, t.y) - im.width / 2), Math.round(sy(t.x, t.y) - im.height + 1));
      } })),
      { key: -150, draw: () => drawScoreboard(ctx, score) },
      { key: -112, draw: () => drawSightscreen(ctx) },
    ],
  };
  return cached;
}
