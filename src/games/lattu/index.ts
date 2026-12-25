import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY } from '../../engine/isodraw';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { shade } from '../cricket/venue';

/**
 * Lattu: spinning tops in a chalk circle. Click to fix the line of your throw,
 * then click again as the mark runs out along it to choose where the top lands.
 * Once it is spinning a ring closes on it: click while the ring is yellow and
 * the string whips it up and sends it at the nearest rival. Knock the other
 * tops out of the circle (2 points) or outlast them (1). Lose three of yours
 * and it is over; there are eight rounds.
 * The camera is close, so the children are drawn large here, not as puppets.
 * World x runs down-right, y down-left, z up; the circle is round the origin.
 */
type Ctx = CanvasRenderingContext2D;
type XY = [number, number];
const CAM = { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 250, oy: 222 };
const R = 62, SIZE = 8.5;                          // the circle, and how close two tops are when they touch
const ROUNDS = 8, TOPS = 3, GOOD_SCORE = 15;
const FROM: XY = [36, 136];                        // where you stand, at the near left
const RANGE = Math.hypot(...FROM), AIM = 0.4;      // half the sweep of the aim, in radians
const NEAR = RANGE - R - 14, FAR = RANGE + R + 14;
const CLOCK = 9;                                   // seconds to throw before it goes by itself
const LIFE = 8;                                    // seconds your top spins if you leave it alone

const EARTH = ['#d9a673', '#cf9a66', '#c48e5b', '#b98250'];
interface Scene { bg: HTMLCanvasElement }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  // a round of trodden earth, with a spur of grass at the near left where you stand
  const yard = slab(104, 104, 0.8, 3.4);
  const bg = paintIsland((x, y, px, py) => Math.min(yard(x, y, px, py), Math.hypot(x - FROM[0] + 6, y - FROM[1] + 14) / 44 + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.12), (x, y, px, py) => {
    const r = Math.hypot(x, y) + (vnoise(px * 0.05, py * 0.09, 5) - 0.5) * 12, h = hash(px, py, 6), n = vnoise(px * 0.05, py * 0.09, 9);
    const line = Math.abs(Math.hypot(x, y) - R);
    if (line < 1.6 && h > 0.12 || line < 2.3 && h > 0.7) return '#f7f3ea';                                    // chalk, a little rubbed
    if (r > 97) return grass(px, py);
    let i = 1; if (n > 0.62) i = 0; else if (n < 0.34) i = 2;
    if (h < 0.05) i++; else if (h > 0.97) i = 0;
    return EARTH[Math.min(3, i)];
  });
  return (cached = { bg });
}

