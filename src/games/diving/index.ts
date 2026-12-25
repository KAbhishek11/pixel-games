import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp } from '../../engine/iso';
import { SX, SY, box, top, wallX, wallY } from '../../engine/isodraw';
import { drawPuppet, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { person } from '../cricket/venue';

/**
 * Platform diving. Two clicks: take off (you tuck and spin), then open out
 * (you nearly stop spinning). The dial beside you shows which way you would
 * go in if you opened now; open while it is green to go in head first. Wait
 * for a later green and you fit in more turns, worth more. Three judges mark
 * each entry. Five dives.
 * World x runs from the tower out over the pool, y across, z up.
 */
type Ctx = CanvasRenderingContext2D;
const TOWER_X = -44, PLAT_Z = 64, LIP = -34;            // the platform's front edge
const POOL = { x0: -40, x1: 44, y0: -30, y1: 30 };
const GRAV = 120;
const TUCK_SPIN = 1.8, OPEN_SPIN = 0.35;                // turns a second
const GOOD = 0.1, OK = 0.2;                             // entry error, in turns, for a green and a yellow dial
const DIVES = 5;

const TILE = ['#e9eef0', '#dfe6e9'];
const WATER = ['#4fb3d9', '#46a8cf', '#3e9cc4', '#5bbde2'];
function deckColor(x: number, y: number, px: number, py: number): string {
  const inPool = x >= POOL.x0 && x < POOL.x1 && y >= POOL.y0 && y < POOL.y1;
  const h = hash(px, py, 3);
  if (inPool) {
    const n = vnoise(px * 0.08 + py * 0.02, py * 0.12, 4);
    const lane = Math.abs(((y - POOL.y0) % 15) - 7.5) < 0.5 && x > POOL.x0 + 3 && x < POOL.x1 - 3;
    if (lane) return '#2a6a9a';                                   // the lane lines on the floor
    return WATER[n > 0.7 ? 3 : n > 0.5 ? 0 : n > 0.3 ? 1 : 2];
  }
  if (x >= POOL.x0 - 1.5 && x < POOL.x1 + 1.5 && y >= POOL.y0 - 1.5 && y < POOL.y1 + 1.5) return '#c9d3d8';   // coping
  const t = ((Math.floor(x / 4) + Math.floor(y / 4)) & 1);
  return h < 0.04 ? '#d4dcdf' : TILE[t];
}

interface Scene { bg: HTMLCanvasElement }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  const bg = paintIsland(slab(70, 50, 0.4, 8), deckColor, (d, h) => (d <= 1 ? '#b9c4c9' : h < 0.5 ? '#8f9aa0' : '#848f95'), false);
  const g = bg.getContext('2d')!;
  // the pool walls show inside the near edges
  wallX(g, POOL.y0, POOL.x0, POOL.x1, -2, 0, '#2f7fa8');
  wallY(g, POOL.x0, POOL.y0, POOL.y1, -2, 0, '#2a759c');
  // the tower: a concrete column and the platform
  box(g, TOWER_X - 8, TOWER_X, -6, 6, 0, PLAT_Z, '#c9cfd2', (x, z) => (z % 16 === 0 ? '#a9b0b4' : '#b9c0c4'), (y, z) => (z % 16 === 0 ? '#9aa2a6' : '#a9b0b4'));
  box(g, TOWER_X - 8, LIP, -6, 6, PLAT_Z - 2, PLAT_Z, '#dfe4e6', '#a9b0b4', '#9aa2a6');
  top(g, TOWER_X - 8, LIP, -6, 6, PLAT_Z, (x) => (x === LIP - 1 ? '#f4f1e8' : '#3a7bd5'));
  // a ladder up the back
  for (let z = 2; z < PLAT_Z; z += 4) wallY(g, TOWER_X - 8.2, -2, 2, z, z + 1, '#7d868b');
  // the judges' table along the far side
  box(g, -20, 20, -44, -40, 0, 5, '#3a62b0', '#2c4a86', '#22305a');
  return (cached = { bg });
}

interface Judge { x: number; y: number; look: Look; card: number }
type Phase = 'stand' | 'air' | 'enter' | 'mark' | 'over';
const DIVER: Look = { shirt: '#d9463a', shade: '#a8322a', pants: '#d9463a', skin: '#c98f62', hat: '#1f1a17', hair: '#1f1a17', shorts: true };

