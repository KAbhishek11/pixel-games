import { W, H, OX, OY, sx, sy, hash, vnoise, rand } from '../../engine/iso';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { sfx } from '../../engine/audio';
import { SX, SY, wallX, wallY, top, box, wline, sprite, stamp, type Col, type Sprite } from '../../engine/isodraw';
import { type Venue, type Drawable, type Pt, type Spectator, shade, wallText, person, sareeWoman, kurtaMan, lungiMan, SAREES } from './venue';

/**
 * An Indian gully: a concrete lane with houses along the back and across the
 * far end. World x runs down the lane (the pitch), y across it.
 */
type Ctx = CanvasRenderingContext2D;
const BACK = -44, LEFT = -112;                 // wall planes facing the lane
const X0 = -140, X1 = 112, Y0 = -68, Y1 = 57;  // slab extents
const FH = 18;                                 // storey height
const FAR = -33, NEAR = 42;                    // walking lines along the lane

/** Painted plaster with stains, damp streaks and a grimy base. */
function plaster(base: string, seed: number): Col {
  const d = shade(base, 0.9), dd = shade(base, 0.78), l = shade(base, 1.07);
  return (a, z) => {
    const h = hash(a, z, seed);
    if (z < 3) return h < 0.6 ? dd : d;
    if (vnoise(a * 0.16, z * 0.07, seed) > 0.72) return d;
    return h < 0.05 ? d : h > 0.97 ? l : base;
  };
}

// a wall face: 'x' faces the lane from the back row, 'y' faces down the lane from the end house
type Face = { run: 'x'; at: number } | { run: 'y'; at: number };
const rect = (c: Ctx, f: Face, a0: number, a1: number, z0: number, z1: number, col: Col) =>
  f.run === 'x' ? wallX(c, f.at, a0, a1, z0, z1, col) : wallY(c, f.at, a0, a1 - 1, z0, z1, col);

function windowOn(c: Ctx, f: Face, a: number, z: number, trim: string) {
  rect(c, f, a - 1, a + 7, z - 1, z, '#ece5d4');             // sill
  rect(c, f, a, a + 6, z, z + 8, trim);                      // shutters / frame
  rect(c, f, a + 1, a + 5, z + 1, z + 7, '#27323c');
  rect(c, f, a + 1, a + 5, z + 3, z + 4, '#5b6670');         // grill
  rect(c, f, a + 3, a + 4, z + 1, z + 7, '#5b6670');
}
function doorOn(c: Ctx, f: Face, a: number, color: string) {
  rect(c, f, a - 1, a + 7, 0, 15, shade(color, 0.55));
  rect(c, f, a, a + 6, 0, 14, color);
  rect(c, f, a + 3, a + 4, 0, 14, shade(color, 0.72));
  rect(c, f, a + 1, a + 2, 6, 7, '#e9d9a0');                 // latch
}

interface House {
  x0: number; x1: number; h: number; floors: number; color: string; trim: string; seed: number;
  door?: number; shop?: [number, number, string];
  windows: [number, number][];              // [x, floor]
  balconies: [number, number, number][];    // [xa, xb, floor]
  tank?: [number, number];
  posters?: number[];
}

const HOUSES: House[] = [
  { x0: LEFT, x1: -66, h: 44, floors: 2, color: '#e7a3ab', trim: '#3f7f86', seed: 11, door: -102,
    windows: [[-86, 0], [-106, 1]], balconies: [[-94, -72, 1]], tank: [-100, -62], posters: [-76] },
  { x0: -56, x1: -6, h: 62, floors: 3, color: '#74c2ba', trim: '#8a4b2a', seed: 12, shop: [-48, -16, 'KIRANA'],
    windows: [[-52, 1], [-42, 1], [-26, 1], [-52, 2]], balconies: [[-40, -12, 2]], tank: [-44, -60] },
  { x0: -6, x1: 44, h: 40, floors: 2, color: '#f1cf6c', trim: '#2f5f9a', seed: 13, door: 12,
    windows: [[-2, 0], [-2, 1], [14, 1], [30, 1]], balconies: [] },
  { x0: 44, x1: X1, h: 56, floors: 3, color: '#efe2c6', trim: '#b0413e', seed: 14, door: 60,
    windows: [[48, 0], [78, 0], [96, 0], [82, 1], [98, 1], [50, 2], [66, 2]], balconies: [[48, 74, 1], [82, 108, 2]],
    tank: [92, -62], posters: [88, 71] },
];

