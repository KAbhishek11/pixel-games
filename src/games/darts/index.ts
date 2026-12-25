import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { drawText, textWidth } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { R, T_IN, T_OUT, D_IN, BULL, OUTER, CX, CY, clear, dart3, arm, flush, REST, type V3 } from './scene';

/**
 * Darts in a pub, seen through the thrower's own eyes: the board is at eye
 * height on the wall in front, your arm comes up from the bottom corner. The crosshair drifts over the
 * board; click to throw where it is. Five rounds of three darts. Treble 20 is
 * the big score, the bull is 50.
 * The room and board face you square on; the arm and darts are small 3D models (scene.ts).
 */
type Ctx = CanvasRenderingContext2D;
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const ROUNDS = 5, DARTS = 3;
// one throw, in seconds from the click: draw back, snap forward and let go, dart lands, arm drops and comes back with the next
const DRAW = 0.13, RELEASE = 0.21, LAND = 0.47, DROP = 0.5, READY = 0.95;

const segAt = (dx: number, dy: number) => Math.floor(((((Math.atan2(dx, -dy) * 180) / Math.PI + 9) % 360) + 360) % 360 / 18);
/** Which ring a point is in: bull, outer bull, inner single, treble, outer single, double, off the board. */
const ringAt = (r: number) => (r < BULL ? 0 : r < OUTER ? 1 : r < T_IN ? 2 : r < T_OUT ? 3 : r < D_IN ? 4 : r < R ? 5 : 6);

/** What a dart at (dx, dy) from the centre scores, and how to call it. */
function scoreAt(dx: number, dy: number): { pts: number; call: string; mult: number } {
  const n = ORDER[segAt(dx, dy)];
  switch (ringAt(Math.hypot(dx, dy))) {
    case 0: return { pts: 50, call: 'BULLSEYE!', mult: 3 };
    case 1: return { pts: 25, call: '25', mult: 1 };
    case 3: return { pts: n * 3, call: `TREBLE ${n}`, mult: 3 };
    case 5: return { pts: n * 2, call: `DOUBLE ${n}`, mult: 2 };
    case 6: return { pts: 0, call: 'MISS', mult: 0 };
    default: return { pts: n, call: `${n}`, mult: 1 };
  }
}

const RIM = R + 14;                                       // the black number ring ends here
let boardCache: HTMLCanvasElement | null = null;
/** The board, pixel by pixel: alternating segments, red and green rings, wire, numbers. */
function board(): HTMLCanvasElement {
  if (boardCache) return boardCache;
  const o = RIM + 2, S = 2 * o + 1, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const dx = px - o, dy = py - o, r = Math.hypot(dx, dy);
    if (r > RIM + 1.5) continue;
    const ring = ringAt(r), dark = segAt(dx, dy) % 2 === 0, h = hash(px, py, 4);
    let col: string;
    if (r > RIM) col = '#0c0c0d';
    else if (r > RIM - 1.2) col = dy < 0 ? '#56524c' : '#2a2826';   // light catching the steel band
    else if (ring === 6) col = h < 0.12 ? '#232224' : '#1b1a1c';
    else if (ring === 0) col = '#d43a2f';
    else if (ring === 1) col = '#2f8a46';
    else if (ring === 3 || ring === 5) col = dark ? (h < 0.2 ? '#c03028' : '#d43a2f') : (h < 0.2 ? '#277a3c' : '#2f8a46');
    else col = dark ? (h < 0.16 ? '#322e2a' : '#262320') : (h < 0.16 ? '#e0d0a6' : '#efe3c2');   // sisal
    // the wire: rings, and the spokes between segments
    const a = (((Math.atan2(dx, -dy) * 180) / Math.PI + 9) % 18 + 18) % 18, off = Math.min(a, 18 - a) * Math.PI / 180 * r;
    if (r < R + 0.5 && r > OUTER && off < 0.5) col = '#a9a69c';
    for (const w of [OUTER, T_IN, T_OUT, D_IN, R]) if (Math.abs(r - w) < 0.5) col = dy < 0 ? '#c9c6ba' : '#8d8a80';
    g.fillStyle = col; g.fillRect(px, py, 1, 1);
  }
  ORDER.forEach((n, i) => {
    const a = (i * 18 * Math.PI) / 180, s = String(n), r = R + 7;
    drawText(g, s, Math.round(o + Math.sin(a) * r - textWidth(s) / 2), Math.round(o - Math.cos(a) * r - 2), '#f4f1e8');
  });
  return (boardCache = c);
}

