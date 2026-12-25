import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box, top } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look } from '../../engine/puppet';
import { drawText, textWidth } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, say, tickMsg, drawMsg, walk, type Msg, type Walker } from '../../engine/island';
import { person, sareeWoman, kurtaMan, shade } from '../cricket/venue';

/**
 * Patang: kite fighting from the rooftops at Makar Sankranti. Your string and a
 * rival's lie across each other. His sags, then draws straight; while it is
 * taut and yellow, click to pull and saw through some of its strands. A quick
 * pull cuts two. Pull on a slack string, or let him stay taut, and yours frays
 * instead. Cut as many kites as you can before the sun goes down, with three
 * kites of your own.
 * World x runs down-right, y down-left, z up. The kites live in screen pixels.
 */
type Ctx = CanvasRenderingContext2D;
type XY = [number, number];
const DAY = 100, KITES = 3, STRANDS = 5, GOOD_CUTS = 5;
const DEEP = 0.24;                                 // seconds after it draws taut in which a pull cuts two
const CAM = { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 240, oy: 270 };

// ---- the rooftops ----
interface House { x0: number; x1: number; y0: number; y1: number; z: number; wall: string; roof: string }
const HOUSES: House[] = [
  { x0: -52, x1: -18, y0: -56, y1: -24, z: 24, wall: '#efe3cf', roof: '#d9cbb2' },
  { x0: -16, x1: 18, y0: -70, y1: -36, z: 40, wall: '#8fb8d0', roof: '#cfd6d4' },
  { x0: -70, x1: -36, y0: -16, y1: 18, z: 40, wall: '#e8c06a', roof: '#dccfae' },
  { x0: 24, x1: 68, y0: -28, y1: 16, z: 40, wall: '#e59a84', roof: '#d9c3b0' },
  { x0: -28, x1: 16, y0: 24, y1: 68, z: 40, wall: '#9cc49a', roof: '#d3cdb8' },
];
const [BACK, RIGHT_FAR, LEFT_FAR, RIGHT, MINE] = HOUSES;
const ME: XY = [-2, 40];
const RIVALS: { at: XY; h: House }[] = [{ at: [40, -2], h: RIGHT }, { at: [0, -50], h: RIGHT_FAR }, { at: [52, 4], h: RIGHT }, { at: [10, -46], h: RIGHT_FAR }];

function paintHouse(g: Ctx, h: House, seed: number) {
  const face = (k: number, from: number, to: number) => (a: number, z: number) => {
    const u = (Math.floor(a - from)) % 12, v = z % 20, s = shade(h.wall, k);
    if (z % 20 === 19) return shade(h.wall, k * 0.86);                                   // a ledge at each floor
    if (a - from < 2 || to - a < 2) return s;
    if (z < 13 && Math.floor((a - from) / 12) === 1 && u > 2 && u < 9) return u === 3 || u === 8 || z === 12 ? '#f1ead9' : '#6b4630';   // the door
    if (u > 3 && u < 9 && v > 5 && v < 14) return u === 4 || u === 8 || v === 13 || v === 6 ? '#f1ead9' : hash(Math.floor(a), z, seed) < 0.2 ? '#5f7f92' : '#466474';
    return hash(Math.floor(a), z, seed) < 0.05 ? shade(h.wall, k * 0.94) : s;
  };
  box(g, h.x0, h.x1, h.y0, h.y1, 0, h.z, h.roof, face(0.96, h.x0, h.x1), face(0.82, h.y0, h.y1));
  // the roof: a tiled floor inside a low parapet
  top(g, h.x0 + 2, h.x1 - 2, h.y0 + 2, h.y1 - 2, h.z, (x, y) => ((x - h.x0) % 8 === 0 || Math.floor(y - h.y0) % 8 === 0 ? shade(h.roof, 0.93) : h.roof));
  box(g, h.x0, h.x1, h.y0, h.y0 + 2, h.z, h.z + 4, '#f4eee0', shade(h.wall, 0.9), shade(h.wall, 0.8));
  box(g, h.x0, h.x0 + 2, h.y0, h.y1, h.z, h.z + 4, '#f4eee0', shade(h.wall, 0.9), shade(h.wall, 0.8));
}