// ---- the children, squatting round the far side ----
interface Kid { x: number; y: number; shirt: string; pants: string; skin: string; girl: boolean; col: [string, string] }
const KIDS: Kid[] = [
  { x: -76, y: 16, shirt: '#e8a013', pants: '#34466e', skin: '#c98f62', girl: false, col: ['#2a9d6f', '#f4e6b0'] },
  { x: -67, y: -37, shirt: '#d6336c', pants: '#6b3fa0', skin: '#a8724a', girl: true, col: ['#8a4fb8', '#ffd34d'] },
  { x: -38, y: -66, shirt: '#2a9d8f', pants: '#6a4a2f', skin: '#e0ac7e', girl: false, col: ['#e07a1f', '#fff2d0'] },
  { x: 12, y: -72, shirt: '#f4f1e8', pants: '#3a3a44', skin: '#8a5a3a', girl: false, col: ['#3a3f4a', '#f59ac0'] },
];
const MY_COL: [string, string] = ['#d9362a', '#ffe08a'];
const HAIR = '#241a15';
function drawKid(c: Ctx, k: Kid, X: number, Y: number, up: number, sad: boolean, f: 1 | -1) {
  const r = (x: number, y: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(f > 0 ? X + x : X - x - w + 1, Y + y, w, h); };
  const dark = shade(k.shirt, 0.8), sk = shade(k.skin, 0.82), leg = shade(k.pants, 0.82);
  c.fillStyle = 'rgba(40,26,12,0.28)'; c.fillRect(X - 14, Y - 1, 29, 4); c.fillRect(X - 11, Y + 3, 23, 1);
  const hop = Math.round(up * 5); Y -= hop;
  r(-8, -29, 16, 20, k.shirt); r(-8, -29, 4, 20, dark); r(-9, -27, 1, 14, dark); r(8, -27, 1, 14, k.shirt);   // back and belly
  r(-10, -12, 9, 7, k.pants); r(2, -12, 9, 7, k.pants); r(-10, -7, 9, 2, leg); r(2, -7, 9, 2, leg);            // thighs, knees up
  r(-10, -6, 5, 6, k.skin); r(6, -6, 5, 6, k.skin); r(-10, -6, 1, 6, sk); r(6, -6, 1, 6, sk);
  r(-11, -1, 7, 2, '#3a2a20'); r(6, -1, 7, 2, '#3a2a20');
  if (up > 0) { r(-13, -44, 4, 18, k.skin); r(10, -44, 4, 18, k.skin); r(-13, -30, 5, 5, dark); r(9, -30, 5, 5, k.shirt); }
  else { r(-12, -27, 4, 8, dark); r(9, -27, 4, 8, k.shirt); r(-12, -19, 4, 8, sk); r(9, -19, 4, 8, k.skin); r(-10, -13, 6, 3, sk); r(5, -13, 6, 3, k.skin); }
  r(-2, -31, 5, 3, sk);                                                                                          // neck and head
  r(-6, -43, 13, 11, k.skin); r(-5, -32, 11, 1, k.skin); r(-6, -43, 2, 10, sk); r(-7, -39, 1, 3, sk); r(7, -39, 1, 3, k.skin);
  r(-5, -47, 11, 2, HAIR); r(-6, -45, 13, 4, HAIR); r(-6, -42, 2, 3, HAIR); r(6, -42, 1, 2, HAIR);
  if (k.girl) { r(-9, -42, 3, 13, HAIR); r(8, -42, 3, 13, HAIR); r(-9, -30, 3, 2, '#ffd34d'); r(8, -30, 3, 2, '#ffd34d'); r(0, -40, 1, 1, '#c2185b'); }
  r(-3, -38, 2, 2, HAIR); r(3, -38, 2, 2, HAIR);
  if (sad) r(-1, -34, 4, 1, '#7a3a2a'); else { r(-1, -35, 4, 1, '#7a3a2a'); r(0, -34, 2, 1, up > 0 ? '#7a3a2a' : sk); }
}

// ---- a top: turned wood, a nail to spin on, grooves below for the string ----
const WIDE = [1, 1, 3, 5, 7, 9, 11, 11, 11, 9, 7, 3, 3];
function drawTop(c: Ctx, X: number, Y: number, [a, b]: [string, string], phase: number, tilt: number, dir: number, fallen = false) {
  WIDE.forEach((w, i) => {
    const half = w >> 1;
    for (let k = -half; k <= half; k++) {
      let col = i < 2 ? '#5b6066' : i > 10 ? shade(a, 0.75) : i === 7 || i === 9 ? b : i < 6 && i % 2 ? shade(a, 0.7) : a;
      const turn = Math.sin(phase) * half;
      if (i > 5 && i < 11 && Math.abs(k - turn) < 1 && Math.cos(phase) > 0) col = '#ffffff';                     // a painted fleck comes round
      else if (k === -half && i > 1) col = shade(col, 0.72); else if (k === half - 1 && i > 3) col = shade(col, 1.18);
      c.fillStyle = col;
      if (fallen) c.fillRect(X + (i - 6) * (dir < 0 ? -1 : 1), Y - 5 + k, 1, 1);
      else c.fillRect(X + k + Math.round(Math.cos(dir) * tilt * i), Y - i + Math.round(Math.sin(dir) * tilt * i * 0.4), 1, 1);
    }
  });
}