const CAB = 80, DOOR = 32;                                // half the cabinet's width, and how wide a door is
let roomCache: HTMLCanvasElement | null = null;
/** The wall of the pub. At this distance the floor is well below the view: wallpaper, dado rail, panelling. */
function room(): HTMLCanvasElement {
  if (roomCache) return roomCache;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const box = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  /** A raised wooden slab: lit along the top and left, dark along the bottom and right. */
  const wood = (x: number, y: number, w: number, h: number, mid = '#7a4a2a', hi = '#a06a3c', lo = '#4a2b18') => {
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const n = vnoise((x + px) * (w > h ? 0.06 : 0.5), (y + py) * (w > h ? 0.5 : 0.06), 3);
      box(x + px, y + py, 1, 1, py === 0 || px === 0 ? hi : py === h - 1 || px === w - 1 ? lo : n > 0.62 ? '#6c4024' : mid);
    }
  };
  const RAIL = 296;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const u = px % 20, v = (py + (Math.floor(px / 20) & 1) * 10) % 20;
    let col = '#2f5a4a';                                    // green wallpaper: a small repeating leaf
    const lx = Math.abs(u - 10), ly = Math.abs(v - 10);
    if (lx + ly < 5) col = lx === 0 ? '#2a5142' : '#386655';
    if (u === 0) col = '#2a5142';
    if (py >= RAIL + 8) { const p = px % 48; col = p === 0 ? '#3a2214' : p === 1 ? '#8a5834' : p > 6 && p < 43 && py > RAIL + 16 ? (p === 7 || py === RAIL + 17 ? '#3a2214' : '#5e381f') : '#6e4326'; }
    box(px, py, 1, 1, col);
  }
  wood(-1, RAIL, W + 2, 8, '#8a5834', '#c08a54', '#3a2214');
  box(0, RAIL + 8, W, 2, '#2c190e');

  const shadow = (x: number, y: number, w: number, h: number) => box(x + 3, y + 4, w, h, 'rgba(8,16,14,0.38)');
  // the cabinet behind the board, doors open, a slate on each
  for (const x of [CX - CAB - DOOR, CX + CAB + 1]) {
    shadow(x, CY - CAB, DOOR, 2 * CAB); wood(x, CY - CAB, DOOR, 2 * CAB + 1);
    box(x + 4, CY - CAB + 4, DOOR - 8, 2 * CAB - 7, '#3a2214'); box(x + 5, CY - CAB + 5, DOOR - 10, 2 * CAB - 9, '#232b29');
    for (let i = 0; i < 90; i++) box(x + 6 + Math.floor(hash(i, x, 1) * (DOOR - 12)), CY - CAB + 6 + Math.floor(hash(i, x, 2) * (2 * CAB - 12)), 2, 1, '#2b3432');
  }
  shadow(CX - CAB, CY - CAB, 2 * CAB + 1, 2 * CAB + 1);
  wood(CX - CAB, CY - CAB, 2 * CAB + 1, 2 * CAB + 1);
  box(CX - CAB + 4, CY - CAB + 4, 2 * CAB - 7, 2 * CAB - 7, '#3a2214');
  for (let py = -CAB + 5; py < CAB - 4; py++) for (let px = -CAB + 5; px < CAB - 4; px++) {      // cork lining, shaded round the board
    const r = Math.hypot(px, py - 2);
    box(CX + px, CY + py, 1, 1, r < RIM + 5 ? '#3f2a18' : hash(px, py, 9) < 0.18 ? '#8f6a42' : '#a27a4c');
  }

  // left: two framed pictures
  const frame = (x: number, y: number, w: number, h: number) => { shadow(x, y, w, h); wood(x, y, w, h, '#b08a4a', '#dcb870', '#6e5024'); box(x + 3, y + 3, w - 6, h - 6, '#e8dfc8'); };
  frame(20, 40, 72, 52);
  box(26, 46, 60, 40, '#a9cbd6'); box(26, 66, 60, 20, '#7a9a5a'); box(26, 74, 60, 12, '#5f8246');
  for (let i = 0; i < 26; i++) box(34 + i, 66 - Math.round(Math.sin(i / 26 * Math.PI) * 9), 1, Math.round(Math.sin(i / 26 * Math.PI) * 9), '#6f8f86');
  box(66, 58, 8, 11, '#efe6d0'); box(65, 56, 10, 3, '#b4523c'); box(69, 64, 2, 5, '#5a3a22');
  frame(34, 108, 40, 48);
  box(40, 114, 28, 36, '#31466a'); box(48, 121, 12, 3, '#e8c65a'); box(47, 124, 14, 8, '#e8c65a'); box(50, 132, 8, 3, '#e8c65a'); box(53, 135, 2, 5, '#c9a242'); box(49, 140, 10, 3, '#c9a242'); box(49, 122, 2, 7, '#fbe9a4');
  // right: a shelf of bottles and glasses, and one of trophies under it
  const shelf = (y: number) => { box(372, y + 5, 92, 4, 'rgba(8,16,14,0.38)'); wood(368, y, 94, 5, '#8a5834', '#c08a54', '#3a2214'); box(376, y + 5, 3, 6, '#4a2b18'); box(450, y + 5, 3, 6, '#4a2b18'); };
  shelf(92); shelf(164);
  const bottle = (x: number, y: number, h: number, col: string, hi: string, label: string) => {
    box(x, y - h + 10, 9, h - 10, col); box(x + 1, y - h + 8, 7, 2, col); box(x + 3, y - h, 3, 9, col); box(x + 3, y - h, 3, 2, '#d8b45a');
    box(x + 1, y - h + 11, 1, h - 13, hi); box(x, y - h + 17, 9, 8, label); box(x + 2, y - h + 20, 5, 1, '#6e5024');
  };
  bottle(374, 92, 36, '#2f6b3f', '#6fb27c', '#efe3c2'); bottle(387, 92, 32, '#8a4a1e', '#d08a44', '#efe3c2'); bottle(400, 92, 38, '#234a6a', '#6a9cc4', '#e8dfc8');
  bottle(413, 92, 33, '#7a2a24', '#c46a5a', '#efe3c2');
  for (const x of [428, 440, 452]) { box(x, 78, 8, 14, '#7fa39a'); box(x, 78, 1, 14, '#d8efe8'); box(x + 1, 90, 6, 2, '#a9c9c0'); box(x + 5, 79, 1, 9, '#97b8b0'); }
  for (const [x, s] of [[380, 1], [408, 1.5], [440, 1]] as [number, number][]) {
    const w = Math.round(12 * s), h = Math.round(10 * s), y = 164;
    box(x, y - 4, w, 4, '#3a2214'); box(x + w / 2 - 1, y - 9, 2, 5, '#c9a242'); box(x + 1, y - 9 - h, w - 2, h, '#e0b84e'); box(x - 1, y - 7 - h, w + 2, 1, '#c9a242'); box(x - 1, y - 7 - h, 1, 5, '#c9a242'); box(x + w, y - 7 - h, 1, 5, '#c9a242');
    box(x + 2, y - 8 - h, 2, h - 2, '#fbe9a4'); box(x + w - 3, y - 8 - h, 1, h - 1, '#b08a34');
  }

  // the lamp: everything is painted flat above, then lit by a pool of light round the board, in a few dithered steps
  const im = g.getImageData(0, 0, W, H), d = im.data, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const r = Math.hypot((px - CX) / 1.25, py - CY - 6), l = clamp(1.16 - r / 330, 0.42, 1.12) * 12;
    const q = Math.floor(l + (BAYER[(py & 3) * 4 + (px & 3)] + 0.5) / 16) / 12, i = (py * W + px) * 4;
    d[i] = Math.min(255, d[i] * q * 1.03); d[i + 1] = Math.min(255, d[i + 1] * q); d[i + 2] = Math.min(255, d[i + 2] * (q * 0.9 + 0.06));
  }
  g.putImageData(im, 0, 0);
  // the lamp itself, a brass picture light over the cabinet
  box(CX - 1, 0, 3, 12, '#8a6a2c'); box(CX - 1, 0, 1, 12, '#dcb870');
  box(CX - 34, 11, 69, 6, '#b08a3c'); box(CX - 34, 11, 69, 1, '#f0d48a'); box(CX - 34, 16, 69, 1, '#6e5024'); box(CX - 32, 17, 65, 2, '#fff3c4');
  return (roomCache = c);
}

