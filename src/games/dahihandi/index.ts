import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, setView, hash, vnoise, rand, clamp, lerp, type Cam } from '../../engine/iso';
import { SX, SY, box, top, wallX, wallY, wline } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { SKIN, SAREES, shade, person, sareeWoman } from '../cricket/venue';

/**
 * Dahi handi. A pot of curd hangs across the lane and the govindas build a human
 * pyramid to reach it. The pyramid sways: click while the marker is in the
 * yellow, when it stands upright, and the next tier climbs on. At the top the
 * pot swings on its rope, and one more click in the yellow breaks it. A click at
 * the wrong moment, waiting too long, and the water thrown from the balconies
 * all make it sway more, until it falls. As in the real thing there are three
 * attempts. Each pot hangs one tier higher, from three tiers up to nine.
 * The pyramid is flat to the viewer, so it is worked out in screen pixels:
 * px across from its middle and z up from the ground.
 */
type Ctx = CanvasRenderingContext2D;
const CAM: Cam = { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 240, oy: 262 };
const FIRST = 3, LAST = 9, TRIES = 3;
const TIER = 11, WIDE = 6;                         // a man's shoulders above his feet, and the space he takes
const WALL = -64, ROOF = 84, AT = -25;             // the two house fronts; the pyramid stands at (AT, AT)
const FINE = 0.1;                                  // this near upright (0) of a full lean (1) is perfect
const SLIP = 0.4, CLIMB = 0.95;
const POT_R = 6;
const TROUPE = 30, SPARE = 90;                     // everyone in the troupe; a tier number for those not climbing
const ISLAND = slab(88, 88, 1, 6);

// ---- the lane ----
const PAVE = ['#cfc2a8', '#c5b79c', '#b9aa8e', '#ab9c80'];
function laneColor(x: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 6), n = vnoise(px * 0.05, py * 0.05, 8);
  if (hash(Math.floor(px / 2), py, 21) < 0.02) return ['#f2a03a', '#f2c94c', '#e4572e'][Math.floor(h * 3)];   // fallen petals
  const bx = Math.floor(x / 9), by = Math.floor(y / 9);
  if (((x % 9) + 9) % 9 < 0.7 || ((y % 9) + 9) % 9 < 0.7) return '#a39478';
  let i = 1 + (hash(bx, by, 5) < 0.3 ? 1 : 0);
  if (n > 0.64) i--; if (h < 0.05) i++;
  return PAVE[clamp(i, 0, 3)];
}
function paintHouses(c: Ctx) {
  const plaster = (base: string, seed: number) => (a: number, z: number) => {
    const n = vnoise(a * 0.12, z * 0.12, seed);
    return z < 4 ? shade(base, 0.7) : shade(base, n > 0.7 ? 0.94 : hash(a, z, seed) < 0.03 ? 0.9 : 1);
  };
  const pink = '#e6a48c', blue = '#8fbcc6', back = WALL - 20, far = 70;
  top(c, back, WALL, back, far, ROOF, '#c8beac'); top(c, WALL, far, back, WALL, ROOF, '#c8beac');
  wallY(c, WALL, WALL, far, 0, ROOF + 3, plaster(shade(pink, 0.94), 3));
  wallX(c, far, back, WALL, 0, ROOF + 3, plaster(shade(pink, 0.76), 4));
  wallX(c, WALL, WALL, far, 0, ROOF + 3, plaster(blue, 5));
  wallY(c, far, back, WALL, 0, ROOF + 3, plaster(shade(blue, 0.74), 6));
  for (let f = 1; f <= 3; f++) { wallY(c, WALL, WALL, far, f * 28 - 1, f * 28, shade(pink, 0.72)); wallX(c, WALL, WALL, far, f * 28 - 1, f * 28, shade(blue, 0.74)); }
  // windows and doors, the same on both fronts
  for (let f = 0; f < 3; f++) for (const a of [-54, -34, 26, 46]) {
    if (f === 1 && a > 0) continue;                                   // the balcony doors go here
    const z = f * 28 + 9, lit = hash(a, f, 7) < 0.3;
    const glass = (lo: number) => (p: number, q: number) => (p === lo || p === lo + 8 || q === z || q === z + 12 ? '#7a4a34' : p === lo + 4 ? '#7a4a34' : lit ? '#f0cf78' : '#33424c');
    if (f === 0 && a === 26) { wallY(c, WALL, a, a + 10, 0, 19, '#6b3f2a'); wallX(c, WALL, a, a + 11, 0, 19, '#2f5f7a'); continue; }
    wallY(c, WALL, a, a + 8, z, z + 13, glass(a)); wallX(c, WALL, a, a + 9, z, z + 13, glass(a));
  }
}
/** The balcony on each front: x or y from 24 to 60, one floor up. */
const BAL: [number, number] = [24, 62];
function drawBalcony(c: Ctx, left: boolean) {
  const [a, b] = BAL, z = 28;
  if (left) {
    wallY(c, WALL, a + 8, a + 18, z, z + 17, '#5a3626');
    box(c, WALL, WALL + 9, a, b, z - 2, z, '#d8cbb4', '#8f8370', '#a89a84');
  } else {
    wallX(c, WALL, a + 8, a + 18, z, z + 17, '#274a5c');
    box(c, a, b, WALL, WALL + 9, z - 2, z, '#d8cbb4', '#a89a84', '#8f8370');
  }
}
function drawRail(c: Ctx, left: boolean) {
  const [a, b] = BAL, z = 28, bars = (p: number, q: number) => (q === z + 7 || p % 3 === 0 ? '#4a3a34' : null);
  if (left) wallY(c, WALL + 9, a, b, z, z + 8, bars); else wallX(c, WALL + 9, a, b, z, z + 8, bars);
}
let cached: HTMLCanvasElement | null = null;
function buildScene() {
  setView(CAM);
  if (cached) return cached;
  cached = paintIsland(ISLAND, laneColor, (d, h) => (d <= 1 ? '#8f8168' : h < 0.5 ? '#6b5a44' : '#5a4a38'), false);
  const c = cached.getContext('2d')!;
  paintHouses(c); drawBalcony(c, true); drawBalcony(c, false);
  return cached;
}