const ROOF: Col = (x, y) => (hash(x, y, 60) < 0.1 ? '#b5ab98' : vnoise(x * 0.1, y * 0.1, 61) > 0.68 ? '#bdb3a1' : '#c8beac');
const RAIL = '#3d3a36';
const GOODS = ['#e4572e', '#f2c94c', '#3f8f3a', '#4f8fc0', '#d6336c', '#f4f1e8'];

function waterTank(c: Ctx, x: number, y: number, z: number) {
  box(c, x, x + 7, y, y + 7, z, z + 9, '#3b3b42', (a, zz) => (zz % 3 === 2 ? '#34343a' : '#26262b'), '#1c1c20');
  top(c, x + 2, x + 5, y + 2, y + 5, z + 10, '#2a2a30');
}

/** Railing drawn on both layers so balcony spectators stand behind it. */
function railing(layers: Ctx[], xa: number, xb: number, z: number) {
  for (const c of layers) {
    wallY(c, xb, BACK, BACK + 5, z, z + 6, (a, zz) => (zz === z + 5 || a % 2 === 0 ? '#2b2926' : null));
    wallX(c, BACK + 5, xa, xb, z, z + 6, (a, zz) => (zz === z + 5 || a % 2 === 0 ? RAIL : null));
  }
}

function house(c: Ctx, fore: Ctx, o: House) {
  const side = shade(o.color, 0.72);
  const f: Face = { run: 'x', at: BACK };
  top(c, o.x0, o.x1, Y0, BACK, o.h, ROOF);
  wallX(c, BACK, o.x0, o.x1, 0, o.h + 3, plaster(o.color, o.seed));
  wallY(c, o.x1, Y0, BACK, 0, o.h + 3, plaster(side, o.seed + 40));
  wallX(c, BACK, o.x0, o.x1, o.h + 2, o.h + 3, shade(o.color, 1.12));       // parapet cap
  wallY(c, o.x1, Y0, BACK, o.h + 2, o.h + 3, shade(side, 1.12));
  for (let fl = 1; fl < o.floors; fl++) wallX(c, BACK, o.x0, o.x1, fl * FH - 1, fl * FH, shade(o.color, 0.84));
  for (const yy of [-64, -54]) for (let fl = 0; fl < o.floors; fl++) {       // windows on the visible side wall
    wallY(c, o.x1, yy, yy + 5, fl * FH + 6, fl * FH + 13, shade(o.trim, 0.7));
    wallY(c, o.x1, yy + 1, yy + 4, fl * FH + 7, fl * FH + 12, '#1f2830');
  }

  for (const [x, fl] of o.windows) windowOn(c, f, x, fl * FH + 6, o.trim);
  if (o.door !== undefined) {
    doorOn(c, f, o.door, o.trim);
    box(c, o.door - 2, o.door + 8, BACK, BACK + 3, 0, 1, '#d8d0c0', '#b0a898', '#9a9284');   // doorstep
  }
  for (const x of o.posters ?? []) {                                          // pasted bills
    const col = GOODS[(x * 7 + 100) % GOODS.length];
    wallX(c, BACK, x, x + 5, 5, 11, (a, z) => (z === 9 ? '#f4f1e8' : hash(a, z, 5) < 0.15 ? shade(col, 0.7) : col));
  }
  wallX(c, BACK, o.x1 - 3, o.x1 - 2, 0, o.h, shade(o.color, 0.6));            // drain pipe

  if (o.shop) {
    const [xa, xb, name] = o.shop;
    wallX(c, BACK, xa, xb, 0, 14, (a, z) =>
      z < 5 ? (z === 4 ? '#b08a5c' : '#8a6a48')                              // counter
        : z % 4 === 0 ? '#5a4a3a'                                            // shelves
        : hash(a, z, 91) < 0.55 ? GOODS[Math.floor(hash(a, z, 92) * GOODS.length)] : '#2a2622');
    for (let x = xa + 3; x < xb; x += 6) {                                   // hanging snack strips
      wallX(c, BACK, x, x + 1, 6, 13, (_a, z) => GOODS[(x + z) % 3]);
    }
    const stripe = (a: number) => (((a - xa) >> 1) & 1 ? '#d94a3a' : '#f1e9d6');
    top(c, xa - 1, xb + 1, BACK, BACK + 7, 16, (x) => stripe(x));
    wallX(c, BACK + 7, xa - 1, xb + 1, 14, 16, (a) => shade(stripe(a), 0.82));
    wallY(c, xb + 1, BACK, BACK + 7, 14, 16, '#a8382c');
    wallX(c, BACK, xa, xb, 17, 24, '#274b96');
    wallText(c, name, SX(xa + 4, BACK), SY(xa + 4, BACK) - 23, '#f6d74a', 1);
  }

  for (const [xa, xb, fl] of o.balconies) {
    const z = fl * FH;
    rect(c, f, xa + 3, xa + 10, z, z + 14, shade(o.trim, 0.6));              // balcony door
    rect(c, f, xa + 4, xa + 9, z, z + 13, '#232b33');
    top(c, xa, xb, BACK, BACK + 5, z, '#dbd4c6');
    wallX(c, BACK + 5, xa, xb, z - 2, z, '#aaa294');
    wallY(c, xb, BACK, BACK + 5, z - 2, z, '#8f887b');
    railing([c, fore], xa, xb, z);
  }
  if (o.tank) waterTank(c, o.tank[0], o.tank[1], o.h);
}