interface Dart { x: number; y: number; from: V3; lean: number; at: number }
type Phase = 'aim' | 'throw' | 'collect' | 'over';

class Darts implements Game {
  private bg = room(); private bd = board();
  private phase: Phase = 'aim';
  private t = 0; private now = 0;
  private round = 0; private dart = 0; private score = 0; private roundPts = 0;
  private rounds: number[] = [];
  private stuck: Dart[] = [];
  private fly: Dart | null = null;
  private armT = DROP + 0.1;                                  // the arm's own clock: seconds since the last throw began
  private aimT = rand(0, 10);
  private lock: [number, number] = [0, 0];                    // where the crosshair was when you clicked
  private lit: { seg: number; ring: number; t: number } | null = null;
  private best = Number(localStorage.getItem('pg.darts.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoGoal: [number, number] = [0, -(T_IN + T_OUT) / 2];

  /** The crosshair: a slow figure-of-eight that grows quicker every round. */
  private cross(): [number, number] {
    const t = this.aimT, k = 1 + this.round * 0.12, s = R / 34;
    return [(Math.sin(t * 1.15 * k) * 30 + Math.sin(t * 2.9 * k) * 6) * s, (Math.sin(t * 1.7 * k + 1) * 26 + Math.cos(t * 3.4 * k) * 5) * s];
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.round = 0; this.dart = 0; this.score = 0; this.roundPts = 0; this.rounds = []; this.stuck = []; this.newBest = false; this.phase = 'aim'; this.t = 0; this.armT = DROP + 0.1; }
      return;
    }
    if (this.phase !== 'aim' || this.armT < READY) return;
    this.lock = this.cross();
    this.phase = 'throw'; this.t = 0; this.armT = 0;
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    if (this.phase === 'aim') this.aimT += dt;
    // between rounds and at the end the arm stays down
    this.armT = this.phase === 'collect' || this.phase === 'over' ? Math.min(this.armT + dt, 0.72) : this.armT + dt;
    this.msg = tickMsg(this.msg, dt, 1.1);
    if (this.lit && (this.lit.t += dt) > 0.6) this.lit = null;
    switch (this.phase) {
      case 'aim': {
        if (this.auto && this.armT > READY + 0.2) {
          const [ax, ay] = this.cross();
          if (Math.hypot(ax - this.autoGoal[0], ay - this.autoGoal[1]) < 5 || this.armT > 5) this.onClick();
        }
        break;
      }
      case 'throw': {
        if (!this.fly && this.t >= RELEASE) {                      // fingers open: the dart leaves from where the hand is
          // a hand is never perfectly still
          this.fly = { x: this.lock[0] + rand(-1.4, 1.4), y: this.lock[1] + rand(-1.4, 1.4), from: this.grip(RELEASE), lean: rand(-1, 1), at: 0 };
          sfx.dartThrow();
        }
        if (this.fly && this.t >= LAND) this.land(this.fly);
        break;
      }
      case 'collect':                                              // pull the darts out, next round
        if (this.t > 1.6) {
          this.stuck = []; this.dart = 0; this.roundPts = 0; this.round++;
          if (this.round >= ROUNDS) this.finish(); else { this.phase = 'aim'; this.t = 0; }
        }
        break;
      case 'over':
        if (this.auto && this.t > 3) this.onClick();
        break;
    }
  }