// ---- the govindas ----
const SHIRTS = ['#f2a03a', '#e4572e'];             // every other tier in the other shirt, so the tiers can be counted
const govinda = (tier: number, i: number): Look => {
  const s = SHIRTS[tier % 2];
  return { shirt: s, shade: shade(s, 0.8), pants: '#f4f1e8', skin: SKIN[(i * 3 + tier) % 5], hat: i % 3 ? '#1f1a17' : '#f2d04a', hair: '#1f1a17', shorts: true };
};
interface Man { tier: number; k: number; look: Look; px: number; z: number; wait: number; from: number; vx: number; vz: number; up: boolean }
interface Bit { px: number; z: number; vx: number; vz: number; t: number; life: number; col: string; w: number }
type Phase = 'enter' | 'hold' | 'climb' | 'pot' | 'broke' | 'fall' | 'over';

class DahiHandi implements Game {
  private bg = buildScene();
  private phase: Phase = 'enter';
  private t = 0; private now = 0;
  private tiers = FIRST; private built = 1; private tries = TRIES;
  private men: Man[] = [];
  private ph = 0;                                  // phase of the swing
  private strain = 0;                              // 0 steady .. 1 it falls
  private cash = 0; private pots = 0;
  private bits: Bit[] = [];
  private bucket = 4; private thrower = 0;         // seconds to the next bucket of water, and which balcony it is from
  private beat = 0; private nod = 9;
  private msg: Msg | null = null;
  private best = Number(localStorage.getItem('pg.dahihandi.best') ?? 0);
  private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAim = 0.1;

  constructor() { this.newPot(); }