interface Top {
  x: number; y: number; vx: number; vy: number;
  spin: number;                                    // 1 = flat out, 0 = falls over
  life: number;                                    // seconds from flat out to falling
  whips: number;                                   // how often its owner will whip it up again
  ph: number; prec: number; turn: number; col: [string, string]; z: number;
  gone: 0 | 1 | 2; t: number;                      // 1 fell over, 2 knocked out of the circle; seconds since
  wait: number;
}
type Phase = 'aim' | 'range' | 'fly' | 'spin' | 'done' | 'over';

class Lattu implements Game {
  private s = buildScene();
  private phase: Phase = 'aim';
  private t = 0; private now = 0; private clock = CLOCK;
  private round = 0; private left = TOPS; private score = 0;
  private me: Top | null = null; private them: Top[] = [];
  private ang = 0; private from: XY = [0, 0]; private to: XY = [0, 0];
  private cue = 0; private cueT = 1.7;             // seconds until the ring is home, and how long it takes
  private jerk = 9; private jerkAt: XY = [0, 0];
  private sparks: { x: number; y: number; t: number }[] = [];
  private won = false;
  private best = Number(localStorage.getItem('pg.lattu.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 0.1; private autoTo: XY = [0, 0];

  constructor() { this.newRound(); }
  private get window() { return Math.max(0.22, 0.38 - this.round * 0.02); }
  private flash(text: string, color: string, x: number, y: number, scale = 1) { this.msg = say(text, color, sx(x, y), sy(x, y) - 26, scale); }

  private newRound() {
    this.phase = 'aim'; this.t = 0; this.clock = CLOCK; this.me = null;
    const n = Math.min(4, 1 + Math.ceil(this.round / 2)), a0 = rand(0, 6.28);
    this.them = Array.from({ length: n }, (_, i) => {
      const a = a0 + i / n * 6.28 + rand(-0.3, 0.3), r = n === 1 ? rand(8, 26) : rand(20, 38);
      return this.top(Math.cos(a) * r, Math.sin(a) * r, KIDS[i].col, 9 + this.round * 0.9 + rand(-1, 2), Math.floor(this.round / 3));
    });
    this.autoTo = [this.them[0].x + rand(-9, 9), this.them[0].y + rand(-9, 9)];
  }
  private top(x: number, y: number, col: [string, string], life: number, whips: number): Top {
    return { x, y, vx: 0, vy: 0, spin: 1, life, whips, ph: rand(0, 6), prec: rand(0, 6), turn: Math.random() < 0.5 ? 1 : -1, col, z: 0, gone: 0, t: 0, wait: rand(0, 0.4) };
  }

  // ---- throwing: a line that sweeps, then a mark that runs along it ----
  private angle() { return Math.sin(this.t * 1.5 - 1.2) * AIM; }
  private reach() { const u = (this.t * 0.42) % 2; return lerp(NEAR, FAR, u < 1 ? u : 2 - u); }
  private spot(ang: number, d: number): XY {
    const a = Math.atan2(-FROM[1], -FROM[0]) + ang;
    return [FROM[0] + Math.cos(a) * d, FROM[1] + Math.sin(a) * d];
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.round = 0; this.left = TOPS; this.score = 0; this.newBest = false; this.newRound(); }
      return;
    }
    if (this.phase === 'aim' && this.t > 0.25) { this.ang = this.angle(); this.phase = 'range'; this.t = 0; sfx.blip(); }
    else if (this.phase === 'range' && this.t > 0.2) {
      this.to = this.spot(this.ang, this.reach()); this.from = [FROM[0] - 6, FROM[1] - 18];
      this.phase = 'fly'; this.t = 0; this.me = this.top(...this.from, MY_COL, LIFE, 0);
      sfx.toss();
    } else if (this.phase === 'spin' && this.me && !this.me.gone) this.whip();
  }
  private startCue() {
    this.cueT = this.cue = Math.max(1.05, 1.6 - this.round * 0.06) + rand(0, 0.35);
    this.autoAt = Math.random() < 0.15 ? -9 : rand(0.02, this.window * 0.9);
  }
  private whip() {
    const m = this.me!;
    this.jerk = 0; this.jerkAt = [m.x, m.y];
    if (this.cue > this.window) {                  // the string slaps the top instead of pulling round it
      m.spin -= 0.15; m.vx += rand(-14, 14); m.vy += rand(-14, 14);
      this.flash('TOO SOON', '#ffb09a', m.x, m.y); sfx.tock(0.3); this.startCue();
      return;
    }
    m.spin = Math.min(1, m.spin + 0.34);
    const near = this.them.filter((o) => !o.gone).sort((p, q) => Math.hypot(p.x - m.x, p.y - m.y) - Math.hypot(q.x - m.x, q.y - m.y))[0];
    if (near) {
      // lead it a little, and go hard enough to get there
      const T = Math.hypot(near.x - m.x, near.y - m.y) / 70, dx = near.x + near.vx * T - m.x, dy = near.y + near.vy * T - m.y, d = Math.hypot(dx, dy) || 1;
      m.vx = dx / d * 78; m.vy = dy / d * 78;
    }
    this.flash('GOOD PULL!', '#ffe66b', m.x, m.y); sfx.topSpin(); this.startCue();
  }

