import type { Game, GameEntry } from '../../engine/types';
import { HX, setView, hash, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY } from '../../engine/isodraw';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { SKIN, SAREES, shade } from '../cricket/venue';
import { CAM, WALL, ROOF, FLOOR, BAL, buildScene, drawPot } from './scene';
import { folk, shadow, type Folk, type Act } from './people';

/**
 * Dahi handi. A pot of curd hangs across the lane and the govindas build a human
 * pyramid to reach it. The pyramid sways: click while the marker is in the
 * yellow, when it stands upright, and the next tier climbs on. At the top the
 * pot swings on its rope, and one more click in the yellow breaks it. A click at
 * the wrong moment, waiting too long, and the water thrown from the balconies
 * all make it sway more, until it falls. As in the real thing there are three
 * attempts. Each pot hangs one tier higher, from three tiers up to nine.
 * The pyramid is flat to the viewer, so it is worked out in screen pixels:
 * px across from its middle and z up from the ground. The lane is painted in
 * scene.ts and the people in people.ts.
 */
type Ctx = CanvasRenderingContext2D;
const FIRST = 3, LAST = 9, TRIES = 3;
const TIER = 14, WIDE = 10;                        // a man's shoulders above his feet, and the space he takes
const AT = -12, POLE = 14;                         // the pyramid stands at (AT, AT); the rope's poles are this far along the houses
const FINE = 0.1;                                  // this near upright (0) of a full lean (1) is perfect
const SLIP = 0.4, CLIMB = 0.95;
const POT_R = 9;
const TROUPE = 30, SPARE = 90;                     // everyone in the troupe; a tier number for those not climbing

const SHIRTS = ['#ffc629', '#ee5a2a'];             // every other tier in the other shirt, so the tiers can be counted
const govinda = (tier: number, i: number): Folk =>
  ({ kind: 'govinda', top: SHIRTS[tier % 2], low: '#f7f3e6', trim: tier % 2 ? '#ffc629' : '#d8347a', skin: SKIN[(i * 3 + tier) % 5], band: tier % 2 ? '#ffe27a' : '#e8452c' });
const KURTAS = ['#f7f3e6', '#7fb8a4', '#e6b04c', '#8fa6d8', '#d98a9a'];
const neighbour = (i: number): Folk => (i % 2
  ? { kind: 'kurta', top: KURTAS[i % 5], low: '#ece4d2', trim: shade(KURTAS[i % 5], 0.7), skin: SKIN[i * 2 % 5] }
  : { kind: 'saree', top: shade(SAREES[i % SAREES.length], 0.8), low: SAREES[i % SAREES.length], trim: '#ffd23f', skin: SKIN[i % 5] });
const DRUMMER: Folk = { kind: 'kurta', top: '#f7f3e6', low: '#ece4d2', trim: '#e8452c', skin: SKIN[2], band: '#d8347a' };
const DHOLS = [[-2, 42], [42, -2]];
// people watching from the front of the lane, with their backs to you
const WATCHING = [[-8, 79], [3, 76], [13, 72], [72, 13], [76, 3], [79, -8]];
interface Man { tier: number; k: number; look: Folk; px: number; z: number; wait: number; from: number; vx: number; vz: number; up: boolean }
interface Bit { px: number; z: number; vx: number; vz: number; t: number; life: number; col: string; w: number }
type Phase = 'enter' | 'hold' | 'climb' | 'pot' | 'broke' | 'fall' | 'over';

class DahiHandi implements Game {
  private s = buildScene();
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
  private get potZ() { return (this.tiers - 1) * TIER + 23 + POT_R; }
  private get potX() { return this.phase === 'pot' ? this.lean * 22 : Math.sin(this.now * 1.2) * 3; }
  private flash(text: string, color: string, z = this.potZ + 34) { this.msg = say(text, color, CAM.ox, Math.max(84, this.ground - z), 2); }
  private get ground() { return SY(AT, AT); }