  private land(d: Dart) {
    d.at = this.now; this.stuck.push(d); this.fly = null;
    const s = scoreAt(d.x, d.y);
    this.score += s.pts; this.roundPts += s.pts; this.dart++;
    if (Math.hypot(d.x, d.y) < RIM) sfx.dart(); else sfx.dartWall();
    if (s.pts) this.lit = { seg: segAt(d.x, d.y), ring: ringAt(Math.hypot(d.x, d.y)), t: 0 };
    const col = s.mult >= 3 ? '#ffe66b' : s.pts ? '#ffffff' : '#b0b0b0';
    this.msg = say(s.call, col, CX + d.x, Math.max(20, CY + d.y - 30), s.mult >= 3 ? 2 : 1);
    if (s.mult >= 3) { if (s.pts >= 50) sfx.cheer(true); else sfx.clap(); }
    this.t = 0; this.phase = 'aim';
    if (this.dart >= DARTS) {
      this.phase = 'collect'; this.rounds.push(this.roundPts);
      if (this.roundPts >= 100) { this.msg = say(this.roundPts === 180 ? 'ONE HUNDRED AND EIGHTY!' : `TON ${this.roundPts}!`, '#ffe66b', CX, CY - 46, 2); sfx.cheer(true); }
    }
    this.autoGoal = Math.random() < 0.3 ? [0, 0] : [rand(-1, 1), -(T_IN + T_OUT) / 2];
  }

