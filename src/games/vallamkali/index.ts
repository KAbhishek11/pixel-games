import type { Game, GameEntry } from '../../engine/types';
import { HX, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box, sprite, stamp, wline, type Sprite } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { SKIN, person, sareeWoman, lungiMan } from '../cricket/venue';

/**
 * Vallam kali, the snake boat race of Kerala. Forty paddles have to go in
 * together: two marks run in to the drum at the top, and when they meet it
 * turns yellow; click on that beat. In time, the boat picks up speed; off the
 * beat, or missing one, the paddles tangle and it slows. Four heats against
 * two other boats, each quicker than the last. Come in last and you are out.
 * World x runs down the course, y across the lanes toward the viewer, z up.
 * Your boat stays put and the banks go by.
 */
type Ctx = CanvasRenderingContext2D;
const CAM = { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 240, oy: 216 };
const LANES = [-34, -4, 26], MINE = 2;             // you have the near lane
const HALF = 62, PAIRS = 20, SEAT = 4.6, BOW = 42; // half a boat's length; pairs of rowers, how far apart, and where the front pair sits
const BANK = -56, SHOW = 120;
const COURSE = 1050, PACE = 44;                    // length of a heat, and a good crew's speed
const HEATS = ['HEAT 1', 'HEAT 2', 'SEMI FINAL', 'FINAL'];
const TEMPO: [number, number][] = [[1, 0.88], [0.88, 0.76], [0.78, 0.66], [0.7, 0.58]];   // seconds a stroke, first and last
const RIVAL = [0.86, 0.94, 1, 1.05];             // the better rival's speed in each heat; a crew in perfect time makes 1.1
const SPOT_ON = 0.075;

const WATER = ['#4aa3ad', '#43979f', '#3b8a93', '#58b3bb'];
interface Scene { bg: HTMLCanvasElement; hull: [Sprite, Sprite][]; palms: HTMLCanvasElement[] }
let cached: Scene | null = null;

// ---- the boat: low and narrow, its stern reared up like a cobra's hood ----
const lift = (u: number) => (u < -44 ? ((-44 - u) / 18) ** 1.9 * 32 : u > 50 ? ((u - 50) / 12) ** 2 * 5 : 0);
const beam = (u: number) => (u < -44 ? lerp(4.2, 1.4, (-44 - u) / 18) : u > 38 ? lerp(4.2, 0.6, (u - 38) / 24) : 4.2);
function hullSprites(trim: string): [Sprite, Sprite] {
  const size: [number, number, number, number] = [160, 130, 80, 70];
  const back = sprite(...size, (c) => {
    for (let u = -HALF; u <= HALF; u++) {
      const w = beam(u), z = lift(u);
      for (let y = -w; y <= w; y += 0.5) { c.fillStyle = y < -w + 0.8 ? '#8a5a34' : '#4a2f20'; c.fillRect(SX(u, y), SY(u, y, z + 2), 1, 2); }
      c.fillStyle = trim; c.fillRect(SX(u, -w), SY(u, -w, z + 5), 1, 1);
      c.fillStyle = '#6b4329'; c.fillRect(SX(u, -w), SY(u, -w, z + 4), 1, 2);
    }
  });
  const front = sprite(...size, (c) => {
    for (let u = -HALF; u <= HALF; u++) {
      const w = beam(u), z = lift(u), zn = lift(u - 1), X = SX(u, w), low = Math.max(0, z - (u < -44 ? 7 : 2));
      const y1 = SY(u, w, Math.max(z, zn) + 5), y0 = SY(u, w, low);
      c.fillStyle = '#2e1d15'; c.fillRect(X, y1, 1, Math.max(1, y0 - y1 + 1));
      c.fillStyle = '#4a2f20'; c.fillRect(X, y1 + 1, 1, 1);
      c.fillStyle = trim; c.fillRect(X, y1, 1, Math.max(1, SY(u, w, z + 5) - y1 + 1));
      if (u < -46 && u % 4 === 0) { c.fillStyle = '#f2c94c'; c.fillRect(X, SY(u, w, z + 2), 1, 2); }     // brass studs up the stern
    }
    // the finial, and a string of tassels
    const X = SX(-HALF, 0), Y = SY(-HALF, 0, lift(-HALF) + 5);
    c.fillStyle = '#f2c94c'; c.fillRect(X - 2, Y - 4, 4, 5); c.fillRect(X - 1, Y - 6, 2, 2);
    c.fillStyle = trim; c.fillRect(X - 3, Y + 1, 2, 6); c.fillRect(X - 3, Y + 8, 2, 2);
  });
  return [back, front];
}

