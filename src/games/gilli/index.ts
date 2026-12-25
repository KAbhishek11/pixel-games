import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, sx, sy, depth, setView, unproject, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { person } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Gilli-danda on a village ground. The gilli (a short peg) lies over a small
 * hole; tap its end with the danda (the stick) so it jumps up, then hit it out
 * of the air as far as you can. Your friend fields: if he catches it you are
 * out. Distance is counted in danda lengths.
 * World x runs along the ground (you hit toward -x), y across it, z up.
 */
type Ctx = CanvasRenderingContext2D;
const HOME: [number, number] = [56, 0];   // the hole
const SWEET = 10;                         // height at which the danda meets the gilli
const DANDA = 5;                          // world units to one danda length
const OUTS = 3;
const T_PERFECT = 0.04, T_GOOD = 0.09, T_WEAK = 0.15;
const REACT = 0.2, REACH = 3;             // the friend's reaction time, and how far they stretch for a catch
const GOOD_SCORE = 60;                    // a good game: the end drum celebrates it

const DIRT = ['#dcbd8e', '#d2b180', '#c7a473', '#ba9565'];
const GRASS = ['#93b552', '#7ea546', '#68913b', '#537d32', '#3f672b', '#2f5024'];
const TREES: [number, number, number, number][] = [[-86, -22, 0.8, 4], [84, -40, 0.7, 11], [88, 36, 0.4, 19], [-70, 46, 0.45, 27], [18, -54, 0.6, 35]];
const edgeV = (x: number, y: number, px: number, py: number) =>
  (Math.abs(x / 98) ** 5 + Math.abs(y / 60) ** 5) ** 0.2 + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.07 + (hash(px, py, 9) - 0.5) * 0.02;