  private newPot() {
    this.phase = 'enter'; this.t = 0; this.built = 1; this.strain = 0.05; this.ph = rand(0, 6);
    this.bucket = rand(3, 5);
    this.men = [];
    let side = 0;
    // the whole troupe turns out for every pot; those the pyramid does not need cheer it on
    const troupe = Array.from({ length: this.tiers }, (_, tier) => Array.from({ length: this.tiers - tier }, (_, k) => [tier, k])).flat();
    for (let k = troupe.length; k < TROUPE; k++) troupe.push([SPARE + k % 2, k]);
    for (const [tier, k] of troupe) {
      const n = tier ? side++ : 0, left = n % 2 ? 1 : -1, i = Math.floor(n / 2), row = i % 4, col = Math.floor(i / 4);
      // those still to climb crowd in from either side, not in neat lines
      const home = tier ? left * (this.tiers * WIDE / 2 + 11 + col * 9 + (row & 1) * 4 + hash(n, 3, 2) * 3) : (k - (this.tiers - 1) / 2) * WIDE;
      this.men.push({ tier, k, look: govinda(tier, k), px: home, z: 0, wait: tier ? 1 + row * 6 + Math.floor(hash(n, 5, 1) * 4) : 0, from: home, vx: 0, vz: 0, up: tier === 0 });
    }
  }
  /** His place in the pyramid. */
  private place(m: Man) { return (m.k - (this.tiers - m.tier - 1) / 2) * WIDE; }
  /** How far the lean carries somebody z above the ground. */
  private shear(z: number) { const l = this.phase === 'pot' || this.phase === 'broke' ? Math.sin(this.now * 2) * 0.12 : this.phase === 'enter' ? 0 : this.lean; return l * (z / 51) ** 1.25 * 11; }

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
    for (let i = 0; i < 110; i++) {
      const curd = i < 84;
      this.bits.push({ px: px + rand(-5, 5), z: this.potZ + rand(-4, 4), vx: rand(-30, 30), vz: rand(-10, curd ? 40 : 70), t: 0, life: rand(1, 1.9), col: curd ? (i % 4 ? '#fffdf4' : '#e9e4d2') : i % 2 ? '#b85a36' : '#d8794c', w: i % 3 ? 2 : curd ? 1 : 3 });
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
          m.vz -= 210 * dt; m.px += m.vx * dt; m.z += m.vz * dt;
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
    for (let i = 0; i < 40; i++) this.bits.push({ px: from * 90 + rand(-3, 3), z: 42 + rand(0, 4), vx: -from * rand(80, 120), vz: rand(48, 66), t: 0, life: rand(0.75, 1.05), col: i % 3 ? '#8fd0ee' : '#e6f7ff', w: i % 3 ? 1 : 2 });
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
    const inPile = m.up && !falling, top1 = m.tier === this.tiers - 1, seed = m.k * 3 + m.tier * 5;
    const px = m.px + (inPile || climbing && m.z > 0 ? this.shear(m.z) : 0);
    const hop = joy && !m.up ? Math.abs(Math.sin(this.now * 8 + seed)) * 4 : 0;
    const X = CAM.ox + px, Y = this.ground - m.z - hop + m.wait;
    if (m.z === 0) shadow(ctx, X, Y + hop);
    let act: Act = 'stand', n = 0;
    if (falling && m.z > 0) { act = 'fall'; n = this.now * 9 + seed; }
    else if (falling && m.up && m.tier) act = 'sit';
    else if (falling) act = 'reach';                                                             // hands up to catch them
    else if (climbing) { act = m.z > 0 ? 'climb' : 'run'; n = this.now * 11 + m.k; }
    else if (joy) { act = 'cheer'; n = this.now * 6 + seed; }
    else if (inPile) act = top1 ? 'reach' : m.tier < this.built - 1 ? 'hold' : 'stand';
    else if (seed % 3 === 0) { act = 'clap'; n = this.now * 4 + seed / 3; }
    else if (this.nod < 0.2 && seed % 3 === 1) act = 'cheer';
    folk(ctx, X, Y, m.look, act, n, climbing ? 'back' : 'front', m.px > 0);
  }
  private rope(ctx: Ctx) {
    const X = Math.round(CAM.ox + this.potX), Y = this.ground - this.potZ, y0 = Y - POT_R - 10, gone = this.phase === 'broke' || this.phase === 'over' && this.tries > 0;
    const xa = SX(WALL, POLE), xb = SX(POLE, WALL), foot = SY(WALL, POLE, 22);
    // bamboo poles on the house fronts carry the rope, and go up as the pots do
    for (const x of [xa, xb]) {
      ctx.fillStyle = '#6e4f28'; ctx.fillRect(x - 2, y0 - 5, 5, foot - y0 + 5); ctx.fillStyle = '#c99f55'; ctx.fillRect(x - 1, y0 - 4, 3, foot - y0 + 3); ctx.fillStyle = '#ecc983'; ctx.fillRect(x - 1, y0 - 4, 1, foot - y0 + 3);
      ctx.fillStyle = '#8a6532'; for (let y = y0 + 8; y < foot; y += 13) ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillStyle = '#e8452c'; ctx.fillRect(x + 2, y0 - 9, 8, 5); ctx.fillRect(x + 2, y0 - 8, 10, 2); ctx.fillStyle = '#6e4f28'; ctx.fillRect(x, y0 - 10, 1, 6);
    }
    // a thick rope of marigolds and mango leaves, dipping to where the pot hangs
    const dip = (x: number) => { const u = x < X ? (x - xa) / (X - xa) : (xb - x) / (xb - X); return Math.round(y0 + u * u * 5); };
    for (let x = xa + 2; x <= xb - 2; x++) {
      const y = dip(x), i = x - xa;
      ctx.fillStyle = i % 4 < 2 ? '#f7a823' : '#ffd23f'; ctx.fillRect(x, y - 1, 1, 3); ctx.fillStyle = '#d9781c'; ctx.fillRect(x, y + 2, 1, 1);
      if (i % 11 === 5 && Math.abs(x - X) > 12) { ctx.fillStyle = '#4f8f3c'; ctx.fillRect(x - 1, y + 2, 3, 4); ctx.fillRect(x, y + 6, 1, 2); ctx.fillStyle = '#3b6f2c'; ctx.fillRect(x + 1, y + 2, 1, 4); }
      else if (i % 11 === 0 && Math.abs(x - X) > 12) { ctx.fillStyle = '#f7a823'; ctx.fillRect(x, y + 2, 1, 7); ctx.fillStyle = '#e8452c'; ctx.fillRect(x - 1, y + 9, 3, 2); }
    }
    ctx.fillStyle = '#6b4a2a';
    for (let i = 0; i <= 5; i++) for (const s of [-1, 0, 1]) ctx.fillRect(X + Math.round(s * i), y0 + 5 + i, 1, 1);
    drawPot(ctx, X, Y, this.phase === 'pot' && Math.abs(this.lean) <= this.good, gone);
  }
  /** The gauge: a marker swinging past a yellow middle. */
  private gauge(ctx: Ctx) {
    if (this.phase !== 'hold' && this.phase !== 'pot' && this.phase !== 'climb') return;
    const X = CAM.ox, Y = 305, on = this.phase !== 'climb', hot = on && Math.abs(this.lean) <= this.good, half = 46;
    const bar = (x: number, y: number, w: number, h: number, col: string) => { ctx.fillStyle = col; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2); };
    bar(X - half - 5, Y - 4, half * 2 + 11, 15, '#3b2219'); bar(X - half - 4, Y - 3, half * 2 + 9, 13, '#8a4a2c'); bar(X - half - 2, Y - 1, half * 2 + 5, 9, '#3b2219');
    ctx.fillStyle = '#c98a5a'; ctx.fillRect(X - half - 3, Y - 3, half * 2 + 7, 1);
    const g = Math.round(this.good * half), f = Math.round(FINE * half);
    ctx.fillStyle = '#e9dcc0'; ctx.fillRect(X - half - 1, Y, half * 2 + 3, 7); ctx.fillStyle = '#d3c3a0'; ctx.fillRect(X - half - 1, Y + 5, half * 2 + 3, 2);
    ctx.fillStyle = on ? '#f7a823' : '#d9c79a'; ctx.fillRect(X - g, Y, g * 2 + 1, 7);
    ctx.fillStyle = on ? '#ffe66b' : '#e6dab8'; ctx.fillRect(X - f, Y, f * 2 + 1, 7);
    const m = Math.round(X + clamp(this.lean, -1, 1) * half);
    bar(m - 3, Y - 5, 7, 17, '#3b2219'); bar(m - 2, Y - 4, 5, 15, hot ? '#ffffff' : '#e8452c'); ctx.fillStyle = hot ? '#ffe66b' : '#ff8a6a'; ctx.fillRect(m - 1, Y - 3, 1, 13);
    if (on) drawText(ctx, hot ? 'NOW!' : this.phase === 'pot' ? 'WAIT FOR THE POT' : 'WAIT TILL STEADY', X, Y + 16, hot ? '#ffe66b' : '#ffffff', { center: true, outline: '#3b2219' });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.back, 0, 0);
    // neighbours on the terraces and balconies; the one with the bucket is at the inner end
    const joy = this.phase === 'broke', gasp = this.phase === 'fall';
    for (const left of [true, false]) {
      const at = (d: number, a: number): [number, number] => (left ? [d, a] : [a, d]), o = left ? 0 : 3;
      const act = (i: number): Act => (joy ? 'cheer' : gasp ? 'reach' : (i + o) % 3 === 0 ? 'clap' : 'stand');
      [-26, -14, 20, 47, 57].forEach((a, i) => { const [x, y] = at(WALL - 5, a + o); folk(ctx, SX(x, y), SY(x, y, ROOF), neighbour(i + o + 1), act(i), this.now * 4 + i); });
      for (let i = 0; i < 4; i++) {
        const [x, y] = at(WALL + 5, BAL[0] + 5 + i * 9), X = SX(x, y), Y = SY(x, y, FLOOR), bucket = i === 0 && this.tiers >= FIRST + 2, tip = bucket && this.bucket > 3.4 && this.thrower === (left ? 0 : 1);
        folk(ctx, X, Y, neighbour(i + o), tip ? 'throw' : act(i + 1), this.now * 4 + i, 'front', !left);
        if (bucket) { const f = left ? 1 : -1, bx = X + (tip ? 9 : 5) * f - 2, by = Y - (tip ? 17 : 14); ctx.fillStyle = '#2f5fa8'; ctx.fillRect(bx - 1, by, 7, 6); ctx.fillStyle = '#5a94e0'; ctx.fillRect(bx, by, 4, 5); ctx.fillStyle = '#d8f0ff'; ctx.fillRect(bx, by - 1, 5, 1); }
      }
    }
    ctx.drawImage(this.s.rails, 0, 0);
    // the pyramid from the top down, so that every man's head and hands are in front of the legs he holds;
    // then the climbers, then whoever is waiting (they stand nearer)
    const on = this.men.filter((m) => m.up || this.phase === 'climb' && m.tier === this.built).sort((p, q) => Number(p.up) === Number(q.up) ? q.tier - p.tier : p.up ? -1 : 1);
    const off = this.men.filter((m) => !on.includes(m)).sort((p, q) => p.wait - q.wait);
    this.rope(ctx);
    for (const m of on) this.drawMan(ctx, m);
    for (const m of off) this.drawMan(ctx, m);
    ctx.drawImage(this.s.front, 0, 0);
    this.drummers(ctx);
    for (const b of this.bits) { ctx.fillStyle = b.col; ctx.fillRect(Math.round(CAM.ox + b.px), Math.round(this.ground - b.z), b.w, b.w); }
    WATCHING.forEach(([x, y], i) => { const X = SX(x, y), Y = SY(x, y); shadow(ctx, X, Y); folk(ctx, X, Y, neighbour(i + 4), joy ? 'cheer' : i % 3 === 1 ? 'clap' : 'stand', this.now * 5 + i, 'back'); });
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
    DHOLS.forEach(([x, y], i) => {
      const hit = this.nod < 0.12, X = SX(x, y), Y = SY(x, y) - (hit ? 1 : 0);
      shadow(ctx, X, SY(x, y));
      folk(ctx, X, Y, DRUMMER, 'drum', hit ? 1 : i, 'front', i > 0);
      // the dhol, slung across the belly: skins at the ends, rope lacing between
      ctx.fillStyle = '#3b2219'; ctx.fillRect(X - 7, Y - 12, 15, 9); ctx.fillStyle = '#c8352a'; ctx.fillRect(X - 5, Y - 11, 11, 7); ctx.fillStyle = '#8f241d'; ctx.fillRect(X - 5, Y - 6, 11, 2);
      ctx.fillStyle = '#f4e6cb'; ctx.fillRect(X - 6, Y - 11, 2, 7); ctx.fillRect(X + 5, Y - 11, 2, 7);
      ctx.fillStyle = '#ffd23f'; for (let k = -3; k <= 3; k++) ctx.fillRect(X + k, Y - 11 + (Math.abs(k) % 2 ? 1 : 4), 1, 2);
    });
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