function makePalm(seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 46; c.height = 58;
  const g = c.getContext('2d')!, lean = (hash(seed, 1) - 0.5) * 14, h = 34 + Math.round(hash(seed, 2) * 10);
  const at = (i: number) => 23 + lean * (i / h) ** 1.7;
  for (let i = 0; i < h; i++) { g.fillStyle = i % 4 === 0 ? '#6f5a44' : '#94795a'; g.fillRect(Math.round(at(i)) - 1, 57 - i, i < 5 ? 3 : 2, 1); }
  const tx = at(h), ty = 57 - h;
  for (let k = 0; k < 9; k++) {
    const a = -Math.PI / 2 + (k - 4) * 0.62, L = 13 + hash(seed, k + 5) * 4;
    for (let i = 0; i < L; i++) {
      const u = i / L, x = tx + Math.cos(a) * i, y = ty + Math.sin(a) * i * 0.6 + u * u * 11, n = Math.round((1 - u) * 3 + 1);
      g.fillStyle = k % 2 ? '#4f8a3a' : '#3d7431'; g.fillRect(Math.round(x), Math.round(y), 1, n);
      g.fillStyle = '#7fb552'; g.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }
  g.fillStyle = '#b5762c'; g.fillRect(Math.round(tx) - 2, ty + 1, 2, 2); g.fillRect(Math.round(tx) + 1, ty + 2, 2, 2);
  return c;
}

const CREWS = [{ name: 'GOLD', shirt: '#eeb33a', shade: '#c98f22', band: '#7a2f1c' }, { name: 'GREEN', shirt: '#4fa860', shade: '#3a8248', band: '#f4f1e8' }, { name: 'YOU', shirt: '#f4f1e8', shade: '#cfcabb', band: '#d9463a' }];
function buildScene(): Scene {
  if (cached) return cached;
  const edge = slab(130, 70, 0.4, 9);
  const bg = paintIsland((x, y, px, py) => edge(x, y + 18, px, py), (x, y, px, py) => {
    if (y < BANK) return y > BANK - 3 ? (hash(px, py, 3) < 0.5 ? '#a5865a' : '#8f7049') : grass(px, py);
    const n = vnoise((x - y) * 0.05, (x + y) * 0.12, 4);
    return WATER[n > 0.72 ? 3 : n > 0.5 ? 0 : n > 0.3 ? 1 : 2];
  }, (d, h) => (d <= 1 ? '#5fb6be' : h < 0.5 ? '#2f7880' : '#286b73'), false);
  return (cached = { bg, hull: CREWS.map((c) => hullSprites(c.band === '#f4f1e8' ? '#f2c94c' : c.band)), palms: [1, 2, 3, 4].map(makePalm) });
}

interface Boat { d: number; v: number; sync: number; wob: number; done: number }
type Phase = 'ready' | 'race' | 'done' | 'over';
const helm = (i: number, k: number): Look => ({ shirt: CREWS[k].shirt, shade: CREWS[k].shade, pants: '#f4f1e8', skin: SKIN[(i + 2) % 4], hat: CREWS[k].band, hair: '#1f1a17', skirt: '#f4f1e8', trim: '#e8b93a' });

class VallamKali implements Game {
  private s = buildScene();
  private phase: Phase = 'ready';
  private t = 0; private now = 0;
  private heat = 0; private points = 0; private place = 0;
  private boats: Boat[] = [];
  private beat = -4;                               // beats gone by; whole numbers are strokes, and the race starts on 0
  private used = -99;                              // the last beat already answered, well or badly
  private run = 0;                                 // strokes in time, one after another
  private hit = 9; private miss = 9;
  private msg: Msg | null = null;
  private best = Number(localStorage.getItem('pg.vallamkali.best') ?? 0);
  private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoErr = 0;
  private crowd = Array.from({ length: 24 }, (_, i) => (i % 3 === 0 ? sareeWoman(i) : i % 3 === 1 ? lungiMan(i) : person(i)));

  constructor() { this.newHeat(); }
  private get me() { return this.boats[MINE]; }
  private get T() { const [a, b] = TEMPO[this.heat]; return lerp(a, b, clamp(this.me.d / COURSE, 0, 1)); }
  /** How far off the beat a stroke may be and still count, in seconds. */
  private get slack() { return Math.min(0.17, this.T * 0.23); }

  private newHeat() {
    this.phase = 'ready'; this.t = 0; this.beat = -4.4; this.used = -99; this.run = 0; this.place = 0; this.autoErr = 0;
    this.boats = LANES.map(() => ({ d: 0, v: 0, sync: 0.5, wob: rand(0, 6), done: 0 }));
    this.msg = say(HEATS[this.heat], '#ffffff', 240, 150, 2);
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.heat = 0; this.points = 0; this.newBest = false; this.newHeat(); }
      return;
    }
    if (this.phase === 'done') return;
    const near = Math.round(this.beat), err = (this.beat - near) * this.T;
    if (near < 0) return;                          // still counting in
    if (this.phase === 'ready' && Math.abs(err) > this.slack) return;
    if (near === this.used && this.miss < 0.2) return;   // a shade late on a stroke already lost: once is enough
    if (near === this.used || Math.abs(err) > this.slack) { this.used = Math.max(this.used, near); this.tangle(err < 0 ? 'EARLY' : 'LATE'); return; }
    this.used = near; this.run++; this.hit = 0;
    const spot = Math.abs(err) < SPOT_ON;
    this.points += spot ? 2 : 1;
    this.me.sync = Math.min(1, this.me.sync + (spot ? 0.14 : 0.07));
    this.call(spot ? 'IN TIME!' : 'GOOD', spot ? '#ffe66b' : '#ffffff');
    sfx.oar();
  }
  private tangle(why: string) {
    this.me.sync = Math.max(0, this.me.sync - 0.17); this.run = 0; this.miss = 0;
    this.call(why, '#ffb09a'); sfx.tock(0.2);
  }
  private call(text: string, color: string) { this.msg = say(text, color, HX(), 88, 1); this.msg.t = 0.3; }

  update(dt: number) {
    this.now += dt; this.t += dt; this.hit += dt; this.miss += dt;
    this.msg = tickMsg(this.msg, dt, this.phase === 'done' ? 2.2 : 1.3);
    if (this.phase === 'over') { if (this.auto && this.t > 3) this.onClick(); return; }

    const was = Math.floor(this.beat);
    this.beat += dt / this.T;
    const n = Math.floor(this.beat);
    if (n > was && this.phase !== 'done') {
      sfx.drum(n < 0 ? 0.6 : 1);
      if (n === 0) { this.phase = 'race'; this.t = 0; sfx.whistle(); }
    }
    if (this.phase === 'race') {
      // a beat let go by
      const last = Math.floor(this.beat - this.slack / this.T);
      if (last >= 0 && last > this.used) { this.used = last; this.tangle('MISSED'); this.autoErr = rand(-0.09, 0.11); }
      if (this.auto) {
        const next = Math.max(this.used + 1, 0);
        if (this.beat >= next + this.autoErr / this.T) { this.onClick(); this.autoErr = Math.random() < 0.08 ? 0.3 : rand(-0.09, 0.11); }
      }
    }
    if (this.phase !== 'ready') this.row(dt);
    if (this.phase === 'done' && this.t > 2.8) {
      if (this.place === 3 || this.heat === HEATS.length - 1) this.finish();
      else { this.heat++; this.newHeat(); }
    }
  }
  private row(dt: number) {
    this.boats.forEach((b, i) => {
      let want: number;
      if (i === MINE) want = this.phase === 'done' ? 0.5 : 0.55 + this.me.sync * 0.55;
      else {
        b.sync = 0.9; b.wob += dt;
        want = RIVAL[this.heat] - (i === this.heat % 2 ? 0 : 0.06) + Math.sin(b.wob * 0.7) * 0.05;
      }
      if (b.done) want = 0.45;
      b.v += (want * PACE - b.v) * Math.min(1, dt * 1.6);
      b.d += b.v * dt;
      if (!b.done && b.d >= COURSE) { b.done = this.t; if (i !== MINE) sfx.cheer(); }
    });
    if (this.phase !== 'race') return;
    // home, or so far back that the race is over
    const others = this.boats.filter((b, i) => i !== MINE && b.done), slow = others.length === 2 && this.t - Math.max(...others.map((b) => b.done)) > 2.5;
    if (!this.me.done && !slow) return;
    this.place = others.filter((b) => b.d > this.me.d || !this.me.done).length + 1;
    this.phase = 'done'; this.t = 0;
    const prize = [20, 10, 0][this.place - 1];
    this.points += prize;
    const text = this.place === 3 ? 'LAST - YOU ARE OUT' : this.heat === 3 ? (this.place === 1 ? 'CHAMPIONS!' : 'SECOND') : this.place === 1 ? 'FIRST! +20' : 'SECOND +10';
    this.msg = say(text, this.place === 1 ? '#ffe66b' : this.place === 2 ? '#ffffff' : '#ffb09a', 240, 140, this.place === 3 ? 1 : 2);
    if (this.place === 3) sfx.groan(); else { sfx.cheer(true); sfx.dhol(); }
  }
  private finish() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.points > this.best;
    if (this.newBest) { this.best = this.points; localStorage.setItem('pg.vallamkali.best', String(this.best)); }
    if (this.place === 3) sfx.dhol(this.newBest && this.heat >= 2);          // first or second in the final has already had its drum
  }

  // ---- drawing ---------------------------------------------------------------
  /** Where a boat shows along the course: you stay in the middle, and big gaps are squeezed to fit. */
  private at(i: number) { return i === MINE ? 0 : 42 * Math.tanh((this.boats[i].d - this.me.d) / 70); }

  private drawBoat(ctx: Ctx, i: number) {
    const x0 = this.at(i), y0 = LANES[i], crew = CREWS[i], b = this.boats[i], [back, front] = this.s.hull[i];
    const going = this.phase === 'race' || this.phase === 'done' || this.beat > -0.4;
    ctx.fillStyle = 'rgba(16,60,66,0.35)';
    for (let u = -48; u < 58; u++) ctx.fillRect(SX(x0 + u, y0 + 6), SY(x0 + u, y0 + 6), 1, 3);
    stamp(ctx, back, x0, y0);
    const ragged = i === MINE ? clamp(0.75 - b.sync, 0, 0.75) * (this.miss < 1.2 ? 1.3 : 0.8) : 0;
    const paddle = (side: 1 | -1, k: number) => {
      // the stroke: in at the front on the beat, drawn back, then lifted forward again
      const p = going ? this.beat + (i === MINE ? 0 : 0.12 * i) + ragged * (hash(k, side, 7) - 0.5) : 0.75;
      const u = p - Math.floor(p), pullT = 0.5, inn = u < pullT;
      const sw = inn ? lerp(4, -3, u / pullT) : lerp(-3, 4, (u - pullT) / (1 - pullT)), up = inn ? 0 : Math.sin((u - pullT) / (1 - pullT) * Math.PI) * 5;
      return { sw, up, inn, u };
    };
    const rower = (side: 1 | -1, k: number) => {
      const x = x0 + BOW - k * SEAT, y = y0 + side * 2.3, { sw, up, inn, u } = paddle(side, k);
      const X = SX(x, y), Y = SY(x, y, 3), ln = Math.round(sw * 0.4), skin = SKIN[(k * 3 + i + (side > 0 ? 1 : 0)) % 4];
      const blade = () => {
        const ex = SX(x + sw, y0 + side * 8.5), ey = SY(x + sw, y0 + side * 8.5) - Math.round(up);
        const n = Math.max(Math.abs(ex - X - ln), Math.abs(ey - Y + 5));
        for (let q = 0; q <= n; q++) { const v = q / n; ctx.fillStyle = v > 0.65 ? '#f0d79a' : '#b98d4c'; ctx.fillRect(Math.round(lerp(X + ln, ex, v)), Math.round(lerp(Y - 5, ey, v)), v > 0.65 ? 2 : 1, 1); }
        if (inn && u < 0.3 && going) { ctx.fillStyle = '#eefbfb'; ctx.fillRect(ex - 1, ey + 1, 3, 1); ctx.fillRect(ex + 1, ey - 1, 1, 1); }
      };
      if (side < 0) blade();
      ctx.fillStyle = crew.shirt; ctx.fillRect(X - 1 + (ln >> 1), Y - 3, 3, 4); ctx.fillRect(X - 1 + ln, Y - 6, 3, 3);
      ctx.fillStyle = crew.shade; ctx.fillRect(X - 1 + (ln >> 1), Y - 3, 1, 4); ctx.fillRect(X - 1 + ln, Y - 6, 1, 3);
      ctx.fillStyle = skin; ctx.fillRect(X - 1 + ln, Y - 8, 3, 2); ctx.fillRect(X + 1 + ln, Y - 5, 2, 1);
      ctx.fillStyle = '#241a15'; ctx.fillRect(X - 1 + ln, Y - 10, 3, 1);
      ctx.fillStyle = crew.band; ctx.fillRect(X - 1 + ln, Y - 9, 3, 1);
      return blade;
    };
    const stand = (u: number, look: Look, p = pose()) => drawPuppet(ctx, SX(x0 + u, y0), SY(x0 + u, y0, 3), 1, look, p);
    // stern first, so whoever sits nearer the bow is in front
    const beatUp = Math.sin((this.beat - Math.floor(this.beat)) * Math.PI);
    [-53, -49, -45].forEach((u, k) => {
      drawPuppet(ctx, SX(x0 + u, y0), SY(x0 + u, y0, 3 + lift(u)), 1, helm(k, i), pose({ armF: 0.9, armB: 0.6, lean: k % 2 }));
      wline(ctx, [x0 + u + 5, y0, 10 + lift(u)], [x0 + u - 4, y0 + 10, 0], '#c99a58');                     // the long steering oars
    });
    const near: (() => void)[] = [];
    for (let k = PAIRS - 1; k >= 0; k--) {
      if (k === 9 || k === 10) {                   // the singer and the drummer stand amidships
        if (k === 9) {
          const u = BOW - 9.9 * SEAT;
          stand(u, helm(k, i), pose({ armF: 1 + beatUp * 0.9, armB: 0.7 }));
          const X = SX(x0 + u, y0) + 5, Y = SY(x0 + u, y0, 3) - 8;
          ctx.fillStyle = '#7a3a1c'; ctx.fillRect(X - 1, Y - 2, 5, 6); ctx.fillStyle = '#f4ead0'; ctx.fillRect(X - 1, Y - 3, 5, 1); ctx.fillStyle = '#f2c94c'; ctx.fillRect(X - 1, Y, 5, 1);
        }
        continue;
      }
      rower(-1, k);
    }
    for (let k = PAIRS - 1; k >= 0; k--) if (k !== 9 && k !== 10) near.push(rower(1, k));
    stamp(ctx, front, x0, y0);
    near.forEach((f) => f());
    // bow wave and wake
    const v = b.v / PACE;
    ctx.fillStyle = 'rgba(240,252,252,0.85)';
    for (let q = 0; q < 14 * v; q++) { const u = 60 - q * 2.2; ctx.fillRect(SX(x0 + u, y0 + 4 + q * 0.45), SY(x0 + u, y0 + 4 + q * 0.45), 2, 1); }
    for (let q = 0; q < 16 * v; q++) { const u = -50 - hash(q, Math.floor(this.now * 8), 2) * 26, y = (hash(q, Math.floor(this.now * 8), 3) - 0.5) * 9; if (x0 + u > -SHOW) ctx.fillRect(SX(x0 + u, y0 + y), SY(x0 + u, y0 + y), 2, 1); }
  }

  /** Everything on the far bank, which slides by as you go. */
  private bank(ctx: Ctx) {
    const d = this.me.d, joy = this.phase === 'done' ? 1 : 0.35;
    const each = (gap: number, y: (k: number) => number, draw: (k: number, x: number, y: number) => void) => {
      for (let k = Math.ceil((d - SHOW) / gap); k * gap - d < SHOW; k++) {
        const x = k * gap - d;
        ctx.globalAlpha = clamp((SHOW - Math.abs(x)) / 10, 0, 1); draw(k, x, y(k));
      }
      ctx.globalAlpha = 1;
    };
    each(37, (k) => -80 + hash(k, 3) * 4, (k, x, y) => { const im = this.s.palms[((k % 4) + 4) % 4]; ctx.drawImage(im, SX(x, y) - 23, SY(x, y) - 57); });
    each(7.5, (k) => -70 + hash(k, 5) * 9, (k, x, y) => {
      if (hash(k, 9) < 0.14) return;
      const hop = hash(k, 6) < joy ? Math.round(Math.abs(Math.sin(this.now * 7 + k * 1.7)) * 3) : 0, X = SX(x, y), Y = SY(x, y);
      drawShadow(ctx, X, Y);
      drawPuppet(ctx, X, Y - hop, k % 2 ? 1 : -1, this.crowd[((k * 7) % 24 + 24) % 24], hop ? pose({ armF: 2.8, armB: -2.8 }) : pose({ armF: 0.5 }));
      if (hash(k, 11) < 0.13 && !hop) {            // a silk festival umbrella
        const c = ['#d9463a', '#e8a013', '#2a9d8f'][((k % 3) + 3) % 3];
        ctx.fillStyle = '#7a5a3a'; ctx.fillRect(X + 3, Y - 26, 1, 18);
        ctx.fillStyle = c; ctx.fillRect(X - 1, Y - 29, 9, 1); ctx.fillRect(X - 3, Y - 28, 13, 2); ctx.fillStyle = '#f2c94c'; ctx.fillRect(X - 3, Y - 26, 13, 1); ctx.fillRect(X + 3, Y - 31, 1, 2);
      }
    });
  }
  private water(ctx: Ctx) {
    const d = this.me.d;
    for (let i = 0; i < 46; i++) {
      const x = ((hash(i, 1, 5) * 240 - d) % 240 + 240) % 240 - 120, y = BANK + 5 + hash(i, 2, 5) * 98;
      ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.35)' : 'rgba(30,90,98,0.4)';
      const n = 4 + (i % 4) * 2;
      for (let q = 0; q < n; q++) if (Math.abs(x + q) < 122) ctx.fillRect(SX(x + q, y), SY(x + q, y), 1, 1);
    }
  }
  /** Bamboo poles mark the lanes. */
  private poles(ctx: Ctx, y: number) {
    const d = this.me.d;
    for (let k = Math.ceil((d - SHOW) / 60); k * 60 - d < SHOW; k++) {
      const x = k * 60 - d;
      box(ctx, x, x + 1, y, y + 1, 0, 9, '#e8d49a', '#c9b06a', '#c9b06a');
      const c = k % 2 ? '#d9463a' : '#f4f1e8';
      ctx.fillStyle = c; ctx.fillRect(SX(x, y) + 1, SY(x, y, 11), 4, 3);
    }
  }
  private finishLine(ctx: Ctx, near: boolean) {
    const x = COURSE - this.me.d + HALF, a = -52, b = 42;
    if (x > SHOW || x < -SHOW) return;
    if (!near) {
      for (let y = a; y < b; y++) { ctx.fillStyle = Math.floor(y / 4) % 2 ? 'rgba(255,255,255,0.8)' : 'rgba(40,60,66,0.5)'; ctx.fillRect(SX(x, y), SY(x, y), 2, 1); }
      box(ctx, x, x + 2, a, a + 2, 0, 34, '#d9463a', '#d9463a', '#b0342a');
      return;
    }
    box(ctx, x, x + 2, b, b + 2, 0, 34, '#d9463a', '#d9463a', '#b0342a');
    for (let y = a; y <= b; y++) {
      const X = SX(x, y), Y = SY(x, y, 33) + Math.round(Math.sin((y - a) / (b - a) * Math.PI) * 5);
      ctx.fillStyle = '#f4f1e8'; ctx.fillRect(X, Y, 1, 1);
      const q = (y - a) % 6; if (q < 4) { ctx.fillStyle = ['#d9463a', '#f2c94c', '#2a9d8f'][Math.floor((y - a) / 6) % 3]; ctx.fillRect(X, Y + 1, 1, 4 - Math.abs(q - 1.5)); }
    }
  }
  /** The beat, to be seen as well as heard: two marks run in and meet on the drum. */
  private track(ctx: Ctx) {
    if (this.phase === 'over' || this.phase === 'done') return;
    const X = HX(), Y = 70, near = Math.round(this.beat), off = (this.beat - near) * this.T, open = near >= 0 && Math.abs(off) <= this.slack && near !== this.used;
    ctx.fillStyle = '#2c4a50'; ctx.fillRect(X - 62, Y - 7, 125, 15);
    ctx.fillStyle = '#3f666d'; ctx.fillRect(X - 61, Y - 6, 123, 13);
    const px = 46, w = Math.round(this.slack / this.T * px);
    ctx.fillStyle = '#5c8a78'; ctx.fillRect(X - w - 9, Y - 6, 2 * w + 19, 13);
    for (let k = Math.floor(this.beat); k < this.beat + 1.3; k++) {
      const q = k - this.beat;
      if (q < 0 || k === this.used) continue;
      const r = Math.round(9 + q * px);
      ctx.fillStyle = k < 0 ? '#a9c0c2' : '#ffffff';
      if (r < 60) { ctx.fillRect(X - r - 1, Y - 5, 3, 11); ctx.fillRect(X + r - 1, Y - 5, 3, 11); }
    }
    // the drum
    const big = open || this.hit < 0.12 ? 1 : 0, col = this.hit < 0.15 ? '#ffffff' : open ? '#ffe23a' : this.miss < 0.25 ? '#e07a62' : '#e9dcc0';
    ctx.fillStyle = '#241a15'; ctx.fillRect(X - 8 - big, Y - 8 - big, 17 + 2 * big, 17 + 2 * big);
    ctx.fillStyle = '#8a4a24'; ctx.fillRect(X - 7 - big, Y - 7 - big, 15 + 2 * big, 15 + 2 * big);
    ctx.fillStyle = col; ctx.fillRect(X - 5 - big, Y - 6 - big, 11 + 2 * big, 13 + 2 * big); ctx.fillRect(X - 6 - big, Y - 5 - big, 13 + 2 * big, 11 + 2 * big);
    if (this.phase === 'ready' && near >= -3 && near < 0) drawText(ctx, `${-near}`, X, Y - 4, '#241a15', { center: true, scale: 2 });
    else { ctx.fillStyle = '#241a15'; ctx.fillRect(X - 1, Y - 1, 3, 3); }
  }
  private progress(ctx: Ctx) {
    const X = HX() - 50, Y = 52;
    ctx.fillStyle = '#b9c4c4'; ctx.fillRect(X, Y, 100, 2);
    ctx.fillStyle = '#3b3b3b'; ctx.fillRect(X + 100, Y - 4, 1, 9); ctx.fillRect(X + 101, Y - 4, 5, 3);
    [0, 1, 2].forEach((i) => {
      const x = Math.round(X + clamp(this.boats[i].d / COURSE, 0, 1) * 98);
      ctx.fillStyle = '#3b3b3b'; ctx.fillRect(x - 2, Y - 2 - (i === MINE ? 1 : 0), 6, i === MINE ? 7 : 5);
      ctx.fillStyle = i === MINE ? '#d9463a' : CREWS[i].shirt; ctx.fillRect(x - 1, Y - 1 - (i === MINE ? 1 : 0), 4, i === MINE ? 5 : 3);
    });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    this.water(ctx);
    this.bank(ctx);
    this.finishLine(ctx, false);
    LANES.forEach((y, i) => { this.drawBoat(ctx, i); this.poles(ctx, y + 15); });
    this.finishLine(ctx, true);
    { // which one is yours
      const X = SX(8, LANES[MINE]), Y = SY(8, LANES[MINE]) - 25 - (Math.floor(this.now * 3) % 2);
      if (this.phase === 'ready') { drawText(ctx, 'YOU', X, Y - 6, '#ffffff', { center: true, outline: '#241a15' }); ctx.fillStyle = '#ffffff'; ctx.fillRect(X - 2, Y + 1, 5, 1); ctx.fillRect(X - 1, Y + 2, 3, 1); ctx.fillRect(X, Y + 3, 1, 1); }
    }
    drawText(ctx, `${this.points}`, HX(), 26, '#3b3b3b', { scale: 2, center: true });
    if (this.phase !== 'over') drawText(ctx, HEATS[this.heat], HX(), 40, '#5a5a5a', { center: true });
    this.progress(ctx);
    this.track(ctx);
    drawMsg(ctx, this.msg, '#1f3a40');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 17, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    if (this.phase === 'over') return `points ${this.points}  ·  best ${this.best}  ·  click to play again`;
    const lead = this.boats.filter((b, i) => i !== MINE && b.d > this.me.d).length + 1;
    const sc = `points ${this.points}  ·  heat ${this.heat + 1} of ${HEATS.length}`;
    return this.phase === 'ready' ? `${sc}  ·  click each time the marks meet on the drum` : `${sc}  ·  place ${this.phase === 'done' ? this.place : lead}  ·  click when the drum turns yellow`;
  }
}

export const vallamKaliGame: GameEntry = {
  id: 'vallamkali', label: 'Vallam Kali',
  modes: [{ id: 'play', label: 'Play', create: () => (setView(CAM), new VallamKali()), focus: [130, 350] }],
};
