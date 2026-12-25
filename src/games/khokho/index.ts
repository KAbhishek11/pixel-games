import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp } from '../../engine/iso';
import { SX, SY, box } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { SKIN } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Kho-kho. Your team sits in a line down the middle, facing alternate sides.
 * Your chaser runs on, but may not turn back or cross the line; only at a pole
 * can he go round to the other side. When a runner slips across, click to
 * shout KHO! at the sitter just ahead: he jumps up on the side he faces and
 * becomes the chaser. Touch a runner to put him out. One minute.
 * World x runs along the line, y across it, z up.
 */
type Ctx = CanvasRenderingContext2D;
const N = 8, GAP = 15, POLE = 68, FX = 80, FY = 34;
const SEATS = Array.from({ length: N }, (_, i) => -((N - 1) * GAP) / 2 + i * GAP);
const SIDE = (i: number): 1 | -1 => (i % 2 ? 1 : -1);    // which side seat i faces
const KHO_DX = 16, REACH = 13, TAG = 3.2;
const CHASE = 40, RUN = 33, TIME = 60, GOOD_OUTS = 7;
const TREES: [number, number, number, number][] = [[-70, -58, 0.7, 2], [86, 44, 0.55, 9], [-96, 24, 0.5, 17]];

const CLAY = ['#d79a68', '#cc8f5d', '#c08354', '#b2774b'];
function fieldColor(x: number, y: number, px: number, py: number): string {
  if (Math.abs(x) > FX + 2 || Math.abs(y) > FY + 2) return grass(px, py);
  const h = hash(px, py, 6), n = vnoise(px * 0.06, py * 0.06, 9);
  const line = (d: number) => Math.abs(d) < 0.5;
  if (line(Math.abs(x) - FX) || line(Math.abs(y) - FY)) return '#f4f1e8';
  if (Math.abs(x) <= POLE && line(y)) return '#f4f1e8';                                      // the central lane
  if (SEATS.some((s) => line(Math.abs(x - s) - 2) && Math.abs(y) < 2 || Math.abs(x - s) < 2 && line(Math.abs(y) - 2))) return '#f4f1e8';
  if (line(Math.abs(x) - POLE) && Math.abs(y) < FY) return '#f4f1e8';
  let i = 1;
  if (n > 0.62) i--; else if (n < 0.33) i++;
  if (h < 0.07) i++; else if (h > 0.96) i = 0;
  return CLAY[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  return (cached = { bg: paintIsland(slab(104, 58), fieldColor), trees: TREES.map(([, , s, seed]) => makeTree(s, seed)) });
}

interface Body { x: number; y: number; f: 1 | -1; step: number; look: Look; pose: Pose; hop: number }
interface Runner extends Body { out: number; wx: number; wy: number }
type Phase = 'play' | 'over';

const chaserLook = (i: number): Look => ({ shirt: '#3a62b0', shade: '#2c4a86', pants: '#f4f1e8', skin: SKIN[i % 5], hat: '#1f1a17', hair: '#1f1a17', shorts: true });
const runnerLook = (i: number): Look => ({ shirt: '#f2a03a', shade: '#c9802a', pants: '#3a3a44', skin: SKIN[(i + 2) % 5], hat: '#2a211c', hair: '#2a211c', shorts: true });

class KhoKho implements Game {
  private s = buildScene();
  private seats: Body[] = [];
  private chaser: Body;
  private dir: 1 | -1 = 1;        // which way along x the chaser must run
  private side: 1 | -1 = 1;       // which side of the lane he is on
  private rounding = 0;           // > 0 while he goes round a pole
  private runners: Runner[] = [];
  private phase: Phase = 'play';
  private t = 0; private now = 0; private left = TIME;
  private outs = 0; private khos = 0;
  private shout = 0;              // the KHO! bubble
  private shoutAt: [number, number] = [0, 0];
  private best = Number(localStorage.getItem('pg.khokho.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoWait = 0;

  constructor() {
    SEATS.forEach((x, i) => this.seats.push(this.body(x, 0, chaserLook(i), SIDE(i))));
    this.chaser = this.body(-POLE, 10, chaserLook(9), 1);
    for (let i = 0; i < 3; i++) this.runners.push(this.newRunner(i));
  }
  private body(x: number, y: number, look: Look, faceSide: 1 | -1): Body {
    return { x, y, f: faceSide > 0 ? -1 : 1, step: 0, look, pose: pose(), hop: 9 };
  }
  private newRunner(i: number): Runner {
    const x = rand(-40, 40), y = (Math.random() < 0.5 ? -1 : 1) * rand(12, FY - 4);
    return { ...this.body(x, y, runnerLook(i + this.outs), 1), out: 0, wx: x, wy: y };
  }

  /** The sitter just ahead of the chaser on his way, if he is close enough to touch. */
  private next(): number {
    let best = -1, bd = 1e9;
    this.seats.forEach((s, i) => {
      const d = (s.x - this.chaser.x) * this.dir;
      if (d > 1.5 && d < KHO_DX && d < bd) { bd = d; best = i; }
    });
    return this.rounding > 0 ? -1 : best;
  }
  private inReach(i: number) {
    const s = this.seats[i], sd = SIDE(i);
    return this.runners.some((r) => !r.out && r.y * sd > 0 && Math.hypot(r.x - s.x, r.y - s.y) < REACH);
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.outs = 0; this.khos = 0; this.left = TIME; this.newBest = false; this.phase = 'play'; this.t = 0; this.runners = [0, 1, 2].map((i) => this.newRunner(i)); }
      return;
    }
    const i = this.next();
    if (i < 0) { sfx.blip(); return; }
    // swap: the chaser sits in that square, the sitter gets up on the side he faces
    const seat = this.seats[i], old = this.chaser, sd = SIDE(i);
    this.seats[i] = old; old.x = SEATS[i]; old.y = 0; old.f = sd > 0 ? -1 : 1;
    this.chaser = seat; this.side = sd; seat.y = sd * 2;
    // he goes whichever way the nearest runner on his side is
    let target: Runner | null = null, td = 1e9;
    for (const r of this.runners) if (!r.out && r.y * sd > 0) { const d = Math.abs(r.x - seat.x); if (d < td) { td = d; target = r; } }
    this.dir = target ? (target.x >= seat.x ? 1 : -1) : (seat.x < 0 ? 1 : -1);
    this.khos++; this.shout = 0.6; this.shoutAt = [seat.x, seat.y];
    sfx.pat();
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    this.msg = tickMsg(this.msg, dt);
    this.shout = Math.max(0, this.shout - dt);
    if (this.phase === 'over') {
      this.idle(dt);
      if (this.auto && this.t > 3) this.onClick();
      return;
    }
    this.left -= dt;
    if (this.left <= 0) {
      this.left = 0; this.phase = 'over'; this.t = 0;
      this.newBest = this.outs > this.best;
      if (this.newBest) { this.best = this.outs; localStorage.setItem('pg.khokho.best', String(this.best)); }
      sfx.fullTime(); sfx.dhol(this.newBest || this.outs >= GOOD_OUTS, 1.3); return;
    }

    // the chaser: always on, toward the runner nearest ahead on his side
    const c = this.chaser, sp = CHASE * dt;
    if (this.rounding > 0) {                         // round the pole onto the other side
      this.rounding -= dt;
      const k = 1 - this.rounding / 0.5, px = this.dir * POLE;
      const ang = (this.side < 0 ? -1 : 1) * (Math.PI / 2) * (1 - 2 * k);
      c.x = px + this.dir * Math.cos(ang) * 5; c.y = Math.sin(ang) * 5;
      c.step += sp * 0.35;
      if (this.rounding <= 0) { this.side = (this.side * -1) as 1 | -1; this.dir = (this.dir * -1) as 1 | -1; }
    } else {
      let ty = c.y, best = 1e9;
      for (const r of this.runners) {
        if (r.out || r.y * this.side <= 0) continue;
        const ahead = (r.x - c.x) * this.dir;
        if (ahead < -4) continue;                    // he cannot turn back for it
        const d = Math.hypot(r.x - c.x, r.y - c.y);
        if (d < best) { best = d; ty = r.y; }
      }
      if (best === 1e9) ty = this.side * 12;
      ty = clamp(ty, this.side > 0 ? 2.5 : -FY, this.side > 0 ? FY : -2.5);
      const dy = clamp(ty - c.y, -sp * 0.8, sp * 0.8);
      c.y += dy; c.x += this.dir * Math.sqrt(Math.max(0, sp * sp - dy * dy));
      c.step += sp * 0.35;
      if (c.x * this.dir >= POLE) { c.x = this.dir * POLE; this.rounding = 0.5; }
    }
    c.f = sx(this.dir, 0) > sx(0, 0) ? 1 : -1;
    c.pose = pose({ step: c.step, stride: 1, lean: 1, armF: Math.sin(c.step), armB: -Math.sin(c.step) });

    // the runners dodge
    for (const r of this.runners) {
      if (r.out) {
        r.out += dt;
        if (r.out > 2.2) Object.assign(r, this.newRunner(this.runners.indexOf(r)));
        continue;
      }
      let vx = 0, vy = 0;
      const dx = r.x - c.x, dy = r.y - c.y, d = Math.hypot(dx, dy);
      const threat = d < 26 && r.y * this.side > -1;
      if (threat) { vx = dx / d; vy = dy / d; if (Math.abs(r.y) < 10 && Math.random() < 0.4) vy += -Math.sign(r.y || 1) * 1.5; }   // dive across the line
      else {
        if (Math.hypot(r.wx - r.x, r.wy - r.y) < 3 || Math.random() < dt * 0.3) { r.wx = rand(-FX + 6, FX - 6); r.wy = (Math.random() < 0.5 ? -1 : 1) * rand(6, FY - 4); }
        vx = r.wx - r.x; vy = r.wy - r.y;
      }
      const m = Math.hypot(vx, vy) || 1, s = (threat ? RUN : RUN * 0.45) * dt;
      r.x = clamp(r.x + (vx / m) * s, -FX + 2, FX - 2); r.y = clamp(r.y + (vy / m) * s, -FY + 2, FY - 2);
      r.step += s * 0.35;
      if (Math.abs(vx) > 0.05) r.f = sx(vx, vy) > sx(0, 0) ? 1 : -1;
      r.pose = pose({ step: r.step, stride: threat ? 1 : 0.6, lean: threat ? 1 : 0, armF: Math.sin(r.step), armB: -Math.sin(r.step) });
      if (d < TAG && r.y * this.side > -1) {
        r.out = 0.01; this.outs++;
        r.pose = pose({ crouch: 3, armF: 0.2, armB: -0.2 });
        this.msg = say('OUT!', '#ffe66b', sx(r.x, r.y), sy(r.x, r.y) - 24);
        sfx.bump(); sfx.cheer();
        for (const s of this.seats) s.hop = 0;
      }
    }
    this.idle(dt);

    if (this.auto) {
      this.autoWait -= dt;
      const i = this.next();
      if (i >= 0 && this.autoWait <= 0 && this.inReach(i) && SIDE(i) !== this.side) { this.onClick(); this.autoWait = 0.8; }
    }
  }

  private idle(dt: number) {
    for (const s of this.seats) { s.hop = Math.min(9, s.hop + dt); s.pose = s.hop < 0.4 ? pose({ crouch: 2, armF: 2.8, armB: -2.8 }) : pose({ crouch: 4, lean: 1, armF: 0.9, armB: 0.6 }); }
  }

  // ---- drawing ---------------------------------------------------------------
  private drawBody(ctx: Ctx, b: Body, out = 0) {
    const X = SX(b.x, b.y), Y = SY(b.x, b.y) - (b.hop < 0.4 ? Math.round(Math.abs(Math.sin(b.hop * 15)) * 2) : 0);
    if (out && Math.floor(out * 10) % 2) return;
    drawShadow(ctx, X, SY(b.x, b.y));
    drawPuppet(ctx, X, Y, b.f, b.look, b.pose);
  }
  private marks(ctx: Ctx) {
    const i = this.next();
    if (i < 0 || this.phase !== 'play') return;
    const s = this.seats[i], sd = SIDE(i), hot = this.inReach(i);
    // the half circle he would cover if he jumped up now
    ctx.fillStyle = hot ? '#ffe66b' : 'rgba(255,255,255,0.6)';
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI, x = s.x + Math.cos(a) * REACH, y = sd * Math.sin(a) * REACH;
      ctx.fillRect(SX(x, y), SY(x, y), 1, 1);
    }
    const X = SX(s.x, s.y), Y = SY(s.x, s.y) - 24 - (Math.floor(this.now * 4) % 2);
    ctx.fillStyle = hot ? '#ffe66b' : '#ffffff';
    ctx.fillRect(X - 1, Y, 3, 1); ctx.fillRect(X, Y + 1, 1, 1);
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    this.marks(ctx);
    const list: { key: number; draw: () => void }[] = [];
    TREES.forEach(([x, y], i) => list.push({ key: depth(x, y), draw: () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); } }));
    for (const px of [-POLE, POLE]) list.push({ key: depth(px, 0), draw: () => box(ctx, px - 0.5, px + 0.5, -0.5, 0.5, 0, 16, '#c9a46a', '#a8834e', '#8a6a3e') });
    for (const s of this.seats) list.push({ key: depth(s.x, s.y), draw: () => this.drawBody(ctx, s) });
    list.push({ key: depth(this.chaser.x, this.chaser.y), draw: () => this.drawBody(ctx, this.chaser) });
    for (const r of this.runners) list.push({ key: depth(r.x, r.y), draw: () => this.drawBody(ctx, r, r.out) });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    { // a little blue arrow over whoever is chasing
      const X = SX(this.chaser.x, this.chaser.y), Y = SY(this.chaser.x, this.chaser.y) - 22;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(X - 2, Y - 1, 5, 1); ctx.fillRect(X - 1, Y, 3, 1); ctx.fillRect(X, Y + 1, 1, 1);
    }
    if (this.shout > 0) {
      const [x, y] = this.shoutAt;
      drawText(ctx, 'KHO!', SX(x, y), SY(x, y) - 30 - Math.round((0.6 - this.shout) * 10), '#ffffff', { center: true, outline: '#3a2a1c' });
    }
    drawText(ctx, `${this.outs}`, HX(), 30, '#3b3b3b', { scale: 2, center: true });
    const secs = Math.ceil(this.left);
    drawText(ctx, `0:${String(secs).padStart(2, '0')}`, HX(), 46, secs <= 10 && this.phase === 'play' ? '#d9463a' : '#5a5a5a', { center: true });
    drawMsg(ctx, this.msg);
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `${this.outs} out  ·  ${Math.ceil(this.left)}s left`;
    if (this.phase === 'over') return `${this.outs} out  ·  ${this.khos} khos  ·  best ${this.best}  ·  click to play again`;
    return `${sc}  ·  click to kho when the ring turns yellow`;
  }
}

export const khoKhoGame: GameEntry = {
  id: 'khokho', label: 'Kho-Kho',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new KhoKho()), focus: [124, 356] }],
};
