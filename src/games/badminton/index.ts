import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, sx, sy, depth, setView, unproject, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, wallY, box, wline } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { person, shade, SKIN, UMPIRE } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Badminton on a park court. World x runs along the court (the net is at
 * x = 0, you play from x > 0), y across it, z up. Your player runs to the
 * shuttle on their own; the one thing you do is time the swing.
 */
type Ctx = CanvasRenderingContext2D;
const LEN = 64, WID = 29, SINGLES = 24, SHORT = 19, LONG = 57;   // court markings
const NET_H = 15, POST = 31;
const WIN = 7;
const LEAD = 0.13;                // the swing meets the shuttle this long before it would land
const T_PERFECT = 0.045, T_GOOD = 0.1, T_WEAK = 0.17;

const GRASS = ['#93b552', '#7ea546', '#68913b', '#537d32', '#3f672b', '#2f5024'];
const LINE = '#f4f1e6';
const TREES: [number, number, number, number][] = [[-82, -34, 0.9, 5], [80, -40, 0.75, 12], [84, 34, 0.42, 21], [-70, 46, 0.4, 33]];

function floorColor(x: number, y: number, px: number, py: number): string {
  const ax = Math.abs(x), ay = Math.abs(y), h = hash(px, py, 1);
  if (ax <= LEN + 0.6 && ay <= WID + 0.5) {                   // the court
    const line = Math.abs(ax - LEN) < 0.6 || Math.abs(ay - WID) < 0.5 || Math.abs(ay - SINGLES) < 0.5 ||
      Math.abs(ax - SHORT) < 0.6 || Math.abs(ax - LONG) < 0.6 || (ay < 0.5 && ax > SHORT);
    if (line) return h < 0.92 ? LINE : '#d6d2c4';
    return h < 0.08 ? '#3a8f63' : h > 0.95 ? '#4aa876' : vnoise(px * 0.08, py * 0.08, 6) > 0.7 ? '#3c9366' : '#429c6c';
  }
  if (ax <= LEN + 10 && ay <= WID + 8) {                      // painted surround
    return h < 0.08 ? '#2b6690' : vnoise(px * 0.08, py * 0.08, 7) > 0.7 ? '#2f6c98' : '#3273a1';
  }
  let i = 3;
  if (h < 0.012) return h < 0.006 ? '#f3e8a0' : '#f7f4ec';    // wild flowers
  const n = vnoise(px * 0.06, py * 0.06, 3);
  if (n > 0.64) i++; else if (n < 0.3) i--;
  if (h < 0.09) i++; else if (h > 0.94) i--;
  for (const [tx, ty, size] of TREES) {                       // tree shadows
    const dx = (x - (tx + 9 * size)) / (17 * size), dy = (y - (ty - 3 * size)) / (11 * size);
    if (dx * dx + dy * dy < 1) { i++; break; }
  }
  return GRASS[clamp(i, 0, 5)];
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
  const edge = (x: number, y: number, px: number, py: number) =>
    (Math.abs(x / 98) ** 5 + Math.abs(y / 60) ** 5) ** 0.2
    + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.07 + (hash(px, py, 9) - 0.5) * 0.02;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = unproject(px, py);
    if (edge(x, y, px, py) <= 1) { mask[py * W + px] = 1; put(px, py, floorColor(x, y, px, py)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {             // earth lip, then loose tufts
    if (mask[py * W + px]) continue;
    let d = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { d = k; break; }
    const h = hash(px, py, 4);
    if (d) { put(px, py, d <= 1 ? GRASS[5] : d <= 3 ? (h < 0.5 ? '#5d4630' : '#4d3a28') : (h < 0.6 ? '#44331f' : '#5d4630')); mask[py * W + px] = 2; continue; }
    const [x, y] = unproject(px, py), v = edge(x, y, px, py);
    if (v < 1.08 && h < (1.08 - v) * 6) put(px, py, GRASS[h < 0.2 ? 3 : 4]);
  }
  g.putImageData(img, 0, 0);
  // a bench along the far side for the people watching
  for (const [xa, xb] of [[-58, -14], [14, 58]]) {
    box(g, xa, xb, -47, -44, 3, 4, '#b08a5c', '#8a6a48', '#7a5c3e');
    for (const x of [xa + 2, xb - 3]) box(g, x, x + 1, -47, -44, 0, 3, '#5a4634', '#4a3a2c', '#4a3a2c');
  }
  return (cached = { bg, trees: TREES.map(([, , size, seed]) => makeTree(size, seed)) });
}

interface Body { x: number; y: number; look: Look; pose: Pose; f: 1 | -1; hop: number; swing: number; step: number; arm: number }
interface Flight {
  x0: number; y0: number; z0: number; x1: number; y1: number; T: number; H: number; t: number;
  to: 'me' | 'cpu'; net?: boolean; returns?: boolean; smash?: boolean; weak?: boolean;
}
type Phase = 'serve' | 'rally' | 'point' | 'over';

const kit = (shirt: string, pants: string, i: number, hat: string): Look =>
  ({ shirt, shade: shade(shirt, 0.8), pants, skin: SKIN[i % 5], hat, hair: '#2a211c', shorts: true });

class Badminton implements Game {
  private s = buildScene();
  private me: Body; private cpu: Body;
  private fans: Body[] = [];
  private phase: Phase = 'serve';
  private t = 0; private now = 0;
  private score = [0, 0];                // me, cpu
  private server: 'me' | 'cpu' = 'me';
  private fl: Flight | null = null;
  private sh = { x: 0, y: 0, z: 0, px: 0, py: 0 };   // shuttle now, and where it was (for the feathers)
  private swung = false;
  private rally = 0;
  private best = Number(localStorage.getItem('pg.badminton.best') ?? 0);
  private msg: { text: string; color: string; t: number; x: number; y: number } | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoErr = 0;

  constructor() {
    const b = (x: number, y: number, look: Look, f: 1 | -1): Body => ({ x, y, look, pose: pose(), f, hop: 0, swing: 9, step: 0, arm: 2.4 });
    this.me = b(34, 0, kit('#f4f1e8', '#c8362f', 0, '#c8362f'), -1);
    this.cpu = b(-34, 0, kit('#3f6fd0', '#22305a', 2, '#1f1a17'), 1);
    let n = 0;
    for (const [xa, xb] of [[-55, -17], [17, 55]]) for (let x = xa; x <= xb; x += 7.5) {
      this.fans.push(b(x + hash(n, 1, 40) * 2, -42.5, person(n * 7 + 4, { cap: n % 3 === 0 }), x < 0 ? 1 : -1)); n++;
    }
    this.startPoint('me');
  }

  private startPoint(server: 'me' | 'cpu') {
    this.server = server; this.phase = 'serve'; this.t = 0; this.fl = null; this.rally = 0; this.swung = false;
    // served from the right when the server's score is even, from the left when it is odd, to the box diagonally opposite
    const side = (this.score[server === 'me' ? 0 : 1] % 2 ? 1 : -1) * (server === 'me' ? 1 : -1);
    this.me.x = 30; this.me.y = server === 'me' ? side * 6 : -side * 4; this.cpu.x = -30; this.cpu.y = server === 'cpu' ? side * 6 : -side * 4;
  }

  /** Where the shuttle is, s = 0..1 through its flight. It leaves fast and drops steeply, as a shuttle does. */
  private at(f: Flight, s: number): [number, number, number] {
    const p = 1 - (1 - s) ** 1.4;
    return [lerp(f.x0, f.x1, p), lerp(f.y0, f.y1, p), f.z0 * (1 - s) + 4 * f.H * s * (1 - s)];
  }
  private hitPoint(f: Flight) { return this.at(f, 1 - LEAD / f.T); }

  private launch(f: Omit<Flight, 't'>) {
    this.fl = { ...f, t: 0 }; this.swung = false; this.phase = 'rally';
    this.autoErr = rand(-0.13, 0.13);
    this.rally++;
  }

  /** The other player's shot, landing somewhere on your side. */
  private cpuShot(serve = false, afterWeak = false) {
    const [x, y] = [this.sh.x, this.sh.y];
    this.cpu.swing = 0; sfx.shuttle(0.8);
    const r = Math.random(), smashP = serve ? 0 : afterWeak ? 0.6 : 0.14 + 0.03 * this.score[0];
    if (r < smashP) this.launch({ x0: x, y0: y, z0: 22, x1: rand(26, 46), y1: rand(-19, 19), T: 0.72, H: 0, to: 'me', smash: true });
    else if (!serve && r < smashP + 0.25) this.launch({ x0: x, y0: y, z0: 12, x1: rand(12, 22), y1: rand(-18, 18), T: 1.05, H: 22, to: 'me' });
    else this.launch({ x0: x, y0: y, z0: 12, x1: rand(34, 56), y1: serve ? -Math.sign(y) * rand(3, 18) : rand(-19, 19), T: 1.3, H: 40, to: 'me' });
  }

  /** Your shot. How well you timed it decides what comes off the racket. */
  private myShot(q: 'perfect' | 'good' | 'weak' | 'serve') {
    const { x, y, z } = this.sh, away = this.cpu.y > 0 ? -18 : 18, tired = this.rally * 0.02;
    sfx.shuttle(q === 'perfect' ? 1.3 : 1);
    const base = { x0: x, y0: y, z0: Math.max(z, 10), to: 'cpu' as const };
    if (q === 'perfect' && Math.random() < 0.4) {
      this.launch({ ...base, z0: 21, x1: -34, y1: away, T: 0.5, H: 0, smash: true, returns: Math.random() < 0.35 - tired });
      this.say('SMASH!', '#ffe66b');
    } else if (q === 'perfect') this.launch({ ...base, x1: -54, y1: away, T: 0.95, H: 30, returns: Math.random() < 0.6 - tired });
    else if (q === 'weak' && Math.random() < 0.2) this.launch({ ...base, x1: 2, y1: y * 0.8, T: 0.55, H: 6, net: true });
    else if (q === 'weak') this.launch({ ...base, x1: rand(-34, -22), y1: clamp(this.cpu.y + rand(-6, 6), -18, 18), T: 1.35, H: 26, weak: true, returns: Math.random() < 0.98 });
    else this.launch({ ...base, x1: rand(-52, -28), y1: q === 'serve' ? -Math.sign(y) * rand(3, 18) : rand(-18, 18), T: 1.2, H: 36, returns: Math.random() < 0.9 - tired });
  }

  private say(text: string, color: string, who: Body = this.me) {
    this.msg = { text, color, t: 0, x: clamp(sx(who.x, who.y), 30, W - 30), y: sy(who.x, who.y) - 34 };
  }

  private point(who: 0 | 1, why?: string) {
    this.score[who]++;
    this.phase = 'point'; this.t = 0;
    const n = this.rally;
    if (n > this.best) { this.best = n; localStorage.setItem('pg.badminton.best', String(n)); }
    if (why) this.say(why, '#ffffff');
    if (who === 0) { sfx.clap(); for (const f of this.fans) f.hop = 1 + Math.random() * 0.3; this.me.hop = 1; }
    else { sfx.groan(); this.cpu.hop = 1; }
    this.server = who === 0 ? 'me' : 'cpu';
  }

  onClick() {
    if (this.phase === 'over') { if (this.t > 0.8) { sfx.blip(); this.score = [0, 0]; this.startPoint('me'); } return; }
    if (this.phase === 'serve' && this.server === 'me' && this.t > 0.3) { this.me.swing = 0; this.myShot('serve'); return; }
    const f = this.fl;
    if (this.phase === 'point' && this.t < 0.4 && f?.to === 'me' && !this.swung) {      // a swing after it has landed
      this.swung = true; this.me.swing = 0; sfx.whoosh(); this.say('TOO LATE', '#ffffff'); return;
    }
    if (this.phase !== 'rally' || !f || f.to !== 'me' || this.swung) return;
    this.swung = true; this.me.swing = 0;
    const err = f.t - (f.T - LEAD), a = Math.abs(err);
    if (a < T_PERFECT) this.myShot('perfect');
    else if (a < T_GOOD) this.myShot('good');
    else if (a < T_WEAK) this.myShot('weak');
    else { sfx.whoosh(); this.say(err < 0 ? 'TOO EARLY' : 'TOO LATE', '#ffffff'); }
  }

  private moveTo(b: Body, x: number, y: number, speed: number, dt: number) {
    const dx = x - b.x, dy = y - b.y, d = Math.hypot(dx, dy), st = speed * dt;
    if (d <= st || d < 1e-6) { b.x = x; b.y = y; return false; }
    b.x += dx / d * st; b.y += dy / d * st; b.step += st * 0.35;
    return true;
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    const me = this.me, cpu = this.cpu, f = this.fl;
    if (this.msg) { this.msg.t += dt; if (this.msg.t > 1.1) this.msg = null; }
    let goMe: [number, number] = [34, 0], goCpu: [number, number] = [-34, 0], cpuSpeed = 85;

    if (this.phase === 'serve') {
      goMe = [me.x, me.y]; goCpu = [cpu.x, cpu.y];
      const who = this.server === 'me' ? me : cpu;
      Object.assign(this.sh, { x: who.x + who.f * 3, y: who.y, z: 9, px: who.x, py: who.y });
      if (this.server === 'cpu' && this.t > 1) this.cpuShot(true);
      else if (this.server === 'me' && this.auto && this.t > 0.8) this.onClick();
    } else if (this.phase === 'rally' && f) {
      f.t += dt;
      const s = clamp(f.t / f.T, 0, 1), [x, y, z] = this.at(f, s);
      Object.assign(this.sh, { px: this.sh.x, py: this.sh.y, x, y, z });
      const [hx, hy] = this.hitPoint(f);
      if (f.to === 'me') {
        goMe = [hx + 3, hy];
        if (this.auto && !this.swung && f.t >= f.T - LEAD + this.autoErr) this.onClick();
        if (this.fl === f && s >= 1) { sfx.step(0.6); this.point(1, this.swung ? undefined : 'TOO LATE'); }
      } else {
        goCpu = [hx - 3, hy]; if (!f.returns) cpuSpeed = 45;
        if (f.net && s >= 1) { sfx.shuttle(0.3); this.point(1, 'NET'); }
        else if (f.returns && f.t >= f.T - LEAD) this.cpuShot(false, f.weak);
        else if (s >= 1) { sfx.step(0.6); this.point(0); }
      }
    } else if (this.phase === 'point') {
      this.sh.z = 0;
      if (this.t > 1.4) {
        if (Math.max(...this.score) >= WIN) { this.phase = 'over'; this.t = 0; sfx.jingle(this.score[0] > this.score[1]); }
        else this.startPoint(this.server);
      }
    } else if (this.auto && this.t > 2.5) this.onClick();

    for (const [b, go, speed] of [[me, goMe, 95], [cpu, goCpu, cpuSpeed]] as [Body, [number, number], number][]) {
      const moving = this.phase !== 'serve' && this.moveTo(b, go[0], go[1], speed, dt);
      b.swing += dt; b.hop = Math.max(0, b.hop - dt);
      const k = clamp(b.swing / 0.16, 0, 1);
      b.arm = b.hop > 0 ? 3 : b.swing < 0.4 ? lerp(3.3, 0.7, k * k * (3 - 2 * k)) : 2.3;
      const sw = Math.sin(b.step);
      b.pose = pose({ step: b.step, stride: moving ? 1 : 0, lean: moving || b.swing < 0.4 ? 1 : 0, crouch: moving || b.hop > 0 ? 0 : 1,
        armF: b.arm, armB: b.hop > 0 ? -3 : moving ? -sw : -0.4 });
    }
    for (const p of this.fans) { p.hop = Math.max(0, p.hop - dt); p.pose = p.hop > 0 ? pose({ armF: 2.9, armB: -2.9 }) : pose(); }
  }

  // ---- drawing ---------------------------------------------------------------
  private player(ctx: Ctx, b: Body) {
    const X = SX(b.x, b.y), Y = SY(b.x, b.y) - (b.hop > 0 ? Math.round(Math.abs(Math.sin(b.hop * 13)) * 3) : 0);
    drawShadow(ctx, X, SY(b.x, b.y));
    drawPuppet(ctx, X, Y, b.f, b.look, b.pose);
    // racket: a shaft from the front hand and a strung head, following the arm
    const p = b.pose, a = p.armF, top = Y - 12 + Math.round(p.crouch);
    const hx = X + 2 * b.f + Math.round(p.lean) * b.f + Math.round(Math.sin(a) * 5) * b.f, hy = top + 1 + Math.round(Math.cos(a) * 5);
    const dx = Math.sin(a) * b.f, dy = Math.cos(a);
    ctx.fillStyle = '#3a3a3f';
    for (let k = 1; k <= 3; k++) ctx.fillRect(Math.round(hx + dx * k), Math.round(hy + dy * k), 1, 1);
    const cx = Math.round(hx + dx * 5.5), cy = Math.round(hy + dy * 5.5);
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(cx - 1, cy - 1, 3, 3);
    ctx.fillStyle = '#e4572e';
    ctx.fillRect(cx - 1, cy - 2, 3, 1); ctx.fillRect(cx - 1, cy + 2, 3, 1); ctx.fillRect(cx - 2, cy - 1, 1, 3); ctx.fillRect(cx + 2, cy - 1, 1, 3);
  }

  private net(ctx: Ctx) {
    for (const y of [-POST, POST]) for (const d of [0, 1]) wline(ctx, [d * 0.8, y, 0], [d * 0.8, y, NET_H + 1], d ? '#5a5f6a' : '#8a909c');
    wallY(ctx, 0, -POST, POST, 7, NET_H, (y, z) => (z === NET_H - 1 ? '#ffffff' : z === 7 ? 'rgba(255,255,255,0.6)' : (y + z) % 2 ? 'rgba(235,240,245,0.5)' : null));
  }

  private shuttle(ctx: Ctx) {
    const s = this.sh, X = SX(s.x, s.y), Y = SY(s.x, s.y, s.z);
    ctx.fillStyle = 'rgba(18,30,12,0.3)'; ctx.fillRect(X - 1, SY(s.x, s.y), 3, 1);
    // feathers trail behind the cork
    const vx = sx(s.x, s.y) - sx(s.px, s.py), vy = sy(s.x, s.y) - sy(s.px, s.py), m = Math.hypot(vx, vy) || 1;
    const bx = this.phase === 'rally' ? -Math.round(vx / m * 2) : 0, by = this.phase === 'rally' ? -Math.round(vy / m * 2) - (vx === 0 && vy === 0 ? 2 : 0) : -2;
    ctx.fillStyle = '#dfe6ee'; ctx.fillRect(X + bx - 1, Y + by - 2, 3, 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(X + bx, Y + by - 1, 1, 1);
    ctx.fillStyle = '#f2c94c'; ctx.fillRect(X, Y - 1, 2, 2);
  }

  draw(ctx: Ctx) {
    const now = this.now, f = this.fl;
    ctx.drawImage(this.s.bg, 0, 0);

    // where to be and when to swing: the ring closes on the dot as the shuttle arrives
    if (this.phase === 'rally' && f && f.to === 'me' && !this.swung) {
      const [hx, hy] = this.hitPoint(f), left = f.T - LEAD - f.t;
      const X = SX(hx, hy), Y = SY(hx, hy), near = Math.abs(left) < T_GOOD;
      const ring = (r: number, col: string) => {
        ctx.fillStyle = col;
        for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2; ctx.fillRect(Math.round(X + Math.cos(t) * r * 2), Math.round(Y + Math.sin(t) * r), 1, 1); }
      };
      ring(4, near ? '#ffe66b' : '#ffffff');
      if (left > 0) ring(4 + left * 24, near ? '#ffe66b' : 'rgba(255,255,255,0.85)');
    }

    type Item = { key: number; front: boolean; draw: () => void };
    const list: Item[] = [];
    const add = (x: number, y: number, draw: () => void, bias = 0) => list.push({ key: depth(x, y) + bias, front: x >= 0, draw });
    TREES.forEach(([x, y], i) => add(x, y, () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); }));
    for (const p of this.fans) add(p.x, p.y, () => {
      const X = SX(p.x, p.y), Y = SY(p.x, p.y) - (p.hop > 0 ? Math.round(Math.abs(Math.sin(p.hop * 12)) * 2) : 0);
      drawShadow(ctx, X, SY(p.x, p.y)); drawPuppet(ctx, X, Y, p.f, p.look, p.pose);
    });
    add(-1, -37, () => {                                      // umpire up a high chair at the net
      for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) wline(ctx, [dx, -37 + dy, 0], [dx * 0.6, -37 + dy * 0.6, 12], '#6b5a48');
      box(ctx, -3, 3, -40, -34, 12, 13, '#b08a5c', '#8a6a48', '#7a5c3e');
      drawPuppet(ctx, SX(0, -37), SY(0, -37, 13), 1, UMPIRE, pose({ crouch: 3, armF: 0.9, armB: 0.6 }));
    });
    add(this.cpu.x, this.cpu.y, () => this.player(ctx, this.cpu));
    add(this.me.x, this.me.y, () => this.player(ctx, this.me));
    if (this.phase !== 'over') add(this.sh.x, this.sh.y, () => this.shuttle(ctx), 0.5);
    list.sort((p, q) => p.key - q.key);
    for (const d of list) if (!d.front) d.draw();
    this.net(ctx);
    for (const d of list) if (d.front) d.draw();

    drawText(ctx, `${this.score[0]}`, HX() - 14, 40, '#c8362f', { scale: 2, center: true });
    drawText(ctx, '-', HX(), 43, '#8a8a8a', { center: true });
    drawText(ctx, `${this.score[1]}`, HX() + 14, 40, '#3f6fd0', { scale: 2, center: true });
    if (this.msg && !(this.msg.t > 0.9 && Math.floor(this.msg.t * 20) % 2)) {
      drawText(ctx, this.msg.text, this.msg.x, this.msg.y - Math.min(1, this.msg.t * 3) * 8, this.msg.color, { outline: '#22301a', center: true, scale: this.msg.text === 'SMASH!' ? 2 : 1 });
    }
    if (this.phase === 'over') {
      drawText(ctx, this.score[0] > this.score[1] ? 'YOU WIN!' : 'CPU WINS', HX(), 6, '#3b3b3b', { scale: 2, center: true });
      drawText(ctx, `LONGEST RALLY ${this.best}`, HX(), 21, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 31, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `you ${this.score[0]}  ·  cpu ${this.score[1]}  ·  first to ${WIN}`;
    if (this.phase === 'over') return `${sc}  ·  click to play again`;
    if (this.phase === 'serve' && this.server === 'me') return `${sc}  ·  click to serve`;
    return `${sc}  ·  ${this.score[0] + this.score[1] < 2 ? 'click to swing when the ring closes' : `longest rally ${this.best}`}`;
  }
}

export const badmintonGame: GameEntry = {
  id: 'badminton', label: 'Badminton',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Badminton()), focus: [134, 346] }],
};