/** The house across the far end of the lane; its long wall faces the batter. */
function endHouse(c: Ctx) {
  const col = '#a9b6e2', lane = shade(col, 0.84), trim = '#7a4a2a';
  const f: Face = { run: 'y', at: LEFT };
  top(c, X0, LEFT, Y0, Y1, 46, ROOF);
  wallY(c, LEFT, Y0, Y1, 0, 49, plaster(lane, 21));
  wallX(c, Y1, X0, LEFT, 0, 49, plaster(col, 22));
  wallY(c, LEFT, Y0, Y1, 48, 49, shade(lane, 1.12));
  wallX(c, Y1, X0, LEFT, 48, 49, shade(col, 1.12));
  wallY(c, LEFT, Y0, Y1, FH - 1, FH, shade(lane, 0.84));
  wallX(c, Y1, X0, LEFT, FH - 1, FH, shade(col, 0.84));
  for (const y of [-36, -16, 4, 24]) windowOn(c, f, y, FH + 7, trim);
  windowOn(c, f, -34, 5, trim);
  doorOn(c, f, 38, '#3f7f5a');
  for (const x of [-134, -122]) { windowOn(c, { run: 'x', at: Y1 }, x, 5, trim); windowOn(c, { run: 'x', at: Y1 }, x, FH + 7, trim); }
  // hand-painted notice, the classic
  const s = 'STICK NO BILLS';
  wallText(c, s, SX(LEFT, 30), SY(LEFT, 30) - 14, '#b0302a', -1);
  wallY(c, LEFT, -50, -49, 0, 46, shade(lane, 0.6));                          // pipe
  waterTank(c, -132, -30, 46);
  // roof clothes line posts
  wline(c, [-137, 30, 46], [-137, 30, 57], '#5a5148');
  wline(c, [-114, 30, 46], [-114, 30, 57], '#5a5148');
  wline(c, [-137, 30, 57], [-114, 30, 57], '#3a3632', 1);
}

function inSlab(x: number, y: number, px: number, py: number) {
  const n = (vnoise(px * 0.12, py * 0.12, 8) - 0.5) * 3;
  return x >= X0 && y >= Y0 && x <= X1 + n && y <= Y1 + n;
}

const LANE = ['#c6beb0', '#b8afa1', '#aaa193', '#998f82', '#877d71', '#6f675e'];