  private get lvl() { return this.tiers - FIRST; }
  /** The yellow: how near upright is near enough. Narrower for every pot. */
  private get good() { return 0.31 - this.lvl * 0.015; }
  private get width() { return clamp(0.52 + 0.03 * this.lvl + 0.5 * this.strain, 0, 1.05); }
  /** The marker: how far the pyramid leans, or the pot is off to one side. -1..1, 0 is right. */
  private get lean() { return Math.sin(this.ph) * (this.phase === 'pot' ? 0.95 : this.width); }
  private get potZ() { return (this.tiers - 1) * TIER + 17 + POT_R; }
  private get potX() { return this.phase === 'pot' ? this.lean * 22 : Math.sin(this.now * 1.2) * 3; }
  private flash(text: string, color: string, z = this.potZ + 34) { this.msg = say(text, color, CAM.ox, this.ground - z, 2); }
  private get ground() { return Math.round(sy(AT, AT)); }

  private newPot() {
    this.phase = 'enter'; this.t = 0; this.built = 1; this.strain = 0.05; this.ph = rand(0, 6);
    this.bucket = rand(3, 5);
    this.men = [];
    let side = 0;
    // the whole troupe turns out for every pot; those the pyramid does not need cheer it on
    const troupe = Array.from({ length: this.tiers }, (_, tier) => Array.from({ length: this.tiers - tier }, (_, k) => [tier, k])).flat();
    for (let k = troupe.length; k < TROUPE; k++) troupe.push([SPARE + k % 2, k]);
    for (const [tier, k] of troupe) {
      const n = tier ? side++ : 0, left = n % 2 ? 1 : -1, row = Math.floor(n / 2);
      // those still to climb stand in two groups either side
      const home = tier ? left * (this.tiers * 3 + 14 + Math.floor(row / 3) * 8) : (k - (this.tiers - 1) / 2) * WIDE;
      this.men.push({ tier, k, look: govinda(tier, k), px: home, z: 0, wait: tier ? row % 3 : 0, from: home, vx: 0, vz: 0, up: tier === 0 });
    }
  }
  /** His place in the pyramid. */
  private place(m: Man) { return (m.k - (this.tiers - m.tier - 1) / 2) * WIDE; }
  /** How far the lean carries somebody z above the ground. */
  private shear(z: number) { const l = this.phase === 'pot' || this.phase === 'broke' ? Math.sin(this.now * 2) * 0.12 : this.phase === 'enter' ? 0 : this.lean; return l * (z / 40) ** 1.25 * 9; }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.tiers = FIRST; this.tries = TRIES; this.cash = this.pots = 0; this.newBest = false; this.newPot(); }
      return;
    }
    if (this.phase !== 'hold' && this.phase !== 'pot' || this.t < 0.15) return;
    const off = Math.abs(this.lean);
    if (off > this.good) {
      this.strain += SLIP; this.t = 0; sfx.groan();
      if (this.strain >= 1) this.collapse(); else this.flash(this.phase === 'pot' ? 'MISSED THE POT' : 'NOT YET - STEADY', '#ff8a70');
      return;
    }
    if (this.phase === 'pot') { this.smash(); return; }
    const fine = off < FINE;
    this.strain = Math.max(0, this.strain - (fine ? 0.22 : 0.08));
    this.cash += fine ? 20 : 10;
    if (fine) this.flash('STEADY!', '#ffe66b');
    this.phase = 'climb'; this.t = 0;
    sfx.drum(0.8);
  }
  private smash() {
    const px = this.potX;
    this.phase = 'broke'; this.t = 0; this.pots++; this.cash += this.tiers * 100;
    this.flash(`RS ${this.tiers * 100}!`, '#ffe66b');
    for (let i = 0; i < 70; i++) {
      const curd = i < 50;
      this.bits.push({ px: px + rand(-5, 5), z: this.potZ + rand(-4, 4), vx: rand(-30, 30), vz: rand(-10, curd ? 40 : 60), t: 0, life: rand(0.9, 1.7), col: curd ? (i % 4 ? '#fffdf4' : '#e9e4d2') : i % 2 ? '#a8593a' : '#c8744c', w: curd && i % 3 ? 1 : 2 });
    }
    sfx.pot(); sfx.cheer(true);
  }
  private collapse() {
    this.phase = 'fall'; this.t = 0; this.tries--; this.strain = 1;
    const way = this.lean >= 0 ? 1 : -1;
    for (const m of this.men) if (m.z > 0 || m.tier === 0) { m.px += this.shear(m.z); m.vx = m.z ? way * rand(5, 40) + rand(-22, 22) : rand(-8, 8); m.vz = m.z ? rand(0, 25) : 0; }
    this.flash('THEY FALL!', '#ff8a70');
    sfx.tackle(); sfx.groan();
  }
  private over() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.cash > this.best;
    if (this.newBest) { this.best = this.cash; localStorage.setItem('pg.dahihandi.best', String(this.best)); }
    sfx.dhol(this.pots > 2);
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.nod += dt;
    this.msg = tickMsg(this.msg, dt, 1.1);
    for (const b of this.bits) { b.t += dt; b.vz -= 110 * dt; b.px += b.vx * dt; b.z = Math.max(0, b.z + b.vz * dt); if (b.z === 0) b.vx = 0; }
    this.bits = this.bits.filter((b) => b.t < b.life);
    const live = this.phase === 'hold' || this.phase === 'pot' || this.phase === 'climb';
    if (live) {
      this.ph += dt * (this.phase === 'pot' ? 2 + this.lvl * 0.2 : 1.75 + this.lvl * 0.2 + this.built * 0.03);
      if (this.phase !== 'climb') this.strain += dt * (0.045 + this.lvl * 0.01);   // arms tire
      this.water(dt);
      if (this.strain >= 1) { this.collapse(); return; }
    }
    // the dhol
    if ((this.phase === 'broke' || this.phase === 'climb') && (this.beat -= dt) <= 0) { this.beat = 0.24; this.nod = 0; sfx.drum(this.phase === 'broke' ? 0.8 : 0.4); }
    switch (this.phase) {
      case 'enter': if (this.t > 1) { this.phase = 'hold'; this.t = 0; } break;
      case 'hold': case 'pot': if (this.auto) this.think(); break;
      case 'climb': {
        let done = true;
        for (const m of this.men) if (m.tier === this.built) done = this.climb(m) && done;
        if (!done) break;
        this.built++; this.t = 0;
        this.phase = this.built >= this.tiers ? 'pot' : 'hold';
        if (this.phase === 'pot') this.ph = Math.random() < 0.5 ? 1.57 : 4.71;                  // the pot starts out of reach
        break;
      }
      case 'broke':
        if (this.t < 2.4) break;
        if (this.tiers >= LAST) this.over(); else { this.tiers++; this.newPot(); }
        break;
      case 'fall':
        for (const m of this.men) if (m.vx || m.vz || m.z > 0) {
          m.vz -= 170 * dt; m.px += m.vx * dt; m.z += m.vz * dt;
          if (m.z <= 0) { m.z = 0; m.vz = 0; m.vx *= 0.8; if (Math.abs(m.vx) < 1) m.vx = 0; }
        }
        if (this.t > 2.1) { if (this.tries > 0) this.newPot(); else this.over(); }
        break;
      case 'over': if (this.auto && this.t > 3) this.onClick(); break;
    }
  }
  /** Runs to the foot of the pyramid, goes up its side, and steps across to his place. */
  private climb(m: Man): boolean {
    const u = (this.t - (m.k % 3) * 0.07) / CLIMB, foot = Math.sign(m.from) * (this.tiers * WIDE / 2 + 2), h = m.tier * TIER, edge = Math.sign(m.from) * ((this.tiers - m.tier) * WIDE / 2 + 1);
    const a = clamp(u / 0.3, 0, 1), b = clamp((u - 0.3) / 0.5, 0, 1), c = clamp((u - 0.8) / 0.2, 0, 1);
    m.px = c > 0 ? lerp(edge, this.place(m), c) : b > 0 ? lerp(foot, edge, b) : lerp(m.from, foot, a);
    m.z = b * h; m.wait = m.wait * (1 - a);
    if (u >= 1) { m.up = true; m.px = this.place(m); m.z = h; return true; }
    return false;
  }
  /** Neighbours throw water from the balconies, as they really do, once the pyramids get tall. */
  private water(dt: number) {
    if (this.tiers < FIRST + 2) return;
    this.bucket -= dt;
    if (this.bucket > 0) return;
    this.bucket = rand(4, 6.5); this.thrower = 1 - this.thrower;
    const from = this.thrower ? 1 : -1;
    for (let i = 0; i < 26; i++) this.bits.push({ px: from * 90 + rand(-3, 3), z: 26 + rand(0, 4), vx: -from * rand(80, 120), vz: rand(48, 66), t: 0, life: rand(0.75, 1.05), col: i % 3 ? '#8fd0ee' : '#e6f7ff', w: i % 3 ? 1 : 2 });
    this.strain = Math.min(0.96, this.strain + 0.07);
    sfx.splash();
  }
  private think() {
    if (this.t < 0.4 || Math.abs(this.lean) > this.autoAim) return;
    this.autoAim = Math.random() < 0.06 ? 0.45 : rand(0.05, 0.25);
    this.onClick();
  }

  // ---- drawing ---------------------------------------------------------------
  private drawMan(ctx: Ctx, m: Man) {
    const climbing = this.phase === 'climb' && m.tier === this.built, falling = this.phase === 'fall', joy = this.phase === 'broke' || this.phase === 'over' && this.tries > 0;
    const inPile = m.up && !falling, top1 = m.tier === this.tiers - 1;
    const px = m.px + (inPile || climbing && m.z > 0 ? this.shear(m.z) : 0);
    const hop = joy && !m.up ? Math.abs(Math.sin(this.now * 8 + m.k)) * 3 : 0;
    const X = Math.round(CAM.ox + px), Y = Math.round(this.ground - m.z - hop + m.wait * 6);
    if (m.z === 0) drawShadow(ctx, X, Y);
    let p = pose({ armF: 0.2, armB: -0.2 });
    if (falling && (m.z > 0 || m.vx)) p = pose({ armF: 2.6, armB: -2.4, stride: 1, step: m.k * 2 + this.now * 6 });
    else if (falling && m.up) p = pose({ crouch: 4 });
    else if (climbing) p = pose({ stride: 1, step: this.now * 16 + m.k, armF: 2.8 + Math.sin(this.now * 16), armB: -2.8 });
    else if (joy) p = pose({ armF: 2.9, armB: -2.9 });
    else if (inPile && top1) p = pose({ armF: 2.9, armB: this.phase === 'pot' ? -2.9 : -0.3 });
    else if (inPile && m.tier < this.built - 1) p = pose({ armF: 2.8, armB: -2.8 });              // holding the feet above
    else if (!inPile && this.nod < 0.12) p = pose({ armF: 2.8, armB: -0.2 });
    drawPuppet(ctx, X, Y, m.px < 0 ? 1 : -1, m.look, p, falling && m.z > 0 ? undefined : m.up || joy ? 'toward' : climbing ? 'away' : undefined);
  }
  private drawPot(ctx: Ctx) {
    const rope = this.potZ + POT_R + 9, X = Math.round(CAM.ox + this.potX), Y = this.ground - this.potZ;
    const A: [number, number] = [WALL, 2 * AT - WALL], B: [number, number] = [2 * AT - WALL, WALL];
    // bamboo poles on the house fronts carry the rope once it is higher than the roofs
    for (const [x, y] of [A, B]) { ctx.fillStyle = '#8a6a3a'; ctx.fillRect(SX(x, y) - 1, SY(x, y, rope + 4), 3, rope + 4 - 20); ctx.fillStyle = '#c9a25c'; ctx.fillRect(SX(x, y) - 1, SY(x, y, rope + 4), 1, rope + 4 - 20); }
    const xa = SX(...A), xb = SX(...B), y0 = this.ground - rope;
    // marigolds along the rope, which dips to where the pot hangs
    for (let x = xa; x <= xb; x++) {
      const u = x < X ? (x - xa) / (X - xa) : (xb - x) / (xb - X), y = Math.round(y0 + u * 3);
      ctx.fillStyle = '#6b5336'; ctx.fillRect(x, y, 1, 1);
      if ((x - xa) % 5 === 0 && Math.abs(x - X) > 5) { ctx.fillStyle = (x - xa) % 10 ? '#f2a03a' : '#f2c94c'; ctx.fillRect(x - 1, y + 1, 2, 2); ctx.fillStyle = '#4f8a3a'; ctx.fillRect(x - 1, y + 3, 1, 2); }
    }
    if (this.phase === 'broke' || this.phase === 'over' && this.tries > 0) return;
    const hot = this.phase === 'pot' && Math.abs(this.lean) <= this.good;
    ctx.fillStyle = '#6b5336'; ctx.fillRect(X - 3, y0 + 3, 1, 6); ctx.fillRect(X + 3, y0 + 3, 1, 6); ctx.fillRect(X, y0 + 3, 1, 4);
    for (let j = -5; j <= 5; j++) {
      const w = [2, 4, 5, 6, 6, 6, 6, 5, 5, 4, 2][j + 5];
      if (hot) { ctx.fillStyle = '#ffe66b'; ctx.fillRect(X - w - 1, Y + j - 1, w * 2 + 3, 3); }
    }
    for (let j = -5; j <= 5; j++) {
      const w = [3, 3, 5, 6, 6, 6, 6, 5, 5, 4, 2][j + 5];
      ctx.fillStyle = '#b5623c'; ctx.fillRect(X - w, Y + j, w * 2 + 1, 1);
      ctx.fillStyle = '#8a452a'; ctx.fillRect(X + w - 1, Y + j, 2, 1);
      ctx.fillStyle = '#d98a5c'; if (w > 3) ctx.fillRect(X - w + 1, Y + j, 1, 1);
    }
    ctx.fillStyle = '#fffdf4'; ctx.fillRect(X - 3, Y - 6, 7, 1);                                     // curd to the brim
    for (let i = -5; i <= 5; i++) { ctx.fillStyle = i & 1 ? '#f4f1e8' : '#f2c94c'; ctx.fillRect(X + i, Y - 1 + (i & 1), 1, 1); }
  }
  /** The gauge: a marker swinging past a yellow middle. */
  private gauge(ctx: Ctx) {
    if (this.phase !== 'hold' && this.phase !== 'pot' && this.phase !== 'climb') return;
    const X = CAM.ox, Y = this.ground + 40, on = this.phase !== 'climb', hot = on && Math.abs(this.lean) <= this.good, half = 44;
    ctx.fillStyle = '#3a2f26'; ctx.fillRect(X - half - 2, Y - 1, half * 2 + 5, 8);
    ctx.fillStyle = '#efe6d2'; ctx.fillRect(X - half - 1, Y, half * 2 + 3, 6);
    ctx.fillStyle = on ? '#f2b93a' : '#d9cba6'; ctx.fillRect(X - Math.round(this.good * half), Y, Math.round(this.good * half) * 2 + 1, 6);
    ctx.fillStyle = on ? '#ffe66b' : '#e6dab8'; ctx.fillRect(X - Math.round(FINE * half), Y, Math.round(FINE * half) * 2 + 1, 6);
    const m = Math.round(X + clamp(this.lean, -1, 1) * half);
    ctx.fillStyle = '#3a2f26'; ctx.fillRect(m - 2, Y - 4, 5, 13);
    ctx.fillStyle = hot ? '#ffffff' : '#d9463a'; ctx.fillRect(m - 1, Y - 3, 3, 11);
    if (on) drawText(ctx, hot ? 'NOW' : this.phase === 'pot' ? 'WAIT FOR THE POT' : 'WAIT TILL STEADY', X, Y + 13, hot ? '#ffe66b' : '#ffffff', { center: true, outline: '#3a2f26' });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.bg, 0, 0);
    // neighbours on the balconies, the one with the bucket at the front
    for (const left of [true, false]) {
      for (let i = 0; i < 4; i++) {
        const a = BAL[0] + 5 + i * 9, x = left ? WALL + 5 : a, y = left ? a : WALL + 5, throwing = i === 0 && this.bucket > 3.4 && this.thrower === (left ? 0 : 1) && this.tiers >= FIRST + 2;
        const look = i % 2 ? person(i * 5 + (left ? 2 : 9)) : sareeWoman(i + (left ? 0 : 3));
        drawPuppet(ctx, SX(x, y), SY(x, y, 28), left ? 1 : -1, look, throwing ? pose({ armF: 1.8, armB: 1.6, lean: 1 }) : pose({ armF: this.phase === 'broke' ? 2.8 : 0.4, armB: this.phase === 'broke' ? -2.8 : -0.2 }));
      }
      drawRail(ctx, left);
    }
    // bunting between the houses, low at the back
    for (const z of [70]) {
      wline(ctx, [WALL, -30, z], [-30, WALL, z], '#6b5336', 6);
      for (let i = 1; i < 12; i++) { const u = i / 12, X = Math.round(lerp(sx(WALL, -30), sx(-30, WALL), u)), Y = Math.round(sy(WALL, -30, z) + Math.sin(Math.PI * u) * 6); ctx.fillStyle = SAREES[i % SAREES.length]; ctx.fillRect(X - 1, Y + 1, 3, 2); ctx.fillRect(X, Y + 3, 1, 1); }
    }
    // the pyramid from the ground up, then whoever is waiting (they stand nearer)
    const on = this.men.filter((m) => m.up || this.phase === 'climb' && m.tier === this.built).sort((p, q) => p.tier - q.tier);
    const off = this.men.filter((m) => !on.includes(m)).sort((p, q) => p.wait - q.wait);
    this.drawPot(ctx);
    for (const m of on) this.drawMan(ctx, m);
    for (const m of off) this.drawMan(ctx, m);
    this.drummers(ctx);
    for (const b of this.bits) { ctx.fillStyle = b.col; ctx.fillRect(Math.round(CAM.ox + b.px), Math.round(this.ground - b.z), b.w, b.w); }
    this.gauge(ctx);

    drawText(ctx, `RS ${this.cash}`, HX(), 30, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, `${this.tiers} TIERS`, HX(), 44, '#5a5a5a', { center: true });
    for (let i = 0; i < TRIES; i++) {                                                                // attempts left
      const X = HX() - 12 + i * 9; ctx.fillStyle = i < this.tries ? '#b5623c' : '#d6d0c4';
      ctx.fillRect(X, 54, 6, 4); ctx.fillRect(X + 1, 52, 4, 1); ctx.fillRect(X + 1, 58, 4, 1);
    }
    drawMsg(ctx, this.msg, '#3a2a1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST RS ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }
  /** Two men with dhols at the front of the lane. */
  private drummers(ctx: Ctx) {
    for (const [x, y] of [[-6, 52], [52, -6]]) {
      const X = SX(x, y), Y = SY(x, y), f = x < y ? 1 : -1, hit = this.nod < 0.12;
      drawShadow(ctx, X, Y);
      drawPuppet(ctx, X, Y, f, { shirt: '#f4f1e8', shade: '#d4d0c4', pants: '#f1ede2', skin: SKIN[2], hat: '#d6336c', hair: '#1f1a17', kurta: true }, pose({ armF: hit ? 1.3 : 0.9, armB: 0.8 }));
      ctx.fillStyle = '#8a452a'; ctx.fillRect(X + (f > 0 ? 1 : -7), Y - 9, 7, 5);
      ctx.fillStyle = '#f0e2c0'; ctx.fillRect(X + (f > 0 ? 8 : -8), Y - 9, 1, 5); ctx.fillStyle = '#f2c94c'; ctx.fillRect(X + (f > 0 ? 4 : -4), Y - 9, 1, 5);
    }
  }

  status(): string {
    if (this.phase === 'over') return `prize ${this.cash}  ·  pots ${this.pots}  ·  best ${this.best}  ·  click to play again`;
    const s = `tier ${this.built} of ${this.tiers}  ·  pots ${this.pots}  ·  attempts ${this.tries}`;
    return `${s}  ·  ${this.phase === 'pot' ? 'click to break the pot when it is in the yellow' : 'click to send the next tier up when the marker is in the yellow'}`;
  }
}

export const dahiHandiGame: GameEntry = {
  id: 'dahihandi', label: 'Dahi Handi',
  modes: [{ id: 'play', label: 'Play', create: () => (setView(CAM), new DahiHandi()), focus: [130, 350] }],
};