// ---- the sky, painted once for each time of day ----
const SKIES = [['#8cc7e8', '#c9e8f4', '#ffffff'], ['#a5c9e2', '#fbe0b0', '#fff3dc'], ['#a69bcb', '#f7b78c', '#ffd9b8']];
function paintSky(k: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, [hi, lo, cloud] = SKIES[k];
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  for (let y = 0; y < 262; y++) for (let x = 96; x < 384; x++) {
    const r = (Math.abs((x - 240) / 126) ** 4 + Math.abs((y - 118) / 124) ** 4) ** 0.25 + (vnoise(x * 0.07, y * 0.07, 2) - 0.5) * 0.12;
    if (r > 1 || (r > 0.95 && hash(x, y, 3) < (r - 0.95) * 16)) continue;               // a soft, crumbling edge
    const u = clamp(Math.floor((y / 230 + (hash(x, y, 1) - 0.5) * 0.08) * 7) / 6, 0, 1);  // a few dithered bands
    const puff = vnoise(x * 0.028, y * 0.075, 8) * 0.7 + vnoise(x * 0.09, y * 0.16, 9) * 0.3;
    g.fillStyle = puff > 0.74 ? cloud : `rgb(${[0, 1, 2].map((i) => Math.round(lerp(ch(hi, i), ch(lo, i), u))).join()})`;
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

interface Scene { sky: HTMLCanvasElement[]; town: HTMLCanvasElement }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  const town = paintIsland(slab(76, 76, 0.5, 6), (x, y, px, py) => {
    const h = hash(px, py, 6);
    if (HOUSES.some((o) => x > o.x0 - 3 && x < o.x1 + 3 && y > o.y0 - 3 && y < o.y1 + 3)) return h < 0.1 ? '#a79c8c' : '#b8ad9c';   // a kerb round each house
    return h < 0.08 ? '#c7ab82' : h > 0.95 ? '#dcc49c' : '#d2b78e';
  }, (d, h) => (d <= 1 ? '#a58a63' : h < 0.5 ? '#7a6248' : '#6a543d'), false);
  const g = town.getContext('2d')!;
  HOUSES.forEach((h, i) => paintHouse(g, h, i + 1));
  // a water tank and washing on the line
  box(g, -46, -36, -50, -42, BACK.z, BACK.z + 10, '#4a4f55', '#2f3338', '#25282c');
  const z = LEFT_FAR.z, a: XY = [-66, -8], b: XY = [-66, 14];
  for (const [x, y] of [a, b]) box(g, x, x + 1, y, y + 1, z, z + 15, '#7a5a3a', '#7a5a3a', '#7a5a3a');
  for (let i = 0; i <= 22; i++) {
    const X = SX(-66, -8 + i), Y = SY(-66, -8 + i, z + 14) + Math.round(Math.sin(i / 22 * Math.PI) * 2);
    g.fillStyle = '#f4f1e8'; g.fillRect(X, Y, 1, 1);
    if (i > 2 && i < 20 && i % 6 > 1) { g.fillStyle = ['#d6336c', '#2a9d8f', '#e8a013', '#7b3fa0'][Math.floor(i / 6)]; g.fillRect(X, Y + 1, 1, 7); }
  }
  return (cached = { sky: [0, 1, 2].map(paintSky), town });
}

// ---- kites ----
const PAIRS: [string, string][] = [['#d9463a', '#ffd34d'], ['#7b3fa0', '#f59ac0'], ['#2a9d6f', '#f4f1e8'], ['#e4572e', '#3a3a44'], ['#c2185b', '#8fe0d0'], ['#e8a013', '#7a2f1c']];
const MY_COL: [string, string] = ['#2f6fd0', '#ffffff'];
/** An Indian fighter kite: a paper diamond on a spine and a bow, with a small fin at the foot. */
function drawKite(c: Ctx, X: number, Y: number, r: number, [a, b]: [string, string], tilt: number) {
  X = Math.round(X); Y = Math.round(Y);
  for (let dy = -r; dy <= r + 3; dy++) {
    const w = r - Math.abs(dy), off = Math.round(dy * tilt);
    if (dy > r - 1) {                              // the fin; on a far-off kite just a dot of tail
      if (r > 5) { const f = dy - r + 1 >> 1; c.fillStyle = shade(a, 0.75); c.fillRect(X - f + off, Y + dy, f * 2 + 1, 1); }
      else if (dy === r) { c.fillStyle = shade(a, 0.75); c.fillRect(X + off, Y + dy, 1, 2); }
      continue;
    }
    c.fillStyle = a; c.fillRect(X - w + off, Y + dy, w * 2 + 1, 1);
    if (r > 5) {                                    // a band of the second colour, and a light half
      if (dy > -2 && dy < 3) { c.fillStyle = b; c.fillRect(X - w + off, Y + dy, w * 2 + 1, 1); }
      c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(X - w + off, Y + dy, w, 1);
      if (Math.abs(w - Math.round(r * 0.45)) < 1 && dy < 0) { c.fillStyle = b; c.fillRect(X + off - 1, Y + dy, 3, 1); }
    }
    c.fillStyle = 'rgba(40,24,16,0.55)'; c.fillRect(X + off, Y + dy, 1, 1);
  }
}

interface Loose { x: number; y: number; t: number; col: [string, string]; dir: 1 | -1 }
interface Fan { x: number; y: number; z: number; look: Look; f: 1 | -1; hop: number }
type Phase = 'meet' | 'fight' | 'cut' | 'lost' | 'over';
type Line = 'slack' | 'tighten' | 'feint' | 'taut';
const HERO: Look = { shirt: '#2f6fd0', shade: '#2456a4', pants: '#3a3a44', skin: '#c98f62', hat: '#1f1a17', hair: '#1f1a17' };

class Patang implements Game {
  private s = buildScene();
  private phase: Phase = 'meet';
  private t = 0; private now = 0; private left = DAY;
  private cuts = 0; private kites = KITES;
  private mine = STRANDS; private his = 3; private hisMax = 3;
  private line: Line = 'slack'; private lt = 0; private lT = 1.4;
  private rest = 0;                                // > 0 just after a pull, before you can pull again
  private pull = 9; private spark = 9; private sparkMine = false;
  private col = PAIRS[0]; private rival = 0;
  private loose: Loose[] = [];
  private fans: Fan[] = [];
  private kids: (Walker & { look: Look })[] = [];
  private best = Number(localStorage.getItem('pg.patang.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 0.2;

  constructor() {
    const on = (h: House, x: number, y: number, look: Look, f: 1 | -1) => this.fans.push({ x, y, z: h.z, look, f, hop: 9 });
    on(MINE, -14, 46, sareeWoman(2), 1); on(MINE, 6, 58, person(4), 1); on(MINE, -20, 32, kurtaMan(1), 1);
    on(LEFT_FAR, -48, -8, person(9), 1); on(LEFT_FAR, -46, 8, sareeWoman(5), 1); on(LEFT_FAR, -56, 2, person(12), 1);
    on(BACK, -34, -28, person(3), 1); on(BACK, -26, -42, kurtaMan(2), -1); on(BACK, -48, -30, sareeWoman(0), 1);
    on(RIGHT, 58, -14, sareeWoman(3), -1); on(RIGHT, 36, -20, person(7), -1);
    RIVALS.forEach((r, i) => on(r.h, r.at[0], r.at[1], person(i * 4 + 2, { cap: i % 2 === 0 }), -1));
    this.kids = [[36, 40], [48, 34], [40, 54]].map(([x, y], i) => ({ x, y, f: 1 as const, step: 0, look: person(i * 6 + 5, { shorts: true }) }));
    this.meet();
  }

  private get level() { return this.cuts; }
  private get window() { return Math.max(0.34, 0.8 - this.level * 0.045); }
  private flash(text: string, color: string, x: number, y: number, scale = 2) { this.msg = say(text, color, x, y, scale); }

  private meet() {
    this.phase = 'meet'; this.t = 0;
    this.rival = this.cuts % RIVALS.length; this.col = PAIRS[this.cuts % PAIRS.length];
    this.hisMax = this.his = Math.min(7, 3 + Math.floor(this.cuts / 2));
    this.setLine('slack');
    sfx.flutter();
  }
  private setLine(l: Line) {
    this.line = l; this.lt = 0;
    const quick = Math.min(1, this.level / 12);
    this.lT = l === 'slack' ? rand(0.5, 1.7 - quick * 0.6) : l === 'taut' ? this.window : lerp(0.55, 0.32, quick);
    if (l === 'taut') this.autoAt = Math.random() < 0.12 ? 9 : rand(0.1, 0.34);
  }
  /** 0 = his string hangs loose, 1 = drawn straight. */
  private tension() {
    const u = clamp(this.lt / this.lT, 0, 1);
    return this.line === 'slack' ? 0 : this.line === 'taut' ? 1 : this.line === 'tighten' ? u * 0.9 : Math.sin(u * Math.PI) * 0.55;
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.cuts = 0; this.kites = KITES; this.mine = STRANDS; this.left = DAY; this.newBest = false; this.loose = []; this.meet(); }
      return;
    }
    if (this.phase !== 'fight' || this.rest > 0) return;
    this.rest = 0.25; this.pull = 0;
    const [x, y] = this.cross();
    if (this.line === 'taut') {
      const deep = this.lt < DEEP;
      this.his -= deep ? 2 : 1; this.spark = 0; this.sparkMine = false;
      sfx.snip();
      if (this.his <= 0) { this.win(); return; }
      this.flash(deep ? 'DEEP CUT!' : 'CUT', deep ? '#ffe66b' : '#ffffff', x, y - 16, 1);
      this.setLine('slack');
    } else {
      this.fray(this.line === 'slack' ? 'SLACK!' : 'TOO SOON!');
      if (this.phase === 'fight' && this.line !== 'slack') this.setLine('slack');
    }
  }
  private fray(why: string) {
    const [x, y] = this.cross();
    this.mine--; this.spark = 0; this.sparkMine = true;
    sfx.snip();
    if (this.mine > 0) { this.flash(why, '#ff9a80', x, y - 16, 1); return; }
    this.kites--; this.phase = 'lost'; this.t = 0;
    const [kx, ky] = this.myKite();
    this.loose.push({ x: kx, y: ky, t: 0, col: MY_COL, dir: 1 });
    this.flash('YOUR KITE IS CUT', '#ff9a80', 240, 130, 1);
    sfx.snip(); sfx.groan();
  }
  private win() {
    const [x, y] = this.hisKite();
    this.loose.push({ x, y, t: 0, col: this.col, dir: -1 });
    this.cuts++; this.mine = Math.min(STRANDS, this.mine + 1);
    this.phase = 'cut'; this.t = 0;
    this.flash('KAI PO CHE!', '#ffe66b', 240, 130, 2);
    sfx.cheer(true); sfx.dhol();
    this.fans.forEach((f) => { f.hop = -hash(f.x, f.y, 2) * 0.3; });
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.pull += dt; this.spark += dt;
    this.rest = Math.max(0, this.rest - dt);
    this.msg = tickMsg(this.msg, dt, this.phase === 'fight' ? 0.7 : 1.4);
    for (const f of this.fans) f.hop = Math.min(9, f.hop + dt);
    for (const k of this.loose) { k.t += dt; k.x += k.dir * (14 + k.t * 9) * dt; k.y += (k.t * 26 - 8) * dt; }
    this.loose = this.loose.filter((k) => k.t < 3.6);
    this.chase(dt);
    if (this.phase === 'over') { if (this.auto && this.t > 3) this.onClick(); return; }
    this.left -= dt;
    if (this.left <= 0) { this.left = 0; this.finish(); return; }

    if (this.phase === 'meet' && this.t > 1.1) { this.phase = 'fight'; this.t = 0; this.setLine('slack'); }
    else if (this.phase === 'cut' && this.t > 1.7) this.meet();
    else if (this.phase === 'lost' && this.t > 1.8) {
      if (this.kites <= 0) { this.finish(); return; }
      this.mine = STRANDS; this.phase = 'meet'; this.t = 0; sfx.flutter();               // the same rival waits for you
    } else if (this.phase === 'fight') {
      this.lt += dt;
      if (this.auto && this.line === 'taut' && this.lt > this.autoAt) { this.onClick(); return; }
      if (this.lt < this.lT) return;
      if (this.line === 'slack') this.setLine(this.level >= 3 && Math.random() < 0.25 ? 'feint' : 'tighten');
      else if (this.line === 'feint') this.setLine('slack');
      else if (this.line === 'tighten') this.setLine('taut');
      else { this.fray('HE SAWS YOURS'); if (this.phase === 'fight') this.setLine('slack'); }
    }
  }
  private finish() {
    const justCut = this.phase === 'cut';                                                 // that cut has had its own drum
    this.phase = 'over'; this.t = 0;
    this.newBest = this.cuts > this.best;
    if (this.newBest) { this.best = this.cuts; localStorage.setItem('pg.patang.best', String(this.best)); }
    if (!justCut) sfx.dhol(this.newBest || this.cuts >= GOOD_CUTS);
  }
  /** The children in the street run after whatever is coming down. */
  private chase(dt: number) {
    const k = this.loose[this.loose.length - 1];
    this.kids.forEach((b, i) => {
      const u = k ? clamp((k.x - 240) / 6, -11, 11) : 0;                                  // along the open corner, left or right
      const home: XY = [[36, 40], [48, 34], [40, 54]][i] as XY;
      walk(b, home[0] + u, home[1] - u, 26, dt);
    });
  }

  // ---- where things are on the screen ---------------------------------------
  private hand(at: XY, z: number, f: 1 | -1): XY { return [SX(...at) + f * 4, SY(at[0], at[1], z) - 14]; }
  private myHand() { return this.hand(ME, MINE.z, 1); }
  private hisHand() { const r = RIVALS[this.rival]; return this.hand(r.at, r.h.z, -1); }
  private myKite(): XY {
    const tug = this.pull < 0.3 ? Math.sin(this.pull / 0.3 * Math.PI) * 6 : 0;
    const u = this.phase === 'meet' && this.mine === STRANDS && this.kites < KITES ? clamp(this.t / 1, 0, 1) : 1;
    const [hx, hy] = this.myHand(), x = 296 + Math.sin(this.now * 0.9) * 4 - tug, y = 88 + Math.sin(this.now * 1.4) * 3 + tug;
    return [lerp(hx + 10, x, u), lerp(hy - 20, y, u)];
  }
  private hisKite(): XY {
    const u = this.phase === 'meet' ? 1 - (1 - clamp(this.t / 1, 0, 1)) ** 2 : 1, ten = this.tension() * 4;
    return [lerp(150, 184, u) + Math.sin(this.now * 1.1 + 2) * 4 + ten, lerp(130, 90, u) + Math.sin(this.now * 1.6) * 3 + ten];
  }
  /** Where the two strings lie across each other. */
  private cross(): XY {
    const [ax, ay] = this.myHand(), [bx, by] = this.myKite(), [cx, cy] = this.hisHand(), [dx, dy] = this.hisKite();
    const det = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx), u = det ? ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / det : 0.5;
    return [ax + (bx - ax) * u, ay + (by - ay) * u];
  }

  // ---- drawing ---------------------------------------------------------------
  private string(ctx: Ctx, a: XY, b: XY, sag: number, col: string, wide = 1, shake = 0) {
    const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));
    ctx.fillStyle = col;
    for (let i = 0; i <= n; i++) {
      const u = i / n, s = Math.sin(u * Math.PI), j = shake ? Math.round(Math.sin(u * 18 + this.now * 70) * shake * s) : 0;
      ctx.fillRect(Math.round(lerp(a[0], b[0], u)) + j - (wide >> 1), Math.round(lerp(a[1], b[1], u) + s * sag) - (wide >> 1), wide, wide);
    }
  }
  private drawSky(ctx: Ctx) {
    const u = (1 - this.left / DAY) * 2, i = Math.min(1, Math.floor(u)), a = clamp(u - i, 0, 1);
    ctx.drawImage(this.s.sky[i], 0, 0);
    ctx.globalAlpha = a; ctx.drawImage(this.s.sky[i + 1], 0, 0); ctx.globalAlpha = 1;
    // the sun is the clock
    const day = 1 - this.left / DAY, X = Math.round(lerp(152, 142, day)), Y = Math.round(lerp(66, 178, day));
    for (let dy = -8; dy <= 8; dy++) { const w = Math.floor(Math.sqrt(72 - dy * dy)); ctx.fillStyle = day > 0.7 ? '#ff9a5a' : '#ffe27a'; ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1); }
    // other people's kites, far off
    for (let k = 0; k < 7; k++) {
      const x = 150 + hash(k, 1, 4) * 180 + Math.sin(this.now * 0.5 + k * 2) * 6, y = 72 + hash(k, 2, 4) * 62 + Math.sin(this.now * 0.8 + k) * 4;
      this.string(ctx, [x, y], [x + (k % 2 ? 16 : -16), y + 40], 5, 'rgba(255,255,255,0.45)');
      drawKite(ctx, x, y, 3, PAIRS[(k + 2) % PAIRS.length], Math.sin(this.now + k) * 0.2);
      if (day > 0.72) for (let j = 1; j < 4; j++) { ctx.fillStyle = '#fff0a0'; ctx.fillRect(Math.round(x + (k % 2 ? 4 : -4) * j) - 1, Math.round(y + 10 * j + 3), 2, 2); }   // paper lanterns at dusk
    }
  }
  private people(ctx: Ctx) {
    const me = this.phase === 'cut', r = RIVALS[this.rival];
    const list: { key: number; draw: () => void }[] = this.fans.map((f) => ({ key: depth(f.x, f.y), draw: () => {
      const rival = f.x === r.at[0] && f.y === r.at[1], up = f.hop > 0 && f.hop < 1.3 && !rival;
      const X = SX(f.x, f.y), Y = SY(f.x, f.y, f.z);
      drawShadow(ctx, X, Y);
      drawPuppet(ctx, X, Y - (up ? Math.round(Math.abs(Math.sin(f.hop * 9)) * 4) : 0), f.f, f.look,
        rival ? (me ? pose({ armF: 0.4, armB: -0.2, lean: 1 }) : pose({ armF: 2.3 - this.tension() * 0.5, armB: 1.9, lean: -Math.round(this.tension() * 2) }))
          : up ? pose({ armF: 2.8, armB: -2.8 }) : pose({ armF: f.x === -14 ? 1.2 : 0.2 }));
    } }));
    list.push({ key: depth(...ME), draw: () => {
      const X = SX(...ME), Y = SY(ME[0], ME[1], MINE.z), p = this.pull < 0.25;
      drawShadow(ctx, X, Y);
      drawPuppet(ctx, X, Y - (me ? Math.round(Math.abs(Math.sin(this.t * 9)) * 4) : 0), 1, HERO, me ? pose({ armF: 2.8, armB: -2.8 }) : pose({ armF: p ? 1.2 : 2.3, armB: p ? 0.8 : 1.9, lean: p ? -2 : 0 }));
    } });
    list.sort((p, q) => p.key - q.key).forEach((d) => d.draw());
    // the firki: the helper beside you holds the spool
    const X = SX(-14, 46) + 7, Y = SY(-14, 46, MINE.z) - 9;
    ctx.fillStyle = '#7a4a2a'; ctx.fillRect(X - 2, Y, 6, 1); ctx.fillStyle = '#f59ac0'; ctx.fillRect(X - 1, Y - 1, 4, 3);
  }
  private strands(ctx: Ctx, X: number, label: string, n: number, max: number, col: string) {
    const w = textWidth(label) + 3 + max * 4;
    X = Math.round(X - w / 2);
    drawText(ctx, label, X, 52, col);
    for (let i = 0; i < max; i++) { ctx.fillStyle = i < n ? col : 'rgba(60,60,70,0.25)'; ctx.fillRect(X + textWidth(label) + 3 + i * 4, 51, 2, 7); }
  }

  draw(ctx: Ctx) {
    this.drawSky(ctx);
    ctx.drawImage(this.s.town, 0, 0);
    this.kids.slice().sort((a, b) => depth(a.x, a.y) - depth(b.x, b.y)).forEach((k) => {
      const run = this.loose.length > 0;
      drawShadow(ctx, SX(k.x, k.y), SY(k.x, k.y));
      drawPuppet(ctx, SX(k.x, k.y), SY(k.x, k.y), k.f, k.look, run ? pose({ step: k.step, stride: 1, armF: 2.6, armB: 2.4 }) : pose());
    });
    this.people(ctx);

    const flying = this.phase !== 'over', mineUp = flying && this.phase !== 'lost', hisUp = flying && this.phase !== 'cut';
    const mk = this.myKite(), hk = this.hisKite(), ten = this.phase === 'fight' ? this.tension() : 0, taut = this.phase === 'fight' && this.line === 'taut';
    if (hisUp) {
      const sag = (1 - ten) * 26;
      if (taut) { this.string(ctx, this.hisHand(), hk, 0, '#5a2a10', 4, 1); this.string(ctx, this.hisHand(), hk, 0, '#ffe23a', 2, 1); }
      else this.string(ctx, this.hisHand(), hk, sag, '#b3392c');
      drawKite(ctx, hk[0], hk[1], 10, this.col, Math.sin(this.now * 1.7) * 0.18);
    }
    if (mineUp) {
      this.string(ctx, this.myHand(), mk, 3, '#1f4f9c');
      drawKite(ctx, mk[0], mk[1], 10, MY_COL, Math.sin(this.now * 1.3 + 1) * 0.18 - (this.pull < 0.3 ? 0.2 : 0));
    }
    for (const k of this.loose) {
      ctx.globalAlpha = clamp((3.6 - k.t) * 2, 0, 1);
      this.string(ctx, [k.x, k.y], [k.x - k.dir * 16, k.y + 30], 8, 'rgba(70,60,60,0.7)');
      drawKite(ctx, k.x, k.y, 10, k.col, Math.sin(k.t * 6) * 0.6);
      ctx.globalAlpha = 1;
    }
    if (this.phase === 'fight') {
      const [x, y] = this.cross(), X = Math.round(x), Y = Math.round(y);
      if (this.spark < 0.3) for (let i = 0; i < 12; i++) {
        const a = i * 0.52 + 0.2, d = 3 + this.spark * 50 * (0.6 + hash(i, 1) * 0.6);
        ctx.fillStyle = this.sparkMine ? '#d9463a' : i % 2 ? '#ffffff' : '#ffe23a'; ctx.fillRect(Math.round(X + Math.cos(a) * d), Math.round(Y + Math.sin(a) * d), 2, 2);
      }
      if (taut) drawText(ctx, 'PULL!', 240, 102 - (Math.floor(this.now * 12) % 2), '#ffe23a', { center: true, outline: '#5a2a10', scale: 2 });
    }

    const hx = HX();
    drawText(ctx, `${this.cuts}`, hx, 26, '#3b3b3b', { scale: 2, center: true });
    const secs = Math.ceil(this.left);
    drawText(ctx, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, hx, 40, secs <= 10 && flying ? '#c4372b' : '#4a4a4a', { center: true });
    this.strands(ctx, hx - 58, 'YOU', this.mine, STRANDS, '#1f4f9c');
    this.strands(ctx, hx + 58, 'RIVAL', Math.max(0, this.his), this.hisMax, '#a32c20');
    for (let i = 0; i < KITES; i++) if (i < this.kites) drawKite(ctx, hx - 68 + i * 11, 41, 4, MY_COL, 0);
    drawMsg(ctx, this.msg, '#4a2a1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, hx, 8, '#4a4a4a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', hx, 17, '#4a4a4a', { center: true });
    }
  }

  status(): string {
    if (this.phase === 'over') return `cut ${this.cuts}  ·  best ${this.best}  ·  click to play again`;
    return `cut ${this.cuts}  ·  kites ${this.kites}  ·  ${Math.ceil(this.left)}s of light  ·  click to pull while his string is tight and yellow`;
  }
}

export const patangGame: GameEntry = {
  id: 'patang', label: 'Patang',
  modes: [{ id: 'play', label: 'Play', create: () => (setView(CAM), new Patang()), focus: [130, 350] }],
};