function groundColor(x: number, y: number, px: number, py: number, v: number): string {
  const h = hash(px, py, 1), n = vnoise(px * 0.05, py * 0.05, 3);
  if (Math.hypot(x - HOME[0], (y - HOME[1]) * 1.2) < 1.6) return '#6e5236';              // the hole
  let shadow = 0;
  for (const [tx, ty, size] of TREES) {
    const dx = (x - (tx + 9 * size)) / (17 * size), dy = (y - (ty - 3 * size)) / (11 * size);
    if (dx * dx + dy * dy < 1) { shadow = 1; break; }
  }
  if (v + (n - 0.5) * 0.5 > 0.86 || vnoise(px * 0.035, py * 0.035, 8) > 0.72) {           // grass round the edge and in patches
    if (h < 0.012) return h < 0.006 ? '#f3e8a0' : '#f7f4ec';
    let i = 3 + shadow;
    if (n > 0.64) i++; else if (n < 0.3) i--;
    if (h < 0.09) i++; else if (h > 0.94) i--;
    return GRASS[clamp(i, 0, 5)];
  }
  if (h < 0.006) return '#8f8576';                                                        // pebbles
  let i = 1 + shadow;
  if (n > 0.62) i++; else if (n < 0.34) i--;
  if (h < 0.08) i++; else if (h > 0.95) i--;
  if (Math.hypot(x - HOME[0] - 4, y) < 9 && h < 0.5) i++;                                 // scuffed where the striker stands
  return DIRT[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  const g = bg.getContext('2d')!;
  const img = g.createImageData(W, H), mask = new Uint8Array(W * H);
  const put = (px: number, py: number, hex: string) => {
    const o = (py * W + px) * 4;
    img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 255;
  };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = unproject(px, py), v = edgeV(x, y, px, py);
    if (v <= 1) { mask[py * W + px] = 1; put(px, py, groundColor(x, y, px, py, v)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {             // earth lip, then loose tufts
    if (mask[py * W + px]) continue;
    let d = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { d = k; break; }
    const h = hash(px, py, 4);
    if (d) { put(px, py, d <= 1 ? GRASS[5] : d <= 3 ? (h < 0.5 ? '#5d4630' : '#4d3a28') : (h < 0.6 ? '#44331f' : '#5d4630')); mask[py * W + px] = 2; continue; }
    const [x, y] = unproject(px, py), v = edgeV(x, y, px, py);
    if (v < 1.08 && h < (1.08 - v) * 6) put(px, py, GRASS[h < 0.2 ? 3 : 4]);
  }
  g.putImageData(img, 0, 0);
  // a mud-walled hut with a thatched roof at the far side
  box(g, -56, -32, -57, -46, 0, 13, '#b98f4e', (x, z) => (x > -47 && x < -41 && z < 9 ? '#5a4030' : z === 0 ? '#b09a78' : (x + z) % 7 === 0 ? '#d8c4a0' : '#e2d0ae'),
    (y, z) => (z === 0 ? '#9c8868' : '#c9b58f'));
  box(g, -58, -30, -59, -44, 13, 16, (x, y) => ((x * 3 + y) % 4 === 0 ? '#a97f3e' : '#c39a52'), (x) => (x % 3 === 0 ? '#8f6a30' : '#a97f3e'), '#8f6a30');
  return (cached = { bg, trees: TREES.map(([, , size, seed]) => makeTree(size, seed)) });
}

interface Body { x: number; y: number; look: Look; pose: Pose; f: 1 | -1; hop: number; step: number }
type Phase = 'ready' | 'pop' | 'fly' | 'landed' | 'caught' | 'missed' | 'back' | 'over';

class GilliDanda implements Game {
  private s = buildScene();
  private boy: Body; private friend: Body;
  private kids: Body[] = [];
  private phase: Phase = 'ready';
  private t = 0; private now = 0;
  private g = { x: HOME[0], y: HOME[1], z: 0, spin: 0 };       // the gilli
  private pop = { T: 1, H: 26, at: 0.8 };                       // the tap: how long it hangs, how high, when to hit
  private fly = { x0: 0, y0: 0, x1: 0, y1: 0, T: 1, H: 20, d: 0, catchable: false };
  private swing = 9; private swung = false;
  private spot: [number, number] = [-20, 10];                   // where the friend waits
  private thrown = false;
  private score = 0; private outs = 0; private last = 0;
  private best = Number(localStorage.getItem('pg.gilli.best') ?? 0);
  private newBest = false;
  private msg: { text: string; color: string; t: number; x: number; y: number; big: boolean } | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoErr = 0;

  constructor() {
    const b = (x: number, y: number, look: Look, f: 1 | -1): Body => ({ x, y, look, pose: pose(), f, hop: 0, step: 0 });
    this.boy = b(HOME[0] + 5, 0, { ...person(8), shirt: '#e8492f', shade: '#b93a25', pants: '#34466e', shorts: true }, -1);
    this.friend = b(-20, 10, { ...person(3), shirt: '#f2c230', shade: '#c79d22', pants: '#5a4634', shorts: true }, 1);
    [[76, -24], [83, -15], [80, 24]].forEach(([x, y], i) => this.kids.push(b(x, y, { ...person(i * 4 + 5, { cap: i === 1 }), shorts: true }, -1)));
    this.newSpot();
  }

  /** How fast the friend runs for a catch: they warm to it as your score grows. */
  private get pace() { return 26 + Math.min(10, this.score / 30); }
  private newSpot() { this.spot = [HOME[0] - rand(46, 90), rand(-22, 22)]; }
  private say(text: string, color: string, x: number, y: number, z = 0, big = false) {
    this.msg = { text, color, t: 0, x: clamp(sx(x, y), 34, W - 34), y: sy(x, y, z) - 22, big };
  }
  private out(text: string, x: number, y: number) {
    this.outs++; this.say(text, '#ffffff', x, y, 0, true); sfx.groan();
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.score = 0; this.outs = 0; this.newBest = false; this.phase = 'ready'; this.t = 0; }
      return;
    }
    if (this.phase === 'ready' && this.t > 0.25) {              // tap the end of the gilli so it jumps
      const hard = Math.min(0.2, this.score / 600);
      this.pop.H = rand(22, 30); this.pop.T = rand(0.9, 1.08) - hard;
      this.pop.at = this.pop.T * (1 + Math.sqrt(1 - SWEET / this.pop.H)) / 2;
      this.phase = 'pop'; this.t = 0; this.swing = 0; this.swung = false;
      this.autoErr = rand(-0.12, 0.12);
      sfx.tock(0.35);
      return;
    }
    if (this.phase !== 'pop' || this.swung || this.t < 0.2) return;
    this.swung = true; this.swing = 0; sfx.whoosh();
    const err = this.t - this.pop.at, a = Math.abs(err);
    if (a >= T_WEAK) return;                                    // fresh air; it drops and you are out
    const q = a < T_PERFECT ? 2 : a < T_GOOD ? 1 : 0;
    // the cleaner the hit, the further and flatter it goes; a mistimed one is skied, and hangs there to be caught
    const u = q === 1 ? (a - T_PERFECT) / (T_GOOD - T_PERFECT) : (a - T_GOOD) / (T_WEAK - T_GOOD);
    const d = q === 2 ? rand(108, 134) : (q === 1 ? lerp(100, 74, u) : lerp(52, 32, u)) + rand(-6, 6);
    const ang = clamp(err * 3.2 + rand(-0.07, 0.07), -0.3, 0.3);   // early pulls it one way, late the other
    const f = this.fly;
    f.x0 = this.g.x; f.y0 = this.g.y; f.d = d;
    f.x1 = HOME[0] - d * Math.cos(ang); f.y1 = d * Math.sin(ang);
    f.T = q === 2 ? 1.15 : q === 1 ? lerp(1, 1.1, u) : lerp(1.55, 2.05, u); f.H = q === 2 ? 26 : q === 1 ? 20 : lerp(42, 58, u);
    f.catchable = Math.hypot(f.x1 - this.friend.x, f.y1 - this.friend.y) < this.pace * (f.T - REACT) + REACH;
    this.phase = 'fly'; this.t = 0;
    sfx.tock(q === 2 ? 1 : 0.7);
    if (q === 2) { this.say('CRACK!', '#ffe66b', this.boy.x, this.boy.y, 14, true); for (const k of this.kids) k.hop = 1 + Math.random() * 0.3; }
  }

  private run(b: Body, x: number, y: number, speed: number, dt: number): boolean {
    const dx = x - b.x, dy = y - b.y, d = Math.hypot(dx, dy), st = speed * dt;
    if (d <= st || d < 1e-6) { b.x = x; b.y = y; return false; }
    b.x += dx / d * st; b.y += dy / d * st; b.step += st * 0.35;
    if (Math.abs(sx(dx, dy) - sx(0, 0)) > 0.5) b.f = sx(dx, dy) > sx(0, 0) ? 1 : -1;
    return true;
  }

  private endTurn() {
    if (this.outs >= OUTS) {
      this.phase = 'over'; this.t = 0;
      this.newBest = this.score > this.best;
      if (this.newBest) { this.best = this.score; localStorage.setItem('pg.gilli.best', String(this.best)); }
      sfx.dhol(this.newBest || this.score >= GOOD_SCORE);
    } else { this.phase = 'back'; this.t = 0; this.thrown = false; }
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.swing += dt;
    const g = this.g, fr = this.friend, f = this.fly;
    if (this.msg) { this.msg.t += dt; if (this.msg.t > 1.2) this.msg = null; }
    let frMoving = false, frPose: Partial<Pose> | null = null;

    switch (this.phase) {
      case 'ready':
        g.x = HOME[0]; g.y = HOME[1]; g.z = 0; g.spin = 0;
        frMoving = this.run(fr, this.spot[0], this.spot[1], 45, dt);
        if (!frMoving) fr.f = 1;
        if (this.auto && this.t > 0.7) this.onClick();
        break;
      case 'pop': {
        const s = clamp(this.t / this.pop.T, 0, 1);
        g.z = 4 * this.pop.H * s * (1 - s); g.x = HOME[0] - 3 * s; g.spin += dt * 16;
        frMoving = this.run(fr, this.spot[0], this.spot[1], 45, dt);
        if (!frMoving) fr.f = 1;
        if (this.auto && !this.swung && this.t >= this.pop.at + this.autoErr) this.onClick();
        if (this.phase === 'pop' && s >= 1) { g.z = 0; this.phase = 'missed'; this.t = 0; this.out('MISSED!', this.boy.x, this.boy.y); }
        break;
      }
      case 'fly': {
        const s = clamp(this.t / f.T, 0, 1);
        g.x = lerp(f.x0, f.x1, s); g.y = lerp(f.y0, f.y1, s); g.z = SWEET * (1 - s) + 4 * f.H * s * (1 - s); g.spin += dt * 22;
        frMoving = this.t > REACT && this.run(fr, f.x1, f.y1, this.pace, dt);
        if (f.catchable && s > 0.75) frPose = { armF: 2.8, armB: -2.8 };
        if (s >= 1) {
          this.t = 0;
          if (f.catchable) { this.phase = 'caught'; fr.hop = 1.2; g.z = 12; sfx.catch(); this.out('CAUGHT!', fr.x, fr.y); }
          else {
            this.phase = 'landed'; g.z = 0; sfx.tock(0);
            this.last = Math.max(1, Math.round(f.d / DANDA)); this.score += this.last;
            this.say(`+${this.last}`, '#ffe66b', g.x, g.y, 0, true); if (f.d >= 108) sfx.cheer(); else sfx.clap();
          }
        }
        break;
      }
      case 'landed': case 'caught': case 'missed':
        if (this.phase === 'caught') { g.x = fr.x; g.y = fr.y; g.z = 13; frPose = { armF: 2.9, armB: -2.9 }; }
        if (this.phase === 'landed') frMoving = this.run(fr, g.x + 3, g.y, 55, dt);
        if (this.t > 1.3) this.endTurn();
        break;
      case 'back':                                              // he fetches it and lobs it back to the hole
        if (!this.thrown) {
          const near = Math.hypot(g.x - HOME[0], g.y - HOME[1]) < 12;
          frMoving = !near && this.run(fr, g.x + 3, g.y, 70, dt);
          if (!frMoving) { this.thrown = true; this.t = 0; f.x0 = g.x; f.y0 = g.y; f.T = near ? 0.2 : 0.75; f.H = near ? 2 : 22; fr.f = 1; this.newSpot(); }
        } else {
          const s = clamp(this.t / f.T, 0, 1);
          g.x = lerp(f.x0, HOME[0], s); g.y = lerp(f.y0, HOME[1], s); g.z = 4 * f.H * s * (1 - s); g.spin += dt * 14;
          if (this.t < 0.25) frPose = { armF: 2.2, armB: -0.4 };
          frMoving = this.t > 0.3 && this.run(fr, this.spot[0], this.spot[1], 45, dt);
          if (s >= 1) { this.phase = 'ready'; this.t = 0; }
        }
        break;
      case 'over':
        frMoving = this.run(fr, this.spot[0], this.spot[1], 45, dt);
        if (this.auto && this.t > 2.5) this.onClick();
        break;
    }

    // the striker: bent over the gilli, then wound up, then through the ball
    const boy = this.boy, k = clamp(this.swing / 0.14, 0, 1), e = k * k * (3 - 2 * k);
    boy.hop = Math.max(0, boy.hop - dt);
    if (this.phase === 'pop' && !this.swung) boy.pose = this.swing < 0.12 ? pose({ crouch: 2, lean: 2, armF: 0.5, bat: -0.2 }) : pose({ lean: -1, armF: 2.5, armB: -0.5, bat: 2.9 });
    else if (this.swung && this.swing < 0.5) boy.pose = pose({ lean: 1, armF: lerp(2.5, 1.0, e), armB: -0.6, bat: lerp(2.9, 1.3, e) });
    else if (this.phase === 'ready' || this.phase === 'back') boy.pose = pose({ crouch: 2, lean: 2, armF: 0.55, armB: -0.3, bat: 0.15 });
    else boy.pose = pose({ armF: 0.5, armB: -0.2, bat: 0.6 });

    fr.hop = Math.max(0, fr.hop - dt);
    fr.pose = pose({ step: fr.step, stride: frMoving ? 1 : 0, lean: frMoving ? 1 : 0, crouch: frMoving || frPose ? 0 : 1,
      armF: frMoving ? Math.sin(fr.step) : 0.9, armB: frMoving ? -Math.sin(fr.step) : -0.9, ...frPose });
    for (const p of this.kids) { p.hop = Math.max(0, p.hop - dt); p.pose = p.hop > 0 ? pose({ armF: 2.9, armB: -2.9 }) : pose(); }
  }

  // ---- drawing ---------------------------------------------------------------
  private body(ctx: Ctx, b: Body) {
    const X = SX(b.x, b.y), Y = SY(b.x, b.y) - (b.hop > 0 ? Math.round(Math.abs(Math.sin(b.hop * 13)) * 3) : 0);
    drawShadow(ctx, X, SY(b.x, b.y));
    drawPuppet(ctx, X, Y, b.f, b.look, { ...b.pose, thin: true });
  }
  private gilli(ctx: Ctx) {
    const g = this.g, X = SX(g.x, g.y), Y = SY(g.x, g.y, g.z);
    if (g.z > 0.5) { ctx.fillStyle = 'rgba(18,30,12,0.3)'; ctx.fillRect(X - 1, SY(g.x, g.y), 3, 1); }
    const fr = g.z > 0.5 ? Math.floor(g.spin) & 3 : 0;
    const px: [number, number][] = fr === 0 ? [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0]] : fr === 1 ? [[-2, 2], [-1, 1], [0, 0], [1, -1], [2, -2]]
      : fr === 2 ? [[0, -2], [0, -1], [0, 0], [0, 1], [0, 2]] : [[-2, -2], [-1, -1], [0, 0], [1, 1], [2, 2]];
    px.forEach(([dx, dy], i) => { ctx.fillStyle = i === 0 || i === 4 ? '#7a4f26' : '#f0cf8a'; ctx.fillRect(X + dx, Y - 1 + dy, 1, 1); });
  }

  draw(ctx: Ctx) {
    const now = this.now, g = this.g;
    ctx.drawImage(this.s.bg, 0, 0);

    if (this.phase === 'landed') {                              // pace it out from the hole
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      const n = Math.round(this.fly.d / DANDA);
      for (let i = 1; i < n; i++) { const s = i / n; ctx.fillRect(SX(lerp(HOME[0], g.x, s), lerp(HOME[1], g.y, s)), SY(lerp(HOME[0], g.x, s), lerp(HOME[1], g.y, s)), 1, 1); }
    }
    if (this.phase === 'pop' && !this.swung) {                  // hit it as it drops through the marks
      const near = Math.abs(this.t - this.pop.at) < T_GOOD, X = SX(g.x, g.y), Y = SY(g.x, g.y, SWEET) - 1;
      ctx.fillStyle = near ? '#ffe66b' : '#ffffff';
      for (const d of [-1, 1]) { ctx.fillRect(X + d * 7, Y - 1, 1, 3); ctx.fillRect(X + d * 6, Y, 1, 1); ctx.fillRect(X + d * 5, Y, 1, 1); }
    }

    const list: { key: number; draw: () => void }[] = [];
    TREES.forEach(([x, y], i) => list.push({ key: depth(x, y), draw: () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); } }));
    for (const p of [this.boy, this.friend, ...this.kids]) list.push({ key: depth(p.x, p.y), draw: () => this.body(ctx, p) });
    list.push({ key: depth(g.x, g.y) + 0.5, draw: () => this.gilli(ctx) });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    drawText(ctx, `${this.score}`, HX(), 36, '#3b3b3b', { scale: 2, center: true });
    for (let i = 0; i < OUTS; i++) {
      const X = HX() - 11 + i * 8;
      ctx.fillStyle = '#3b3b3b'; ctx.fillRect(X, 52, 6, 6);
      ctx.fillStyle = i < this.outs ? '#e0443f' : '#ffffff'; ctx.fillRect(X + 1, 53, 4, 4);
    }
    if (this.msg && !(this.msg.t > 1 && Math.floor(this.msg.t * 20) % 2)) {
      drawText(ctx, this.msg.text, this.msg.x, this.msg.y - Math.min(1, this.msg.t * 3) * 8, this.msg.color, { outline: '#22301a', center: true, scale: this.msg.big ? 2 : 1 });
    }
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `${this.score} dandas  ·  outs ${this.outs}/${OUTS}`;
    if (this.phase === 'over') return `${sc}  ·  best ${this.best}  ·  click to play again`;
    if (this.phase === 'ready') return `${sc}  ·  click to tap the gilli up`;
    if (this.phase === 'pop') return `${sc}  ·  click again to hit it as it drops`;
    return `${sc}  ·  best ${this.best}`;
  }
}

export const gilliGame: GameEntry = {
  id: 'gilli', label: 'Gilli Danda',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new GilliDanda()), focus: [110, 350] }],
};