function laneColor(x: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 1);
  if (y < BACK || x < LEFT) return LANE[3];                                   // under the houses
  if (Math.abs(Math.abs(x) - 40) < 0.55 && Math.abs(y) <= 8 && h > 0.18) return '#f3f0e6';   // chalk creases
  // rangoli by a doorstep
  { const dx = Math.round(x - 63), dy = Math.round(y + 35), d = Math.abs(dx) + Math.abs(dy);
    if (d <= 6 && (dx + dy) % 2 === 0) return d === 6 ? '#f6f3ea' : d === 4 ? '#e85a8a' : d === 2 ? '#f2c94c' : '#f6f3ea'; }
  // puddle
  { const dx = (x - 58) / 9, dy = (y - 33) / 5, d = dx * dx + dy * dy;
    if (d < 1) return d > 0.75 ? '#7f95a0' : h < 0.1 ? '#c8dbe2' : '#96b0bc'; }
  // manhole cover
  { const d = Math.hypot(x + 74, y - 24);
    if (d < 4.6) return d > 3.5 ? '#4f4a44' : (Math.round(x) + Math.round(y)) % 2 ? '#6a645c' : '#5b554e'; }
  let i = 1;
  const n = vnoise(px * 0.05, py * 0.05, 3);
  if (n > 0.62) i++; else if (n < 0.3) i--;
  if (h < 0.1) i++; else if (h > 0.93) i--;
  if (Math.abs(vnoise(px * 0.035, py * 0.06, 7) - 0.5) < 0.011) i = 4;        // cracks
  if (vnoise(px * 0.03, py * 0.03, 12) > 0.76) i += 1;                        // tarred patches
  if (y < BACK + 3) i = (Math.round(x) % 9 === 0) ? 5 : 4;                    // open drain along the houses
  else if (x < LEFT + 3) i = 4;
  if ((y > Y1 - 4 || x > X1 - 4) && h < 0.2) return h < 0.1 ? '#6f9a45' : '#557d36';   // weeds at the broken edge
  if (h < 0.003) return GOODS[Math.floor(hash(px, py, 2) * GOODS.length)];   // litter
  return LANE[Math.max(0, Math.min(5, i))];
}

const wheel = (c: Ctx, x: number, y: number) => {
  c.fillStyle = '#1b1b1d'; c.fillRect(SX(x, y) - 1, SY(x, y) - 3, 3, 3);
  c.fillStyle = '#77777c'; c.fillRect(SX(x, y), SY(x, y) - 2, 1, 1);
};

function autoRickshaw(): Sprite {
  const G1 = '#2f8f4e', G2 = '#226b3a', G3 = '#3aa55c', Y1c = '#f2c230', Y2 = '#c99a1f';
  return sprite(48, 44, 16, 32, (c) => {
    c.fillStyle = 'rgba(18,20,16,0.25)';
    for (let x = 0; x < 19; x++) c.fillRect(SX(x, 11), SY(x, 11), 3, 1);
    wheel(c, 3, 0); wheel(c, 16, 5);
    box(c, 0, 14, 0, 10, 2, 9, G3, (a, z) => (z === 5 ? Y1c : G1), G2);
    box(c, 14, 18, 2, 8, 2, 8, G3, G1, (a, z) => (z < 5 && (a === 3 || a === 7) ? '#f8f1b0' : G2));
    // cabin: dark interior, pillars, windscreen
    wallX(c, 10, 1, 14, 9, 15, (a) => (a === 1 || a === 7 || a === 13 ? '#1d1d1f' : '#3a3a3f'));
    wallY(c, 14, 0, 10, 9, 15, (a) => (a === 0 || a === 10 ? '#1d1d1f' : '#7d98a6'));
    box(c, 0, 15, 0, 10, 15, 17, Y1c, Y2, shade(Y2, 0.85));
    wheel(c, 3, 10);
  });
}

function scooter(color: string): Sprite {
  const d = shade(color, 0.72);
  return sprite(32, 30, 10, 22, (c) => {
    c.fillStyle = 'rgba(18,20,16,0.25)';
    for (let x = 0; x < 11; x++) c.fillRect(SX(x, 4), SY(x, 4), 2, 1);
    wheel(c, 1, 2); wheel(c, 9, 2);
    box(c, 0, 5, 0, 3, 2, 6, color, color, d);
    box(c, 1, 6, 0, 3, 6, 7, '#2a2a2c', '#1f1f21', '#1f1f21');
    box(c, 5, 8, 0, 3, 2, 3, d, d, d);
    box(c, 8, 9, 0, 3, 2, 9, color, color, d);
    box(c, 8, 9, -1, 4, 9, 10, '#2a2a2c', '#2a2a2c', '#1f1f21');
    c.fillStyle = '#f8f1b0'; c.fillRect(SX(9, 2), SY(9, 2, 7), 1, 1);
  });
}

