import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, wline } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { makeTree } from '../cricket/ground';
import { Gallery, ROPE_X, ROPE_Y, ropePosts } from './gallery';

/**
 * Mini putting: six holes on one sloping green. First click stops the sweeping
 * aim line, the second stops the power dot, which shows where the ball would
 * stop on flat ground. The chevrons show which way the green runs, so aim
 * above the hole and let it break in. Par is 2 a hole; lowest total wins.
 * World x runs down-right, y down-left, z up.
 */
type Ctx = CanvasRenderingContext2D;
interface Hole { b: [number, number]; h: [number, number]; s: [number, number] }
const HOLES: Hole[] = [
  { b: [40, 10], h: [-30, -5], s: [0, 0] },
  { b: [50, -20], h: [-20, 15], s: [0, 8] },
  { b: [-45, 15], h: [35, -10], s: [-6, 0] },
  { b: [20, 25], h: [-40, -20], s: [5, -5] },
  { b: [-10, -28], h: [30, 25], s: [0, -9] },
  { b: [55, 0], h: [-50, 5], s: [7, 4] },
];
const PAR = 2, MAX_STROKES = 6;
const MU = 40;                   // rolling friction on the green, units/s²
const CUP = 1.7, CUP_SPEED = 48;
const MAX_D = 120;
const BUNKER: [number, number, number] = [6, 46, 9];
const ISLAND = slab(82, 62);
const BANK = slab(91, 71), LAND: typeof ISLAND = (x, y, px, py) => BANK(x + 8, y + 8, px, py);   // the island also has a strip of rough along the two far sides, for the crowd
const inside = (x: number, y: number) => ISLAND(x, y, Math.round(sx(x, y)), Math.round(sy(x, y))) <= 0.97;
const fringe = (x: number, y: number) => ISLAND(x, y, Math.round(sx(x, y)), Math.round(sy(x, y))) > 0.86;
const inBunker = (x: number, y: number) => Math.hypot((x - BUNKER[0]) / 1.4, y - BUNKER[1]) < BUNKER[2];
const TREES: [number, number, number, number][] = [[-70, -50, 0.7, 5], [78, 48, 0.5, 14], [-86, 45, 0.45, 23]];