class Diving implements Game {
  private s = buildScene();
  private phase: Phase = 'stand';
  private t = 0; private now = 0;
  private x = LIP - 4; private z = PLAT_Z; private vx = 0; private vz = 0;
  private rot = 0;                    // turns so far (0 = upright)
  private spin = 0;                   // turns a second right now
  private stage: 1 | 2 = 1;           // 1 tucked and spinning, 2 opened out
  private dive = 0; private total = 0; private marks: number[] = [];
  private lastDD = 0; private lastAward = 0;
  private judges: Judge[] = [];
  private splash: { x: number; y: number; z: number; vx: number; vy: number; vz: number }[] = [];
  private ripple = -1; private rippleX = 0;
  private crowd: { x: number; y: number; look: Look; hop: number }[] = [];
  private best = Number(localStorage.getItem('pg.diving.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoMin = 1;

  constructor() {
    this.judges = [-12, 0, 12].map((x, i) => ({ x, y: -46, look: person(i * 4 + 1), card: -1 }));
    for (let i = 0; i < 8; i++) this.crowd.push({ x: -54 + i * 13 + rand(-2, 2), y: 42 + rand(0, 4), look: person(i * 3 + 7, { cap: i % 3 === 0 }), hop: 9 });
    this.pickAuto();
  }
  /** The computer waits for a green after this many turns. */
  private pickAuto() { this.autoMin = [0.4, 1, 1.4, 1.4][Math.floor(Math.random() * 4)]; }

  /** Turns at the water if he opened out right now. */
  private predicted() {
    const tau = (this.vz + Math.sqrt(this.vz * this.vz + 2 * GRAV * Math.max(0, this.z))) / GRAV;
    return this.rot + OPEN_SPIN * tau;
  }
  /** 0 = straight down, head first; 0.5 = feet first. */
  private static entryErr(rot: number) { const off = ((rot - 0.5) % 1 + 1) % 1; return Math.min(off, 1 - off); }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.dive = 0; this.total = 0; this.marks = []; this.newBest = false; this.reset(); }
      return;
    }
    if (this.phase === 'stand' && this.t > 0.4) {
      this.phase = 'air'; this.t = 0; this.stage = 1;
      this.vx = 9; this.vz = 46; this.spin = TUCK_SPIN; sfx.whoosh();
      return;
    }
    if (this.phase !== 'air') return;
    if (this.stage === 1) { this.stage = 2; this.spin = OPEN_SPIN; sfx.whoosh(); }
  }

  private reset() {
    this.phase = 'stand'; this.t = 0;
    this.x = LIP - 4; this.z = PLAT_Z; this.vx = this.vz = 0; this.rot = 0; this.spin = 0; this.stage = 1;
    for (const j of this.judges) j.card = -1;
    this.pickAuto();
  }

  /** In the water: how clean was it? */
  private enter() {
    this.phase = 'enter'; this.t = 0;
    // head first and straight down is half a turn past a whole number
    const err = Diving.entryErr(this.rot);   // 0 perfect .. 0.5 feet first
    const turns = Math.floor(this.rot + 0.25 - 0.5) + 0.5;
    const opened = this.stage === 2;
    let q = 10 - err * 30 - (opened ? 0 : 2.5);
    q = clamp(q, 0, 10);
    this.lastDD = Math.max(1, Math.round((1 + turns * 0.55) * 10) / 10);
    for (const j of this.judges) j.card = clamp(Math.round((q + rand(-0.8, 0.8)) * 2) / 2, 0, 10);
    const sum = this.judges.reduce((a, j) => a + j.card, 0);
    this.lastAward = Math.round(sum * this.lastDD * 10) / 10;
    this.total = Math.round((this.total + this.lastAward) * 10) / 10;
    this.marks.push(this.lastAward);
    const big = err > 0.18;
    sfx.splash(big);
    this.ripple = 0; this.rippleX = this.x;
    const n = big ? 34 : err > 0.08 ? 16 : 6;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(4, big ? 22 : 10);
      this.splash.push({ x: this.x, y: 0, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(big ? 30 : 15, big ? 60 : 35) });
    }
    const call = err < 0.04 ? 'RIP ENTRY!' : err < 0.1 ? 'CLEAN' : err < 0.2 ? 'SPLASHY' : err < 0.35 ? 'OUCH' : 'BELLY FLOP!';
    this.msg = say(`${turns} TURNS  ${call}`, err < 0.1 ? '#ffe66b' : '#ffffff', sx(this.x, 0), sy(this.x, 0) - 30, 1);
    if (err < 0.1) { if (err < 0.04) sfx.cheer(true); else sfx.clap(); for (const c of this.crowd) c.hop = 0; }
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    this.msg = tickMsg(this.msg, dt, 1.6);
    for (const c of this.crowd) c.hop = Math.min(9, c.hop + dt);
    if (this.ripple >= 0) { this.ripple += dt; if (this.ripple > 1.6) this.ripple = -1; }
    for (const p of this.splash) { p.vz -= GRAV * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
    this.splash = this.splash.filter((p) => p.z > -1);

    switch (this.phase) {
      case 'stand':
        if (this.auto && this.t > 1) this.onClick();
        break;
      case 'air':
        this.vz -= GRAV * dt; this.x += this.vx * dt; this.z += this.vz * dt; this.rot += this.spin * dt;
        if (this.auto && this.stage === 1 && this.rot > this.autoMin && Diving.entryErr(this.predicted()) < 0.05) this.onClick();
        if (this.z <= 0) { this.z = 0; this.enter(); }
        break;
      case 'enter':
        this.z = Math.max(-12, this.z - dt * 40);
        if (this.t > 0.9) { this.phase = 'mark'; this.t = 0; }
        break;
      case 'mark':
        if (this.t > 2) {
          this.dive++;
          if (this.dive >= DIVES) {
            this.phase = 'over'; this.t = 0;
            this.newBest = this.total > this.best;
            if (this.newBest) { this.best = this.total; localStorage.setItem('pg.diving.best', String(this.best)); }
            sfx.jingle(this.total > 250);
          } else this.reset();
        }
        break;
      case 'over':
        if (this.auto && this.t > 3) this.onClick();
        break;
    }
  }

  // ---- drawing ---------------------------------------------------------------
  private diver(ctx: Ctx) {
    if (this.phase === 'enter' && this.t > 0.15 || this.phase === 'mark' || this.phase === 'over') return;
    const X = SX(this.x, 0), Y = SY(this.x, 0, this.z);
    let p: Pose;
    if (this.phase === 'stand') p = this.t < 0.4 ? pose() : pose({ armF: 2.9, armB: 2.9 });
    else if (this.stage === 1) p = pose({ crouch: 4, lean: 2, armF: 1.4, armB: 1.4 });      // tight tuck
    else p = pose({ armF: 3.1, armB: 3.1 });                                                  // long and straight, arms over the head
    if (this.phase === 'stand') { drawPuppet(ctx, X, Y, 1, DIVER, p); return; }
    // spin about the middle of the body
    ctx.save();
    ctx.translate(X, Y - 8);
    ctx.rotate(this.rot * Math.PI * 2);
    drawPuppet(ctx, 0, 8, 1, DIVER, p);
    ctx.restore();
  }
  /** Beside the diver: which way he would enter if he opened now. Green means head first. */
  private dial(ctx: Ctx) {
    if (this.phase !== 'air' || this.stage !== 1) return;
    const X = SX(this.x, 0) + 22, Y = SY(this.x, 0, this.z) - 10, r = 9;
    const pred = this.predicted(), err = Diving.entryErr(pred);
    const col = err < GOOD ? '#5ad16a' : err < OK ? '#ffe66b' : '#ffffff';
    ctx.fillStyle = 'rgba(20,40,50,0.65)'; ctx.fillRect(X - r - 2, Y - r - 2, 2 * r + 5, 2 * r + 5);
    // the target: a green wedge at the bottom, head down
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, near = Math.min(Math.abs(a - Math.PI), 2 * Math.PI - Math.abs(a - Math.PI)) / (Math.PI * 2);
      ctx.fillStyle = near < GOOD ? '#3fa84f' : near < OK ? '#c9a62a' : '#6a7a84';
      ctx.fillRect(Math.round(X + Math.sin(a) * r), Math.round(Y - Math.cos(a) * r), 1, 1);
    }
    // the needle: where his head would point at the water
    const a = pred * Math.PI * 2;
    for (let k = 0; k <= r - 2; k++) { ctx.fillStyle = col; ctx.fillRect(Math.round(X + Math.sin(a) * k), Math.round(Y - Math.cos(a) * k), 1, 1); }
    ctx.fillStyle = col; ctx.fillRect(Math.round(X + Math.sin(a) * (r - 2)) - 1, Math.round(Y - Math.cos(a) * (r - 2)) - 1, 3, 3);
    if (err < GOOD) drawText(ctx, 'OPEN!', X, Y + r + 4, '#5ad16a', { center: true, outline: '#14323c' });
  }

  private water(ctx: Ctx) {
    if (this.ripple >= 0) {
      const r = 2 + this.ripple * 14, a = 1 - this.ripple / 1.6;
      ctx.fillStyle = `rgba(255,255,255,${0.7 * a})`;
      for (let i = 0; i < 40; i++) {
        const ang = (i / 40) * Math.PI * 2, x = this.rippleX + Math.cos(ang) * r, y = Math.sin(ang) * r;
        if (x > POOL.x0 && x < POOL.x1 && Math.abs(y) < POOL.y1) ctx.fillRect(SX(x, y), SY(x, y), 1, 1);
      }
    }
    // glints that drift on the surface
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 14; i++) {
      const x = POOL.x0 + 4 + ((hash(i, 1, 5) * 80 + this.now * 3) % 76), y = POOL.y0 + 3 + hash(i, 2, 5) * 54;
      if (Math.floor(this.now * 2 + i) % 3) ctx.fillRect(SX(x, y), SY(x, y), 2, 1);
    }
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    this.water(ctx);
    const list: { key: number; draw: () => void }[] = [];
    for (const j of this.judges) list.push({ key: depth(j.x, j.y), draw: () => {
      const X = SX(j.x, j.y), Y = SY(j.x, j.y);
      drawPuppet(ctx, X, Y, -1, j.look, j.card >= 0 && this.phase !== 'stand' ? pose({ armF: 2.9, crouch: 1 }) : pose({ crouch: 1, armF: 1.4, armB: -0.3 }));
    } });
    for (const c of this.crowd) list.push({ key: depth(c.x, c.y), draw: () => {
      const lift = c.hop < 0.5 ? Math.round(Math.abs(Math.sin(c.hop * 13)) * 3) : 0;
      drawPuppet(ctx, SX(c.x, c.y), SY(c.x, c.y) - lift, 1, c.look, c.hop < 0.6 ? pose({ armF: 2.9, armB: -2.9 }) : pose());
    } });
    list.push({ key: depth(this.x, 0) + 50, draw: () => this.diver(ctx) });
    for (const p of this.splash) list.push({ key: depth(p.x, p.y) + 49, draw: () => { ctx.fillStyle = '#f4fbff'; ctx.fillRect(SX(p.x, p.y), SY(p.x, p.y, p.z), 1, 1); } });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();
    this.dial(ctx);

    // scorecards held up by the judges
    if (this.phase === 'mark' || (this.phase === 'enter' && this.t > 0.4)) {
      for (const j of this.judges) {
        const X = SX(j.x, j.y), Y = SY(j.x, j.y) - 30, s = Number.isInteger(j.card) ? String(j.card) : j.card.toFixed(1);
        ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 8, Y - 2, 17, 9);
        ctx.fillStyle = '#f4f1e8'; ctx.fillRect(X - 7, Y - 1, 15, 7);
        drawText(ctx, s, X, Y, '#2a2a2a', { center: true });
      }
      drawText(ctx, `DD ${this.lastDD.toFixed(1)}  +${this.lastAward.toFixed(1)}`, HX(), 50, '#3b3b3b', { center: true });
    }

    drawText(ctx, this.total.toFixed(1), HX(), 30, '#3b3b3b', { scale: 2, center: true });
    for (let i = 0; i < DIVES; i++) {
      ctx.fillStyle = i < this.marks.length ? '#8f9aa0' : '#3a7bd5';
      ctx.fillRect(HX() - DIVES * 3 + i * 6, 44, 4, 2);
    }
    drawMsg(ctx, this.msg, '#22404e');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best.toFixed(1)}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `${this.total.toFixed(1)} pts  ·  dive ${Math.min(this.dive + 1, DIVES)}/${DIVES}`;
    if (this.phase === 'over') return `${this.total.toFixed(1)} pts  ·  best ${this.best.toFixed(1)}  ·  click to play again`;
    if (this.phase === 'stand') return `${sc}  ·  click to dive`;
    if (this.phase === 'air') return this.stage === 1 ? `${sc}  ·  click to open out while the dial is green` : sc;
    return `${sc}  ·  best ${this.best.toFixed(1)}`;
  }
}

export const divingGame: GameEntry = {
  id: 'diving', label: 'Diving',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Diving()), focus: [130, 350] }],
};