interface Cloth { x: number; y: number; z: number; w: number; h: number; color: string; trim?: string; phase: number }
const CLOTHS: Cloth[] = [
  // roof line on the yellow house
  { x: 1, y: -58, z: 50, w: 4, h: 7, color: '#d94a3a', phase: 0 },
  { x: 7, y: -58, z: 50, w: 3, h: 6, color: '#f4f1e8', phase: 1 },
  { x: 12, y: -58, z: 50, w: 5, h: 10, color: SAREES[5], trim: '#f2c94c', phase: 2 },
  { x: 19, y: -58, z: 50, w: 4, h: 5, color: '#f2c94c', phase: 3 },
  { x: 25, y: -58, z: 50, w: 4, h: 8, color: '#e85a8a', phase: 4 },
  // sarees and towels over balcony railings
  { x: 50, y: BACK + 5, z: FH + 6, w: 5, h: 14, color: SAREES[0], trim: '#f2c94c', phase: 5 },
  { x: 57, y: BACK + 5, z: FH + 6, w: 5, h: 12, color: SAREES[2], trim: '#f6f3ea', phase: 6 },
  { x: -39, y: BACK + 5, z: 2 * FH + 6, w: 5, h: 13, color: SAREES[3], trim: '#f2c94c', phase: 7 },
  { x: -90, y: BACK + 5, z: FH + 6, w: 4, h: 8, color: '#4f8fc0', phase: 8 },
  { x: -84, y: BACK + 5, z: FH + 6, w: 3, h: 6, color: '#f4f1e8', phase: 9 },
  { x: 84, y: BACK + 5, z: 2 * FH + 6, w: 5, h: 13, color: SAREES[1], trim: '#b0302a', phase: 10 },
  // roof line on the end house
  { x: -135, y: 30, z: 57, w: 4, h: 7, color: '#6aa08c', phase: 11 },
  { x: -129, y: 30, z: 57, w: 5, h: 9, color: SAREES[6], trim: '#f2c94c', phase: 12 },
  { x: -122, y: 30, z: 57, w: 3, h: 5, color: '#f4f1e8', phase: 13 },
  { x: -118, y: 30, z: 57, w: 4, h: 7, color: '#e3a23c', phase: 14 },
];

function drawCloth(c: Ctx, k: Cloth, now: number) {
  const dark = shade(k.color, 0.8);
  for (let r = 0; r < k.h; r++) {
    const off = Math.round(Math.sin(now * 1.7 + k.phase + r * 0.3) * (r / k.h) * 1.3);
    for (let dx = 0; dx < k.w; dx++) {
      c.fillStyle = k.trim && r >= k.h - 2 ? k.trim : dx === 0 ? dark : k.color;
      c.fillRect(SX(k.x + dx, k.y) + off, SY(k.x + dx, k.y, k.z) + r, 1, 1);
    }
  }
}

// ---- people and traffic -----------------------------------------------------
// each route starts and ends somewhere a person can plausibly appear: a door, the alley, or the open end of the lane
const ROUTES: Pt[][] = [
  [[-99, BACK + 1], [-99, FAR], [15, FAR], [15, BACK + 1]],
  [[-61, BACK - 2], [-61, FAR], [63, FAR], [63, BACK + 1]],
  [[-32, BACK + 1], [-32, FAR], [X1 + 4, FAR]],
  [[X1 + 4, NEAR], [-104, NEAR], [LEFT + 1, NEAR]],
  [[63, BACK + 1], [63, FAR], [X1 + 4, FAR]],
  [[-32, BACK + 1], [-32, FAR], [-61, FAR], [-61, BACK - 2]],
  [[X1 + 4, NEAR], [-20, NEAR + 6], [-104, NEAR], [LEFT + 1, NEAR]],
];

interface Mover {
  x: number; y: number; path: Pt[]; speed: number; age: number; wait: number; alpha: number;
  look: Look; pose: Pose; facing: 1 | -1; kind: 'walk' | 'ride';
}

function randomLook(): Look {
  const i = Math.floor(Math.random() * 1000), r = Math.random();
  if (r < 0.3) return sareeWoman(i);
  if (r < 0.48) return kurtaMan(i);
  if (r < 0.6) return lungiMan(i);
  if (r < 0.8) return person(i, { shorts: true });
  return person(i);
}