const GREEN = ['#a6d36a', '#98c95e', '#8bbd53', '#7eb04a'];
function greenColor(x: number, y: number, px: number, py: number): string {
  const v = ISLAND(x, y, px, py), h = hash(px, py, 3), n = vnoise(px * 0.07, py * 0.07, 2);
  if (inBunker(x, y)) return h < 0.15 ? '#dcc58e' : n > 0.6 ? '#ead8a4' : '#e4cf98';
  if (Math.hypot((x - BUNKER[0]) / 1.4, y - BUNKER[1]) < BUNKER[2] + 1) return '#c9b27c';
  if (v > 0.86) return grass(px, py);                                       // fringe and rough
  let i = (Math.floor((x + y) / 12) & 1) ? 1 : 2;                             // mowing stripes
  if (n > 0.66) i--; else if (n < 0.3) i++;
  if (h < 0.05) i++;
  return GREEN[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  return (cached = { bg: paintIsland(LAND, greenColor), trees: TREES.map(([, , s, seed]) => makeTree(s, seed)) });
}

type Phase = 'aim' | 'power' | 'roll' | 'holed' | 'over';
const LOOK: Look = { shirt: '#f4f1e8', shade: '#d4d0c4', pants: '#34466e', skin: '#e0ac7e', hat: '#d9463a', hair: '#3a2a20' };

class Golf implements Game {
  private s = buildScene();
  private hole = 0; private strokes = 0; private total = 0;
  private cards: number[] = [];
  private ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0 };
  private last: [number, number] = [0, 0];
  private phase: Phase = 'aim';
  private t = 0; private now = 0; private swing = 9;
  private aim = 0; private dist = 0;
  private best = Number(localStorage.getItem('pg.golf.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private crowd = new Gallery();
  private auto = new URLSearchParams(location.search).has('auto');
  private groanAt = -9;                  // when the crowd last groaned, so it does not groan twice
  private autoAim = 0; private autoPow = 0;

  constructor() { this.startHole(0); }

  private get H() { return HOLES[this.hole]; }
  private startHole(i: number) {
    this.hole = i; this.strokes = 0;
    const [bx, by] = HOLES[i].b;
    this.ball = { x: bx, y: by, z: 0, vx: 0, vy: 0 };
    this.ready();
  }
  private ready() {
    this.phase = 'aim'; this.t = rand(0, 2);
    // the computer reads the break a little: aim up the slope, by a varying amount
    const [hx, hy] = this.H.h, [s0, s1] = this.H.s, d = Math.hypot(hx - this.ball.x, hy - this.ball.y);
    const tx = hx - s0 * d * rand(0.008, 0.02), ty = hy - s1 * d * rand(0.008, 0.02);
    const off = Math.atan2(ty - this.ball.y, tx - this.ball.x) - this.direct();
    this.autoAim = clamp(Math.atan2(Math.sin(off), Math.cos(off)), -0.7, 0.7);     // the short way round, and within the sweep
    this.autoPow = clamp(d + rand(-4, 10), 7, MAX_D - 1);
  }
  /** Angle straight at the hole. */
  private direct() { const [hx, hy] = this.H.h; return Math.atan2(hy - this.ball.y, hx - this.ball.x); }
  private sweep(t: number) { return Math.sin(t * 1.6) * 0.75; }
  private powerAt(t: number) { return 6 + (1 - Math.cos(t * 2.4)) / 2 * (MAX_D - 6); }
  private flash(text: string, color: string, x: number, y: number, scale = 2) { this.msg = say(text, color, sx(x, y), sy(x, y) - 22, scale); }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.total = 0; this.cards = []; this.newBest = false; this.startHole(0); }
      return;
    }
    if (this.phase === 'aim') { this.aim = this.direct() + this.sweep(this.t); this.phase = 'power'; this.t = 0; sfx.blip(); return; }
    if (this.phase === 'power' && this.t > 0.1) {
      this.dist = this.powerAt(this.t);
      const v = Math.sqrt(2 * MU * this.dist), b = this.ball;
      b.vx = Math.cos(this.aim) * v; b.vy = Math.sin(this.aim) * v;
      this.last = [b.x, b.y]; this.strokes++; this.swing = 0;
      this.phase = 'roll'; this.t = 0; sfx.tap(0.6 + 0.6 * this.dist / MAX_D);
    }
  }

  private groan() { sfx.groan(); this.crowd.react('oh'); this.groanAt = this.now; }

  private endHole(holed: boolean) {
    const n = this.strokes, d = n - PAR;
    this.cards.push(n); this.total += n;
    const name = n === 1 ? 'HOLE IN ONE!' : d <= -1 ? 'BIRDIE!' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : !holed ? 'PICKED UP' : `+${d}`;
    this.flash(name, d < 0 ? '#ffe66b' : '#ffffff', this.H.h[0], this.H.h[1], d < 0 ? 2 : 1);
    if (n === 1) { sfx.cheer(true); this.crowd.react('cheer'); }
    else if (d < 0) { sfx.clap(); sfx.cheer(); this.crowd.react('cheer'); }
    else if (d === 0) { sfx.applause(); this.crowd.react('clap'); }
    else if (holed) { sfx.applause(0.5); this.crowd.react('clap', 0.5); }
    else if (this.now - this.groanAt > 1.2) this.groan();
    this.phase = 'holed'; this.t = 0;
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.swing += dt;
    this.msg = tickMsg(this.msg, dt, 1.5);
    this.crowd.update(dt);
    const b = this.ball, [hx, hy] = this.H.h, [s0, s1] = this.H.s;
    switch (this.phase) {
      case 'aim':
        if (this.auto && Math.abs(this.sweep(this.t) - this.autoAim) < 0.03 && this.t > 0.6) this.onClick();
        break;
      case 'power':
        if (this.auto && Math.abs(this.powerAt(this.t) - this.autoPow) < 2.5 && this.t > 0.3) this.onClick();
        break;
      case 'roll': {
        // sub-steps so a fast ball cannot skip the cup
        for (let k = 0; k < 4 && this.phase === 'roll'; k++) {
          const h = dt / 4, sp = Math.hypot(b.vx, b.vy);
          const mu = MU * (inBunker(b.x, b.y) ? 5 : fringe(b.x, b.y) ? 3 : 1);
          if (sp > 0) { const dec = Math.min(sp, mu * h); b.vx -= (b.vx / sp) * dec; b.vy -= (b.vy / sp) * dec; }
          if (!inBunker(b.x, b.y)) { b.vx += s0 * h; b.vy += s1 * h; }
          b.x += b.vx * h; b.y += b.vy * h;
          const dc = Math.hypot(b.x - hx, b.y - hy), sp2 = Math.hypot(b.vx, b.vy);
          if (dc < CUP) {
            if (sp2 < CUP_SPEED) { b.x = hx; b.y = hy; b.z = -2; b.vx = b.vy = 0; sfx.cup(); this.endHole(true); break; }
            // too fast: it lips out, kicked sideways
            const nx = (b.x - hx) / dc, ny = (b.y - hy) / dc, dot = b.vx * nx + b.vy * ny;
            b.vx = (b.vx - 1.4 * dot * nx) * 0.7; b.vy = (b.vy - 1.4 * dot * ny) * 0.7;
            b.x = hx + nx * (CUP + 0.1); b.y = hy + ny * (CUP + 0.1);
            sfx.tap(0.7); this.groan(); this.flash('LIPPED OUT', '#ffffff', hx, hy, 1);
          }
          if (!inside(b.x, b.y)) {                                   // rolled off the island
            b.vx = b.vy = 0; this.strokes = Math.min(MAX_STROKES, this.strokes + 1);
            this.flash('OUT OF BOUNDS +1', '#ffffff', b.x, b.y, 1); sfx.thud(); this.groan();
            [b.x, b.y] = this.last; this.settle(); break;
          }
          // it stops once slow, if the slope is gentle enough to hold it
          if (Math.hypot(b.vx, b.vy) < 2.5 && Math.hypot(s0, s1) < mu * 0.4) { b.vx = b.vy = 0; this.settle(); break; }
        }
        break;
      }
      case 'holed':
        if (this.t > 1.6) {
          if (this.hole + 1 >= HOLES.length) this.finish();
          else this.startHole(this.hole + 1);
        }
        break;
      case 'over':
        if (this.auto && this.t > 3) this.onClick();
        break;
    }
  }

  private settle() {
    if (this.phase !== 'roll') return;
    if (this.strokes >= MAX_STROKES) { this.endHole(false); return; }
    this.ready();
  }

  private finish() {
    this.phase = 'over'; this.t = 0;
    this.newBest = !this.best || this.total < this.best;
    if (this.newBest) { this.best = this.total; localStorage.setItem('pg.golf.best', String(this.best)); }
    sfx.jingle(this.total <= PAR * HOLES.length); this.crowd.react(this.total <= PAR * HOLES.length ? 'cheer' : 'clap');
  }

  // ---- drawing ---------------------------------------------------------------
  private chevrons(ctx: Ctx) {
    const [s0, s1] = this.H.s, m = Math.hypot(s0, s1);
    if (m < 0.1) return;
    const ux = s0 / m, uy = s1 / m, drift = (this.now * 6) % 12;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let gx = -72; gx <= 72; gx += 24) for (let gy = -52; gy <= 52; gy += 24) {
      const x = gx + ux * drift, y = gy + uy * drift;
      if (!inside(x, y) || fringe(x, y) || inBunker(x, y)) continue;
      // a small V pointing downhill
      for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
        const px = x - ux * k + -uy * side * k * 0.8, py = y - uy * k + ux * side * k * 0.8;
        ctx.fillRect(SX(px, py), SY(px, py), 1, 1);
      }
    }
  }
  private cupAndFlag(ctx: Ctx) {
    const [hx, hy] = this.H.h, X = SX(hx, hy), Y = SY(hx, hy);
    ctx.fillStyle = '#2c3a1e'; ctx.fillRect(X - 2, Y - 1, 5, 2); ctx.fillRect(X - 1, Y - 2, 3, 4);
    if (this.phase === 'holed' || this.phase === 'over') return;     // the pin comes out once it drops
    ctx.fillStyle = '#e8e2d0'; ctx.fillRect(X, Y - 24, 1, 24);
    const wave = Math.floor(this.now * 4) % 2;
    ctx.fillStyle = '#d9463a';
    for (let i = 0; i < 5; i++) ctx.fillRect(X + 1 + i, Y - 24 + (i > 2 ? wave : 0), 1, 4 - (i > 3 ? 1 : 0));
  }
  private guide(ctx: Ctx) {
    const b = this.ball, ang = this.phase === 'aim' ? this.direct() + this.sweep(this.t) : this.aim;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const len = this.phase === 'aim' ? 34 : MAX_D;
    for (let d = 4; d < len; d += 3) {
      const x = b.x + ux * d, y = b.y + uy * d;
      ctx.fillStyle = this.phase === 'aim' ? `rgba(255,255,255,${0.95 - d / len * 0.7})` : 'rgba(255,255,255,0.45)';
      ctx.fillRect(SX(x, y), SY(x, y), 1, 1);
    }
    if (this.phase === 'power') {
      const d = this.powerAt(this.t), x = b.x + ux * d, y = b.y + uy * d, X = SX(x, y), Y = SY(x, y);
      ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 2, Y - 2, 5, 5);
      ctx.fillStyle = '#ffe66b'; ctx.fillRect(X - 1, Y - 1, 3, 3);
    }
  }
  private golfer(ctx: Ctx) {
    const b = this.ball, ang = this.phase === 'roll' || this.phase === 'holed' ? this.aim : this.phase === 'aim' ? this.direct() + this.sweep(this.t) : this.aim;
    // stand to the side of the ball, facing along the putt
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const gx = (this.phase === 'roll' || this.phase === 'holed' ? this.last[0] : b.x) - uy * 4 - ux * 1.5;
    const gy = (this.phase === 'roll' || this.phase === 'holed' ? this.last[1] : b.y) + ux * 4 - uy * 1.5;
    const f: 1 | -1 = sx(ux, uy) - sx(0, 0) >= 0 ? 1 : -1;
    const k = clamp(this.swing / 0.25, 0, 1);
    const club = this.phase === 'power' ? -0.25 - (1 - Math.cos(this.t * 2.4)) * 0.25 : this.swing < 0.6 ? lerp(-0.5, 0.6, k) : 0.05;
    drawShadow(ctx, SX(gx, gy), SY(gx, gy));
    drawPuppet(ctx, SX(gx, gy), SY(gx, gy), f, LOOK, pose({ crouch: 1, lean: 2, armF: 0.35 + club * 0.5, armB: -0.1, bat: club, thin: true }));
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    this.chevrons(ctx);
    if (this.phase === 'aim' || this.phase === 'power') this.guide(ctx);
    const b = this.ball, [hx, hy] = this.H.h;
    // the crowd is along the far sides, so it is behind everything on the green
    this.crowd.draw(ctx, SX(b.x, b.y), this.phase === 'aim' || this.phase === 'power');
    ropePosts().forEach(([x, y], i, all) => {
      ctx.fillStyle = '#e8e2d0'; ctx.fillRect(SX(x, y), SY(x, y, 7), 1, 7); ctx.fillStyle = '#d9463a'; ctx.fillRect(SX(x, y), SY(x, y, 7), 1, 1);
      const n = all[i + 1]; if (n && (n[0] === ROPE_X || n[1] === ROPE_Y)) wline(ctx, [x, y, 6], [n[0], n[1], 6], '#f4f1e8', 1.5);
    });
    const list: { key: number; draw: () => void }[] = [];
    TREES.forEach(([x, y], i) => list.push({ key: depth(x, y), draw: () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); } }));
    list.push({ key: depth(hx, hy), draw: () => this.cupAndFlag(ctx) });
    if (b.z >= 0) list.push({ key: depth(b.x, b.y) + 0.1, draw: () => {
      const X = SX(b.x, b.y), Y = SY(b.x, b.y);
      ctx.fillStyle = 'rgba(30,50,20,0.35)'; ctx.fillRect(X, Y + 1, 2, 1);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(X - 1, Y - 1, 2, 2); ctx.fillStyle = '#d9d6cc'; ctx.fillRect(X, Y, 1, 1);
    } });
    if (this.phase !== 'over') {
      const gx = this.phase === 'roll' || this.phase === 'holed' ? this.last : [b.x, b.y];
      list.push({ key: depth(gx[0], gx[1]) + 0.05, draw: () => this.golfer(ctx) });
    }
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    const toPar = this.total + this.strokes - PAR * (this.cards.length + (this.phase === 'holed' || this.phase === 'over' ? 0 : 1));
    const parTxt = this.phase === 'holed' || this.phase === 'over' ? this.total - PAR * this.cards.length : toPar;
    drawText(ctx, this.phase === 'over' ? `${this.total}` : `HOLE ${this.hole + 1}`, HX(), 34, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, this.phase === 'over' ? `${parTxt > 0 ? '+' : ''}${parTxt === 0 ? 'EVEN' : parTxt} PAR` : `PAR ${PAR}  STROKE ${this.strokes + (this.phase === 'aim' || this.phase === 'power' ? 1 : 0)}`, HX(), 50, '#5a5a5a', { center: true });
    drawMsg(ctx, this.msg);
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const played = this.total - PAR * this.cards.length;
    const sc = `hole ${this.hole + 1}/${HOLES.length}  ·  ${played > 0 ? '+' : ''}${played === 0 ? 'even' : played} par`;
    if (this.phase === 'over') return `${this.total} strokes  ·  best ${this.best}  ·  click to play again`;
    if (this.phase === 'aim') return `${sc}  ·  click to set the line`;
    if (this.phase === 'power') return `${sc}  ·  click when the dot is where it should stop`;
    return `${sc}  ·  best ${this.best || '-'}`;
  }
}

export const golfGame: GameEntry = {
  id: 'golf', label: 'Mini Golf',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Golf()), focus: [120, 360] }],
};