  private finish() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.score > this.best;
    if (this.newBest) { this.best = this.score; localStorage.setItem('pg.darts.best', String(this.best)); }
    sfx.jingle(this.newBest || this.score >= 180);
  }

  // ---- drawing ---------------------------------------------------------------
  /** Where the pinched fingers are, t seconds into a throw. */
  private grip(t: number): V3 {
    const [ax, ay] = this.phase === 'aim' ? this.cross() : this.lock;
    // the hand follows the aim a little, and is never quite still
    const at: V3 = [REST[0] + ax * 0.07 + Math.sin(this.now * 1.7) * 0.4, REST[1] + ay * 0.07 + Math.sin(this.now * 1.3) * 0.5, REST[2]];
    const KEYS: [number, V3][] = [
      [0, [0, 0, 0]], [DRAW, [3, -4, -22]], [RELEASE, [-5, -7, 34]], [RELEASE + 0.09, [-9, 6, 56]],
      [0.38, [-8, 12, 54]], [0.62, [16, 78, 8]], [0.72, [16, 78, 0]], [READY - 0.06, [0, -2, 0]], [READY, [0, 0, 0]],
    ];
    const i = KEYS.findIndex(([k]) => t < k);
    if (i <= 0) return at;
    const [t0, a] = KEYS[i - 1], [t1, b] = KEYS[i], u = (t - t0) / (t1 - t0), e = i === 2 ? u * u : u * u * (3 - 2 * u);   // the snap forward only speeds up
    return at.map((v, n) => v + lerp(a[n], b[n], e)) as V3;
  }

  private models(ctx: Ctx) {
    clear();
    for (const d of this.stuck) {
      const age = this.now - d.at, q = age < 0.35 ? Math.sin(age * 75) * (0.35 - age) * 12 : 0;      // it quivers as it sticks
      dart3([d.x, d.y, 330], [-d.lean * 0.12, 0.24 + q * 0.06, 1]);
    }
    if (this.fly) {
      const d = this.fly, k = clamp((this.t - RELEASE) / (LAND - RELEASE), 0, 1), a = d.from;
      const p = (u: number): V3 => [lerp(a[0], d.x, u), lerp(a[1], d.y, u) - Math.sin(u * Math.PI) * 9, lerp(a[2] + 24, 330, u)];
      const p0 = p(k), p1 = p(k + 0.02);
      dart3(p0, [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    }
    const g = this.grip(this.armT), [ax, ay] = this.phase === 'aim' ? this.cross() : this.lock;
    const holding = this.armT < RELEASE || (this.armT > 0.68 && this.dart < DARTS && this.phase === 'aim');
    const open = holding ? 0 : clamp((this.armT - RELEASE + 0.02) / 0.07, 0, 1);
    if (g[1] < REST[1] + 74) {
      if (holding) { const dir: V3 = [ax - g[0], ay - g[1] - 8, 330 - g[2]], l = Math.hypot(...dir); dart3([g[0] + dir[0] / l * 24, g[1] + dir[1] / l * 24, g[2] + dir[2] / l * 24], dir); }
      arm(g, open);
    }
    flush(ctx);
  }

  /** The bed the dart landed in flashes. */
  private flash(ctx: Ctx) {
    if (!this.lit || Math.floor(this.lit.t / 0.1) % 2) return;
    const { seg, ring } = this.lit;
    ctx.fillStyle = 'rgba(255,226,90,0.8)';
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (ringAt(Math.hypot(x, y)) === ring && (ring < 2 || segAt(x, y) === seg)) ctx.fillRect(CX + x, CY + y, 1, 1);
  }

  /** The two slates: each round's points on the left, the total and the darts still to throw on the right. */
  private chalk(ctx: Ctx) {
    const L = CX - CAB - DOOR / 2, Q = CX + CAB + 1 + DOOR / 2, Y = CY - CAB + 12, mid = (s: string, x: number, y: number, col: string) => drawText(ctx, s, Math.round(x - textWidth(s) / 2), y, col);
    for (let i = 0; i < ROUNDS; i++) {
      const live = i === this.rounds.length && this.phase !== 'over', done = i < this.rounds.length;
      mid(done ? String(this.rounds[i]) : live ? String(this.roundPts) : '-', L, Y + i * 14, live ? '#ffe66b' : done ? '#e9e6de' : '#5c6663');
    }
    ctx.fillStyle = '#8b948f'; ctx.fillRect(L - 8, Y + 71, 16, 1);
    mid(String(this.score), L, Y + 78, '#e9e6de');
    mid('RND', Q, Y, '#8b948f'); mid(`${Math.min(this.round + 1, ROUNDS)}/${ROUNDS}`, Q, Y + 8, '#e9e6de');
    for (let i = 0; i < DARTS; i++) {                             // a chalk dart for each one left
      const y = Y + 30 + i * 18, used = i < this.dart, a = used ? '#46504d' : '#e9e6de';
      ctx.fillStyle = a; ctx.fillRect(Q, y, 1, 12);
      ctx.fillStyle = used ? '#46504d' : '#ff8a7a'; ctx.fillRect(Q - 2, y + 8, 1, 4); ctx.fillRect(Q + 2, y + 8, 1, 4); ctx.fillRect(Q - 1, y + 7, 3, 4);
    }
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.bg, 0, 0);
    ctx.drawImage(this.bd, CX - RIM - 2, CY - RIM - 2);
    this.flash(ctx);
    this.chalk(ctx);
    drawText(ctx, `${this.score}`, HX(), CY + 92, '#f4f1e8', { scale: 2, center: true, outline: '#14201c' });
    this.models(ctx);

    if (this.phase === 'aim' && this.armT >= READY - 0.15) {
      const [ax, ay] = this.cross(), X = Math.round(CX + ax), Y = Math.round(CY + ay), hot = scoreAt(ax, ay).mult >= 3;
      const arms = (col: string, a: number, b: number, w: number) => {
        ctx.fillStyle = col;
        ctx.fillRect(X - b, Y - w, b - a + 1, 2 * w + 1); ctx.fillRect(X + a, Y - w, b - a + 1, 2 * w + 1);
        ctx.fillRect(X - w, Y - b, 2 * w + 1, b - a + 1); ctx.fillRect(X - w, Y + a, 2 * w + 1, b - a + 1);
      };
      arms('#141414', 3, 10, 1); arms(hot ? '#ffe66b' : '#ffffff', 4, 9, 0);
      ctx.fillStyle = '#141414'; ctx.fillRect(X - 1, Y - 1, 3, 3);
      ctx.fillStyle = hot ? '#ffe66b' : '#ffffff'; ctx.fillRect(X, Y, 1, 1);
    }

    drawMsg(ctx, this.msg, '#1c1c1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), CY + 110, '#ffe66b', { center: true, outline: '#1c1c1c' });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), CY + 122, '#f4f1e8', { center: true, outline: '#1c1c1c' });
    }
  }

  status(): string {
    const sc = `${this.score} pts  ·  round ${Math.min(this.round + 1, ROUNDS)}/${ROUNDS}  ·  dart ${Math.min(this.dart + 1, DARTS)}/${DARTS}`;
    if (this.phase === 'over') return `${this.score} pts  ·  best ${this.best}  ·  click to play again`;
    if (this.phase === 'aim') return `${sc}  ·  click to throw`;
    return `${sc}  ·  best ${this.best}`;
  }
}

export const dartsGame: GameEntry = {
  id: 'darts', label: 'Darts',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('behind'), new Darts()), focus: [122, 358] }],
};