function stepMover(m: Mover, dt: number) {
  if (!m.path.length) { m.wait -= dt; return; }
  m.age += dt;
  let rem = 0, px = m.x, py = m.y;
  for (const p of m.path) { rem += Math.hypot(p[0] - px, p[1] - py); [px, py] = p; }
  m.alpha = Math.max(0, Math.min(1, m.age / 0.4, rem / (m.speed * 0.4)));    // fade in and out at doors and lane ends
  const [tx, ty] = m.path[0];
  const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy), step = m.speed * dt;
  if (d <= step || d < 1e-6) { m.x = tx; m.y = ty; m.path.shift(); return; }
  m.x += dx / d * step; m.y += dy / d * step;
  m.pose.step += step * 0.3;
  if (Math.abs(dx - dy) > 0.2 * d) m.facing = dx - dy > 0 ? 1 : -1;
}

let cached: Venue | null = null;
export function gullyVenue(): Venue {
  if (cached) return cached;

  const ground = document.createElement('canvas');
  ground.width = W; ground.height = H;
  const g = ground.getContext('2d')!;
  const mask = new Uint8Array(W * H);

  // lane slab, painted per pixel
  const img = g.createImageData(W, H);
  const put = (px: number, py: number, hex: string) => {
    const o = (py * W + px) * 4;
    img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 255;
  };
  const world = (px: number, py: number): Pt => { const dx = px + 0.5 - OX, dy = py + 0.5 - OY; return [dy + dx / 2, dy - dx / 2]; };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = world(px, py);
    if (inSlab(x, y, px, py)) { mask[py * W + px] = 1; put(px, py, laneColor(x, y, px, py)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {              // broken concrete lip over earth
    if (mask[py * W + px]) continue;
    let depth = 0;
    for (let k = 1; k <= 6; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { depth = k; break; }
    if (!depth) continue;
    const h = hash(px, py, 4);
    put(px, py, depth <= 2 ? (h < 0.3 ? LANE[5] : LANE[4]) : h < 0.5 ? '#5d4630' : '#4d3a28');
    mask[py * W + px] = 2;
  }
  g.putImageData(img, 0, 0);

  // buildings on their own layer so we know which pixels they cover
  const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bld = layer(), fore = layer();
  const b = bld.getContext('2d')!, f = fore.getContext('2d')!;
  endHouse(b);
  top(b, -66, -56, Y0, BACK, 0, LANE[4]);                                      // alley floor
  for (const o of HOUSES) house(b, f, o);
  // roof clothes line on the yellow house
  wline(b, [0, -58, 40], [0, -58, 51], '#5a5148'); wline(b, [30, -58, 40], [30, -58, 51], '#5a5148');
  wline(b, [0, -58, 51], [30, -58, 51], '#3a3632', 1);
  // score slate on the yellow house
  wallX(b, BACK, 24, 43, 3, 17, '#6b5a48'); wallX(b, BACK, 25, 42, 4, 16, '#2f4a3c');
  const bd = b.getImageData(0, 0, W, H).data;
  for (let i = 0; i < W * H; i++) if (bd[i * 4 + 3]) mask[i] = 3;
  g.drawImage(bld, 0, 0);

  // street furniture against the houses (never in front of a player)
  const pole: [number, number] = [-58, -41];
  for (const dxp of [0, 1]) wline(g, [pole[0] + dxp, pole[1], 0], [pole[0] + dxp, pole[1], 62], '#5a5148');
  wline(g, [-63, -41, 57], [-53, -41, 57], '#4a4239'); wline(g, [-62, -41, 52], [-54, -41, 52], '#4a4239');
  wline(g, [-58, -41, 60], [-50, -37, 58], '#4a4239'); g.fillStyle = '#f8f1b0'; g.fillRect(SX(-50, -37), SY(-50, -37, 57), 2, 1);
  for (const [to, sag] of [[[LEFT, -20, 47], 5], [[44, BACK, 58], 7], [[X1, -50, 57], 9], [[-6, BACK, 63], 4], [[LEFT, 10, 47], 8]] as [[number, number, number], number][]) {
    wline(g, [pole[0], pole[1], 57], to, '#2b2926', sag);
  }
  // bicycle leaning on the wall
  for (const wx of [-25, -15]) for (let a = 0; a < 16; a++) {
    const t = a / 16 * Math.PI * 2;
    g.fillStyle = '#26262a'; g.fillRect(SX(wx + Math.cos(t) * 3.4, -42), SY(wx + Math.cos(t) * 3.4, -42, 3.6 + Math.sin(t) * 3.4), 1, 1);
  }
  const bk = (a: [number, number], c: [number, number], col = '#b0302a') => wline(g, [a[0], -42, a[1]], [c[0], -42, c[1]], col);
  bk([-25, 4], [-21, 8]); bk([-21, 8], [-16, 8]); bk([-16, 8], [-15, 4]); bk([-21, 8], [-19, 4]); bk([-19, 4], [-25, 4]);
  bk([-16, 8], [-16, 10], '#26262a'); bk([-17, 10], [-14, 10], '#26262a'); bk([-22, 9], [-20, 9], '#26262a');
  // parked scooter, sleeping dog, potted tulsi
  stamp(g, scooter('#58a6a6'), -86, -41);
  { const X = SX(38, -39), Y = SY(38, -39);
    g.fillStyle = 'rgba(18,20,16,0.25)'; g.fillRect(X - 1, Y, 9, 1);
    g.fillStyle = '#c9a26b'; g.fillRect(X, Y - 2, 6, 2); g.fillRect(X + 1, Y - 3, 4, 1); g.fillRect(X + 5, Y - 3, 2, 2);
    g.fillStyle = '#8a6a3f'; g.fillRect(X + 6, Y - 4, 1, 1); g.fillRect(X - 1, Y - 2, 1, 1); g.fillRect(X + 2, Y - 3, 2, 1); }
  for (const px of [8, 70, -106]) {
    const X = SX(px, -41), Y = SY(px, -41);
    g.fillStyle = '#b5583a'; g.fillRect(X, Y - 3, 3, 3); g.fillStyle = '#8a3f28'; g.fillRect(X + 2, Y - 3, 1, 3);
    g.fillStyle = '#3f8f3a'; g.fillRect(X, Y - 6, 3, 3); g.fillRect(X + 1, Y - 7, 1, 1); g.fillStyle = '#6fb04f'; g.fillRect(X, Y - 6, 1, 1);
  }

  const auto = autoRickshaw();
  const ride = scooter('#e06a3a');

  const walkers: Mover[] = Array.from({ length: 5 }, (_, i) =>
    ({ x: 0, y: 0, path: [], speed: rand(20, 30), age: 0, wait: i * 2.5 + rand(0, 2), alpha: 0, look: randomLook(), pose: pose(), facing: 1, kind: 'walk' as const }));
  const rider: Mover = { x: 0, y: 0, path: [], speed: 80, age: 0, wait: rand(6, 12), alpha: 0,
    look: person(4, { cap: true }), pose: pose(), facing: -1, kind: 'ride' };

  const spectators: Spectator[] = [
    // watching from balconies
    { x: -24, y: -42, z: 2 * FH, look: sareeWoman(1), back: true }, { x: -17, y: -42, z: 2 * FH, look: person(5), back: true },
    { x: 66, y: -42, z: FH, look: kurtaMan(1), back: true },
    { x: 92, y: -42, z: 2 * FH, look: person(8, { shorts: true }), back: true }, { x: 99, y: -42, z: 2 * FH, look: sareeWoman(4), back: true },
    { x: -80, y: -42, z: FH, look: person(2), back: true },
    // along the walls and the open side
    { x: 2, y: -39, look: person(11, { shorts: true }) }, { x: 26, y: -40, look: lungiMan(1) }, { x: 32, y: -39, look: person(6, { shorts: true }) },
    { x: -44, y: -40, look: kurtaMan(2) }, { x: 94, y: -39, look: sareeWoman(6) }, { x: 101, y: -40, look: person(9, { shorts: true }) },
    { x: -66, y: 51, look: person(13, { shorts: true }) }, { x: -58, y: 52, look: person(3, { shorts: true }) }, { x: -4, y: 52, look: lungiMan(2) },
    { x: 60, y: 51, look: kurtaMan(3) },
  ];

  const kids = (off: number) => (i: number): Look => person(i * 3 + off, { shorts: i % 3 !== 0, cap: i % 4 === 1 });

  cached = {
    ground, mask,
    inField: (x, y) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1,
    inRope: (x, y, k = 1) => {
      const m = 4 + (1 - k) * 60;
      return x >= LEFT + m && x <= X1 - m && y >= BACK + m && y <= Y1 - m;
    },
    fielders: [[-78, -20], [-25, 26], [6, -24], [84, -20], [86, 24]],
    spectators,
    kits: () => ({ field: kids(1), bat: kids(8), umpire: kurtaMan(0) }),
    bowlerEnd: 'brick',
    walls: { back: BACK, left: LEFT, height: 40 },
    bestKey: 'pg.gully.best',

    update(dt) {
      for (const m of walkers) {
        stepMover(m, dt);
        if (!m.path.length && m.wait <= 0) {
          const r = ROUTES[Math.floor(Math.random() * ROUTES.length)].map((p) => [p[0], p[1]] as Pt);
          if (Math.random() < 0.5) r.reverse();
          [m.x, m.y] = r.shift()!;
          m.path = r; m.age = 0; m.alpha = 0; m.speed = rand(20, 30); m.look = randomLook(); m.wait = rand(2, 9);
        }
      }
      stepMover(rider, dt);
      if (!rider.path.length && rider.wait <= 0) {
        rider.x = X1 + 6; rider.y = FAR - 3;
        rider.path = [[-61, FAR - 3], [-61, BACK - 3]];
        rider.age = 0; rider.alpha = 0; rider.wait = rand(16, 30);
        sfx.horn();
      }
    },

    drawBack(ctx, now, score) {
      ctx.drawImage(fore, 0, 0);
      for (const k of CLOTHS) drawCloth(ctx, k, now);
      wallText(ctx, `${score.runs}-${score.wkts}`, SX(27, BACK), SY(27, BACK) - 14, '#f1efe6', 1);
    },

    props(ctx) {
      const out: Drawable[] = [{ key: 76 + 54, draw: () => stamp(ctx, auto, 68, 44) }];
      for (const m of [...walkers, rider]) {
        if (!m.path.length || m.alpha <= 0) continue;
        out.push({ key: m.x + m.y, draw: () => {
          const X = SX(m.x, m.y), Y = SY(m.x, m.y);
          ctx.globalAlpha = m.alpha;
          if (m.kind === 'ride') {
            stamp(ctx, ride, m.x - 5, m.y - 1.5);
            drawPuppet(ctx, X, Y - 4, m.facing, m.look, pose({ crouch: 3, armF: 1.2, armB: 1.0 }));
          } else {
            drawShadow(ctx, X, Y);
            const s = Math.sin(m.pose.step);
            drawPuppet(ctx, X, Y, m.facing, m.look, pose({ step: m.pose.step, stride: 0.7, armF: s * 0.6, armB: -s * 0.6 }));
          }
          ctx.globalAlpha = 1;
        } });
      }
      return out;
    },

    drawOver(ctx, now) {
      // festive bunting strung across the lane to a pole on the open side
      const px = 97, zt = 46;
      for (const d of [0, 1]) wline(ctx, [px + d, Y1 - 1, 0], [px + d, Y1 - 1, zt + 2], '#5a5148');
      const cols = ['#f39a2b', '#f5f5f0', '#3f9a4a', '#e85a8a', '#4f8fc0'];
      for (let y = BACK; y <= Y1 - 1; y++) {
        const t = (y - BACK) / (Y1 - 1 - BACK);
        const X = SX(px, y), Y = SY(px, y, zt) + Math.round(Math.sin(Math.PI * t) * 7);
        ctx.fillStyle = '#3a3632'; ctx.fillRect(X, Y, 1, 1);
        if ((y - BACK) % 6 === 3) {
          const sw = Math.round(Math.sin(now * 3 + y) * 0.8);
          ctx.fillStyle = cols[((y - BACK) / 6 | 0) % cols.length];
          ctx.fillRect(X - 1, Y + 1, 3, 1); ctx.fillRect(X - 1 + sw, Y + 2, 2, 1); ctx.fillRect(X + sw, Y + 3, 1, 1);
        }
      }
    },
  };
  return cached;
}