  /** Your top comes down. */
  private land() {
    const m = this.me!;
    [m.x, m.y] = this.to; m.z = 0;
    if (Math.hypot(m.x, m.y) > R) { m.gone = 2; m.vx = (m.x - FROM[0]) * 0.2; m.vy = (m.y - FROM[1]) * 0.2; this.lose('OUTSIDE THE CIRCLE'); return; }
    const d = Math.hypot(m.x - this.from[0], m.y - this.from[1]);
    m.vx = (m.x - this.from[0]) / d * 16; m.vy = (m.y - this.from[1]) / d * 16;
    this.phase = 'spin'; this.t = 0; this.startCue(); sfx.topSpin();
    for (const o of this.them) {                   // straight on top of a rival: the old trick
      const dx = o.x - m.x, dy = o.y - m.y, q = Math.hypot(dx, dy);
      if (q < SIZE * 1.4) { const k = 74 / (q || 1); o.vx += (dx || 1) * k; o.vy += dy * k; o.spin -= 0.3; this.clash(o, m, 1); this.flash('DIRECT HIT!', '#ffe66b', o.x, o.y); }
    }
  }
  private clash(a: Top, b: Top, v: number) {
    this.sparks.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: 0 });
    sfx.topClash(clamp(v, 0.2, 1));
  }

  private step(o: Top, dt: number, live: boolean) {
    o.ph += dt * (8 + o.spin * 26); o.prec += dt * (3 + (1 - o.spin) * 5);
    if (o.gone) { o.t += dt; const k = Math.exp(-dt * 3); o.x += o.vx * dt; o.y += o.vy * dt; o.vx *= k; o.vy *= k; return; }
    if (live) o.spin -= dt / o.life;
    // it wanders in a curve, and the trodden circle is a shallow dish
    const v = Math.hypot(o.vx, o.vy), a = o.turn * dt * 1.6, k = Math.exp(-dt * (v > 12 ? 1.15 : 0)), vx = o.vx;
    o.vx = (vx * Math.cos(a) - o.vy * Math.sin(a)) * k - o.x * 0.35 * dt; o.vy = (vx * Math.sin(a) + o.vy * Math.cos(a)) * k - o.y * 0.35 * dt;
    if (v < 5) { o.vx += Math.cos(o.prec) * 14 * dt; o.vy += Math.sin(o.prec) * 14 * dt; }
    o.x += o.vx * dt; o.y += o.vy * dt;
    if (Math.hypot(o.x, o.y) > R + 1) { o.gone = 2; o.t = 0; }
    else if (o.spin <= 0) { o.spin = 0; o.gone = 1; o.t = 0; o.vx *= 0.3; o.vy *= 0.3; }
  }
  private bump(a: Top, b: Top) {
    if (a.gone || b.gone) return;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
    if (d >= SIZE) return;
    const nx = dx / d, ny = dy / d, ma = 0.6 + a.spin, mb = 0.6 + b.spin, push = (SIZE - d) / 2;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rel <= 0) return;
    const j = (1.9 * rel + 12) / (1 / ma + 1 / mb);  // the faster spinner stands its ground, and spin itself throws them apart
    a.vx -= nx * j / ma; a.vy -= ny * j / ma; b.vx += nx * j / mb; b.vy += ny * j / mb;
    const knock = 0.03 + rel / 700;
    a.spin -= knock * mb / ma; b.spin -= knock * ma / mb;
    this.clash(a, b, rel / 80);
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.jerk += dt;
    this.msg = tickMsg(this.msg, dt, this.phase === 'done' ? 1.8 : 1);
    for (const p of this.sparks) p.t += dt;
    this.sparks = this.sparks.filter((p) => p.t < 0.35);
    if (this.phase === 'over') { if (this.auto && this.t > 3) this.onClick(); return; }

    const m = this.me, live = this.phase === 'spin';
    for (const o of this.them) {
      const was = o.gone;
      this.step(o, dt, live);
      if (live && !o.gone && o.whips > 0 && o.spin < 0.4 && (o.wait -= dt) < 0) { o.whips--; o.spin += 0.4; o.wait = rand(0.2, 0.8); this.flash('WHIPPED UP', '#ffffff', o.x, o.y); }
      if (o.gone && !was && live) {
        this.score += o.gone === 2 ? 2 : 1;
        this.flash(o.gone === 2 ? 'KNOCKED OUT +2' : 'OUTLASTED +1', '#ffe66b', o.x, o.y);
        sfx.cheer(o.gone === 2);
      }
    }
    if (this.phase === 'aim' || this.phase === 'range') {
      this.clock -= dt;
      if (this.auto) {
        const a = Math.atan2(this.autoTo[1] - FROM[1], this.autoTo[0] - FROM[0]) - Math.atan2(-FROM[1], -FROM[0]);
        if (this.phase === 'aim' ? this.t > 0.6 && Math.abs(this.angle() - a) < 0.02 : Math.abs(this.reach() - Math.hypot(this.autoTo[0] - FROM[0], this.autoTo[1] - FROM[1])) < 3) this.onClick();
      }
      if (this.clock < 0) this.onClick();
    } else if (this.phase === 'fly' && m) {
      const u = Math.min(1, this.t / 0.55);
      m.x = lerp(this.from[0], this.to[0], u); m.y = lerp(this.from[1], this.to[1], u); m.z = lerp(40, 0, u) + Math.sin(u * Math.PI) * 18;
      m.ph += dt * 34;
      if (u >= 1) this.land();
    } else if (live && m) {
      this.step(m, dt, true);
      const all = [m, ...this.them];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) this.bump(all[i], all[j]);
      this.cue -= dt;
      if (this.auto && this.cue < this.autoAt && !m.gone) this.onClick();
      if (this.cue < -0.08) this.startCue();
      if (m.gone) this.lose(m.gone === 2 ? 'YOURS IS OUT' : 'YOURS FELL OVER');
      else if (this.them.every((o) => o.gone)) {
        this.phase = 'done'; this.t = 0; this.won = true; this.msg = say('LAST ONE SPINNING!', '#ffe66b', 240, 128); sfx.dhol();
      }
    } else if (this.phase === 'done') {
      if (m) this.step(m, dt, false);
      if (this.t > 2.1) { if (this.left <= 0 || ++this.round >= ROUNDS) this.finish(); else this.newRound(); }
    }
  }
  private lose(why: string) {
    this.left--; this.won = false; this.phase = 'done'; this.t = 0;
    this.msg = say(why, '#ffb09a', 240, 128); sfx.groan();
  }
  private finish() {
    this.phase = 'over'; this.t = 0; this.round = Math.min(this.round, ROUNDS - 1);
    this.newBest = this.score > this.best;
    if (this.newBest) { this.best = this.score; localStorage.setItem('pg.lattu.best', String(this.best)); }
    if (!this.won) sfx.dhol(this.newBest || this.score >= GOOD_SCORE);        // winning the last round has already had its drum
  }

  // ---- drawing ---------------------------------------------------------------
  private paintTop(ctx: Ctx, o: Top, mine = false) {
    const X = SX(o.x, o.y), G = SY(o.x, o.y), Y = G - Math.round(o.z);
    if (o.gone && o.t > 1.6 && this.phase === 'spin') return;                            // picked up again
    ctx.fillStyle = 'rgba(50,30,14,0.35)'; ctx.fillRect(X - 4, G, 10, 2); ctx.fillRect(X - 2, G + 2, 7, 1);
    if (o.gone) { drawTop(ctx, X, Y + 1, o.col, 0, 0, o.turn, true); return; }
    // upright at speed; as the spin goes it leans out and staggers round
    const slow = clamp(1 - o.spin * 1.25, 0, 1), tilt = 0.03 + slow * slow * 0.75;
    drawTop(ctx, X, Y, o.col, o.ph, tilt, o.prec);
    if (o.spin > 0.55) { ctx.fillStyle = 'rgba(255,255,255,0.55)'; const a = o.ph * 0.7; for (const q of [0, 3.14]) ctx.fillRect(Math.round(X + Math.cos(a + q) * 8), Math.round(Y - 7 + Math.sin(a + q) * 3), 2, 1); }
    if (o.z) return;
    const w = 13, n = Math.ceil(o.spin * (w - 2)), y = Y + 5;
    ctx.fillStyle = '#3a2a1c'; ctx.fillRect(X - 6, y, w, 4);
    ctx.fillStyle = o.spin < 0.3 ? '#ff6a4a' : mine ? '#ffe23a' : '#e9dcc0'; ctx.fillRect(X - 5, y + 1, n, 2);
  }
  /** You, from behind: arm back with the top, then the string left in your hand. */
  private thrower(ctx: Ctx) {
    const X = SX(...FROM) - 4, Y = SY(...FROM) + 6, fly = this.phase === 'fly' ? clamp(this.t / 0.2, 0, 1) : this.phase === 'aim' || this.phase === 'range' ? 0 : 1;
    const r = (x: number, y: number, w: number, h: number, col: string) => { ctx.fillStyle = col; ctx.fillRect(X + x, Y + y, w, h); };
    const skin = '#9a633f', dark = '#7a4b2e', shirt = '#3a7bd5', sh = '#2c62ae';
    r(-12, 0, 26, 3, 'rgba(40,26,12,0.28)');
    r(-8, -20, 6, 19, skin); r(3, -20, 6, 19, skin); r(-8, -20, 2, 19, dark); r(3, -20, 2, 19, dark); r(-9, -2, 7, 3, '#3a2a20'); r(3, -2, 7, 3, '#3a2a20');
    r(-9, -30, 18, 13, '#6a4a2f'); r(-1, -20, 3, 4, '#543a25'); r(-9, -19, 8, 1, '#543a25');
    r(-9, -52, 18, 23, shirt); r(-9, -52, 4, 23, sh); r(-10, -50, 1, 14, sh); r(9, -50, 1, 14, shirt);
    r(-13, -50, 4, 10, sh); r(-13, -40, 4, 11, dark);
    r(-2, -55, 5, 3, dark); r(-6, -67, 13, 12, HAIR); r(-5, -69, 11, 2, HAIR); r(-7, -62, 1, 4, dark); r(7, -62, 1, 4, skin); r(-4, -55, 9, 1, '#3a2a22');
    // the throwing arm
    const kick = this.jerk < 0.25 ? Math.sin(this.jerk / 0.25 * Math.PI) : 0, a = lerp(2.75, 1.15, fly) + kick * 0.9 + (fly ? 0 : Math.sin(this.now * 3) * 0.06);
    const hx = X + 10 + Math.sin(a) * 20, hy = Y - 48 + Math.cos(a) * 20;
    for (let i = 0; i <= 20; i++) { const u = i / 20; ctx.fillStyle = '#4a2c1a'; ctx.fillRect(Math.round(lerp(X + 8, hx, u)) - 2, Math.round(lerp(Y - 49, hy, u)) - 2, 6, 6); }
    for (let i = 0; i <= 20; i++) { const u = i / 20; ctx.fillStyle = u < 0.4 ? shirt : skin; ctx.fillRect(Math.round(lerp(X + 8, hx, u)) - 1, Math.round(lerp(Y - 49, hy, u)) - 1, 4, 4); }
    if (!fly) { drawTop(ctx, Math.round(hx) + 1, Math.round(hy) + 1, MY_COL, 2, 0, 0); ctx.fillStyle = '#f7f3ea'; for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(hx) - 1 - (i >> 1), Math.round(hy) - 2 - i, 5 + (i >> 1) * 2, i % 2 ? 0 : 1); return; }
    // string: out to the top as it leaves, or as you whip it; otherwise hanging
    const m = this.me, out = this.phase === 'fly' ? 1 - this.t / 0.55 : kick, end: XY = m && out > 0 ? [lerp(hx, SX(this.phase === 'fly' ? m.x : this.jerkAt[0], this.phase === 'fly' ? m.y : this.jerkAt[1]), Math.min(1, out * 1.6)), lerp(hy + 14, SY(this.phase === 'fly' ? m.x : this.jerkAt[0], this.phase === 'fly' ? m.y : this.jerkAt[1], this.phase === 'fly' ? m.z : 0) - 5, Math.min(1, out * 1.6))] : [hx + 3, hy + 16];
    const n = Math.ceil(Math.max(Math.abs(end[0] - hx), Math.abs(end[1] - hy), 1));
    for (let i = 0; i <= n; i++) { const u = i / n; ctx.fillStyle = '#fffaf0'; ctx.fillRect(Math.round(lerp(hx, end[0], u)) + 1, Math.round(lerp(hy, end[1], u) + Math.sin(u * Math.PI) * 5), 1, 1); }
  }
  private aimMarks(ctx: Ctx) {
    if (this.phase !== 'aim' && this.phase !== 'range') return;
    const range = this.phase === 'range', a = range ? this.ang : this.angle(), off = (this.now * 1.5) % 1;
    for (let i = 0; i < 26; i++) {
      const d = lerp(24, FAR, (i + off) / 26), [x, y] = this.spot(a, d);
      ctx.fillStyle = range ? 'rgba(255,255,255,0.6)' : '#ffffff'; ctx.fillRect(SX(x, y), SY(x, y), 2, 1);
    }
    if (!range) return;
    const [x, y] = this.spot(a, this.reach()), on = Math.hypot(x, y) < R, X = SX(x, y), Y = SY(x, y);
    const hot = this.them.some((o) => Math.hypot(o.x - x, o.y - y) < SIZE * 1.4), col = !on ? '#e0503a' : hot ? '#ffe23a' : '#ffffff';
    for (const [c, g] of [['#3a2a1c', 1], [col, 0]] as [string, number][]) for (let i = 0; i < 40; i++) {
      const q = i / 40 * 6.283; ctx.fillStyle = c; ctx.fillRect(Math.round(X + Math.cos(q) * 10), Math.round(Y + Math.sin(q) * 5) + g, 2, 1);
    }
    ctx.fillStyle = col; ctx.fillRect(X - 1, Y, 3, 1); ctx.fillRect(X, Y - 1, 1, 3);
  }
  private ring(ctx: Ctx) {
    const m = this.me;
    if (this.phase !== 'spin' || !m || m.gone) return;
    const now = this.cue <= this.window, u = clamp(this.cue / this.cueT, 0, 1), r = 10 + u * 24, X = SX(m.x, m.y), Y = SY(m.x, m.y) - 6;
    const n = Math.round(r * 6);
    for (const [c, g] of [['#3a2a1c', 1], [now ? '#ffe23a' : '#ffffff', 0]] as [string, number][]) {
      ctx.fillStyle = c;
      for (let i = 0; i < n; i++) { const a = i / n * 6.283; ctx.fillRect(Math.round(X + Math.cos(a) * r), Math.round(Y + Math.sin(a) * r) + g, now ? 2 : 1, now ? 2 : 1); }
    }
    if (now) drawText(ctx, 'WHIP!', X, Y - 24, '#ffe23a', { center: true, outline: '#3a2a1c' });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    const done = this.phase === 'done' || this.phase === 'over', n = this.them.length;
    KIDS.map((k, i) => ({ k, i })).sort((p, q) => depth(p.k.x, p.k.y) - depth(q.k.x, q.k.y)).forEach(({ k, i }) => {
      const o = this.them[i], happy = done && !this.won && i < n;
      drawKid(ctx, k, SX(k.x, k.y), SY(k.x, k.y), happy ? Math.abs(Math.sin(this.now * 7 + i)) + 0.01 : 0, i < n && !!o.gone, k.x < k.y ? 1 : -1);
    });
    this.aimMarks(ctx);
    const list = this.them.map((o) => ({ o, mine: false }));
    if (this.me) list.push({ o: this.me, mine: true });
    list.sort((p, q) => depth(p.o.x, p.o.y) - depth(q.o.x, q.o.y));
    if (this.phase !== 'fly') for (const { o, mine } of list) this.paintTop(ctx, o, mine);
    else for (const { o } of list) if (o !== this.me) this.paintTop(ctx, o);
    this.thrower(ctx);
    if (this.phase === 'fly' && this.me) this.paintTop(ctx, this.me, true);
    for (const p of this.sparks) for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + 0.3, d = 4 + p.t * 34;
      ctx.fillStyle = i % 2 ? '#ffffff' : '#ffe23a'; ctx.fillRect(Math.round(sx(p.x, p.y) + Math.cos(a) * d), Math.round(sy(p.x, p.y) - 7 + Math.sin(a) * d * 0.7), 2, 1);
    }
    this.ring(ctx);

    const hx = HX();
    drawText(ctx, `${this.score}`, hx, 28, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, `ROUND ${this.round + 1}/${ROUNDS}`, hx, 43, '#5a5a5a', { center: true });
    for (let i = 0; i < TOPS; i++) { ctx.globalAlpha = i < this.left ? 1 : 0.18; drawTop(ctx, hx - 16 + i * 16, 67, MY_COL, 2, 0, 0); ctx.globalAlpha = 1; }
    if (this.phase === 'aim' || this.phase === 'range') {
      if (this.clock < 5) drawText(ctx, `THROW 0:0${Math.max(0, Math.ceil(this.clock))}`, hx, 76, '#c4372b', { center: true });
    }
    drawMsg(ctx, this.msg, '#3a2a1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, hx, 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', hx, 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    if (this.phase === 'over') return `points ${this.score}  ·  best ${this.best}  ·  click to play again`;
    const sc = `points ${this.score}  ·  round ${this.round + 1} of ${ROUNDS}  ·  tops ${this.left}`;
    if (this.phase === 'aim') return `${sc}  ·  click to set the line of your throw`;
    if (this.phase === 'range') return `${sc}  ·  click to throw at the mark, inside the circle`;
    if (this.phase === 'spin') return `${sc}  ·  click to whip your top when the ring turns yellow`;
    return sc;
  }
}

export const lattuGame: GameEntry = {
  id: 'lattu', label: 'Lattu',
  modes: [{ id: 'play', label: 'Play', create: () => (setView(CAM), new Lattu()), focus: [128, 354] }],
};
