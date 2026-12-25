import type { Game, GameEntry } from '../../engine/types';
import { HX, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, wallY, box } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, say, tickMsg, drawMsg, walk, faceTo, type Msg } from '../../engine/island';

/**
 * Beach volleyball, two a side. When they attack, a ring closes on where the
 * ball will come down: click as it closes to dig it up. Your partner sets it
 * high by the net; click again at the top of your jump to spike. A good spike
 * is hard to dig. First to 7 wins.
 * World x runs across the net (you are on +x), y along it, z up.
 */
type Ctx = CanvasRenderingContext2D;
const CL = 52, CW = 26, NET_Z = 20, TARGET = 7;
const T_GOOD = 0.03, T_OK = 0.12;
/** A touch between good and ok can go wrong, more often the further off it was. */
const risk = (a: number) => (a < T_GOOD ? 0 : lerp(0.25, 0.8, (a - T_GOOD) / (T_OK - T_GOOD)));
const SAND = ['#f0dca8', '#e8d29a', '#dfc68c', '#d4b97e'];
const SEA = ['#4fb3c9', '#45a5bb'];
const ISLAND = slab(92, 60);

function sandColor(x: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 5), n = vnoise(px * 0.07, py * 0.07, 2);
  const line = (Math.abs(Math.abs(x) - CL) < 0.6 && Math.abs(y) <= CW) || (Math.abs(Math.abs(y) - CW) < 0.6 && Math.abs(x) <= CL);
  if (line) return h < 0.15 ? '#2f6fb0' : '#3a7bd5';                         // the blue boundary tape
  let i = 1;
  if (n > 0.62) i--; else if (n < 0.3) i++;
  if (h < 0.06) i += 2; else if (h > 0.95) i = 0;
  if (Math.abs(x) < 6 && Math.abs(y) < CW && hash(px >> 1, py, 8) < 0.2) i++;   // scuffed under the net
  return SAND[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  const bg = paintIsland(ISLAND, sandColor, (d, h) => (d <= 2 ? (h < 0.5 ? '#c9ad72' : '#bfa266') : h < 0.6 ? '#a88a54' : '#9a7c48'), false);
  const g = bg.getContext('2d')!;
  // a strip of sea washing the near edge
  for (let x = 60; x < 92; x++) for (let y = -60; y < 60; y++) {
    const v = ISLAND(x, y, SX(x, y), SY(x, y));
    if (v < 0.97 && x + vnoise(y * 0.15, 0, 3) * 10 > 82) { g.fillStyle = SEA[(x + y) & 1]; g.fillRect(SX(x, y), SY(x, y), 2, 1); }
  }
  // an umbrella and towel on the far side
  box(g, -70, -69, 38, 39, 0, 24, '#e8e2d0', '#cfc8b4', '#bfb8a4');
  for (let r = 0; r < 11; r++) for (let a = 0; a < 40; a++) {
    const ang = (a / 40) * Math.PI * 2, x = -69.5 + Math.cos(ang) * r, y = 38.5 + Math.sin(ang) * r;
    g.fillStyle = Math.floor(a / 5) % 2 ? '#e8492f' : '#f4f1e8';
    g.fillRect(SX(x, y), SY(x, y, 24 - r * 0.5), 1, 1);
  }
  for (let x = -62; x < -52; x++) for (let y = 30; y < 36; y++) { g.fillStyle = (x + 100) % 3 ? '#f2c230' : '#3a7bd5'; g.fillRect(SX(x, y), SY(x, y), 1, 1); }
  return (cached = { bg });
}

interface Body { x: number; y: number; f: 1 | -1; step: number; look: Look; pose: Pose; jump: number; hx: number; hy: number }
interface Flight { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; T: number; H: number }
/** What the ball is doing; each kind decides what happens when it arrives. */
type Kind = 'myServe' | 'cpuPass' | 'cpuSet' | 'cpuHit' | 'myPass' | 'mySet' | 'myHit' | 'dead';
type Phase = 'serve' | 'rally' | 'point' | 'over';

const kit = (shirt: string, skin: string, hat: string): Look => ({ shirt, shade: shirt, pants: shirt, skin, hat, hair: hat, shorts: true });

class Volleyball implements Game {
  private s = buildScene();
  private me: Body; private mate: Body; private cpu: Body[];
  private ball = { x: 0, y: 0, z: 0 };
  private fl: Flight = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, T: 1, H: 10 };
  private kind: Kind = 'dead';
  private phase: Phase = 'serve';
  private t = 0; private now = 0; private ft = 0;
  private clicked = false; private hitQ = 0;          // 2 great, 1 ok, -1 missed
  private off: 'EARLY' | 'LATE' = 'LATE';             // which side of the moment the last click fell
  private mine = 0; private theirs = 0; private myServe = true;
  private cpuServer = 0;
  private rally = 0;
  private wins = Number(localStorage.getItem('pg.volley.wins') ?? 0);
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoErr = 0;

  constructor() {
    const b = (x: number, y: number, look: Look): Body => ({ x, y, f: -1, step: 0, look, pose: pose(), jump: 9, hx: x, hy: y });
    this.me = b(44, 10, kit('#e8492f', '#c98f62', '#1f1a17'));
    this.mate = b(30, -12, kit('#e8492f', '#e0ac7e', '#d9b44a'));
    this.cpu = [b(-30, 12, kit('#2f8a46', '#a8724a', '#1f1a17')), b(-40, -12, kit('#2f8a46', '#f0c8a0', '#3a2a20'))];
    this.resetPositions();
  }

  private resetPositions() {
    const serveY = rand(-14, 14);
    this.me.hx = this.myServe ? CL + 6 : 38; this.me.hy = this.myServe ? serveY : 10;
    this.mate.hx = 22; this.mate.hy = -12;
    this.cpu[0].hx = this.myServe ? -32 : -CL - 6; this.cpu[0].hy = this.myServe ? 12 : -serveY;
    this.cpu[1].hx = -24; this.cpu[1].hy = -12;
    this.cpuServer = 0;
  }

  private launch(kind: Kind, x1: number, y1: number, z1: number, T: number, H: number) {
    const b = this.ball;
    this.fl = { x0: b.x, y0: b.y, z0: b.z, x1, y1, z1, T, H };
    this.kind = kind; this.ft = 0; this.clicked = false; this.autoErr = rand(-0.07, 0.07);
  }
  /** A spot in the far court for us to aim at, or in ours for them. */
  private spot(side: 1 | -1, deep = false): [number, number] { return [side * rand(deep ? 30 : 14, CL - 6), rand(-CW + 4, CW - 4)]; }
  private flash(text: string, color: string, scale = 2) { this.msg = say(text, color, HX(), 70, scale); }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.mine = 0; this.theirs = 0; this.myServe = true; this.newPoint(); }
      return;
    }
    if (this.phase === 'serve' && this.myServe && this.t > 0.4) {      // toss and hit it over
      const [x, y] = this.spot(-1, true);
      this.ball = { x: this.me.x - 1, y: this.me.y, z: 20 };
      this.me.jump = 0; sfx.spike(0.7);
      this.launch('myServe', x, y, 6, 1.2, 18);
      this.phase = 'rally'; this.rally = 0; this.t = 0;
      return;
    }
    if (this.phase !== 'rally' || this.clicked) return;
    if (this.kind !== 'cpuHit' && this.kind !== 'mySet') return;
    const err = this.ft - this.fl.T;
    if (err < -0.32) return;                                          // far too early to count
    this.clicked = true;
    const a = Math.abs(err);
    this.off = err < 0 ? 'EARLY' : 'LATE';
    this.hitQ = a < T_GOOD ? 2 : a < T_OK ? 1 : -1;
    if (this.kind === 'mySet') this.me.jump = 0;
    if (this.hitQ < 0) { sfx.whoosh(); this.flash(`TOO ${this.off}`, '#ffffff', 1); return; }
    // in reach: play it now from wherever the ball is
    this.contact(Math.random() < risk(a));
  }

  /** My touch on the ball: a dig up to my partner, or the spike. */
  private contact(wild: boolean) {
    const b = this.ball;
    if (wild) {                                                       // off the forearms, or into the block
      if (this.kind === 'cpuHit') { sfx.volley(); this.launch('dead', b.x + rand(8, 16), b.y + (b.y > 0 ? 14 : -14), 0, 0.7, 10); this.point(false, `${this.off}: BAD DIG`); }
      else { sfx.spike(0.6); this.launch('dead', 12, b.y + rand(-4, 4), 0, 0.35, 0); this.point(false, `${this.off}: BLOCKED`); }
      return;
    }
    if (this.kind === 'cpuHit') {
      sfx.volley(); this.rally++;
      if (this.hitQ === 2) this.flash('GREAT DIG', '#ffe66b', 1);
      this.launch('myPass', 12, this.mate.y + rand(-2, 2), 16, 0.95, this.hitQ === 2 ? 12 : 18);
      this.mate.hx = 12; this.mate.hy = clamp(b.y * 0.3, -12, 12);
    } else {
      const [x, y] = this.spot(-1, this.hitQ === 2);
      sfx.spike(this.hitQ === 2 ? 1 : 0.6);
      if (this.hitQ === 2) this.flash('SPIKE!', '#ffe66b');
      this.launch('myHit', x, y, 4, this.hitQ === 2 ? 0.42 : 0.65, this.hitQ === 2 ? 1 : 6);
    }
  }

  private point(mine: boolean, why: string) {
    if (this.phase !== 'rally' && this.phase !== 'serve') return;
    this.phase = 'point'; this.t = 0; this.kind = 'dead';
    if (mine) { this.mine++; this.myServe = true; sfx.cheer(this.rally > 3); } else { this.theirs++; this.myServe = false; sfx.thud(); }
    this.flash(why, mine ? '#ffe66b' : '#ffffff', mine ? 2 : 1);
  }
  private newPoint() {
    this.resetPositions();
    this.phase = 'serve'; this.t = 0; this.kind = 'dead';
    const s = this.myServe ? this.me : this.cpu[0];
    s.x = s.hx; s.y = s.hy;
    this.ball = { x: s.x + (this.myServe ? -1 : 1), y: s.y, z: 14 };
  }

  /** The ball got where it was going. */
  private arrive() {
    const b = this.ball, c0 = this.cpu[0], c1 = this.cpu[1];
    switch (this.kind) {
      case 'myServe': case 'myHit': {
        // can they dig it? Easier off a serve or a weak hit
        const chance = this.kind === 'myServe' ? 0.9 : this.hitQ === 2 ? 0.3 : 0.75;
        if (Math.random() < chance) {
          sfx.volley();
          const digger = Math.hypot(c0.x - b.x, c0.y - b.y) < Math.hypot(c1.x - b.x, c1.y - b.y) ? 0 : 1;
          this.cpuServer = 1 - digger;                                // the other one sets
          this.launch('cpuPass', -12, rand(-8, 8), 16, 0.95, 16);
        } else { b.z = 0; this.point(true, this.kind === 'myServe' ? 'ACE!' : 'KILL!'); }
        break;
      }
      case 'cpuPass': sfx.volley(); this.launch('cpuSet', -7, rand(-14, 14), 23, 0.85, 12); break;
      case 'cpuSet': {
        sfx.spike(0.8);
        this.cpu[1 - this.cpuServer].jump = 0;
        if (Math.random() < 0.08) { this.launch('dead', 3, b.y, 10, 0.3, 0); this.flash('INTO THE NET', '#ffffff', 1); this.point(true, 'NET!'); break; }
        const [x, y] = this.spot(1, Math.random() < 0.6);
        // the ring closes where it will reach my arms
        this.launch('cpuHit', x, y, 5, rand(0.6, 0.85) - Math.min(0.15, this.mine * 0.015 + this.theirs * 0.01), rand(2, 8));
        this.me.hx = x; this.me.hy = y;
        break;
      }
      case 'cpuHit':
        // nobody played it
        this.launch('dead', b.x + (b.x - this.fl.x0) * 0.1, b.y, 0, 0.15, 0);
        this.point(false, this.clicked ? `TOO ${this.off}` : 'TOO LATE');
        break;
      case 'myPass': sfx.volley(); this.launch('mySet', 7, clamp(this.mate.y + rand(-6, 6), -16, 16), 22, 0.95, 14); this.me.hx = 9; this.me.hy = this.fl.y1; break;
      case 'mySet':
        this.launch('dead', 4, b.y, 0, 0.3, 2);
        this.point(false, this.clicked ? `TOO ${this.off}` : 'TOO LATE');
        break;
      case 'dead': break;
    }
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.ft += dt;
    this.msg = tickMsg(this.msg, dt, 1.3);
    const b = this.ball, f = this.fl;
    for (const p of [this.me, this.mate, ...this.cpu]) p.jump = Math.min(9, p.jump + dt);

    if (this.phase === 'rally' || this.phase === 'point') {
      const s = clamp(this.ft / f.T, 0, 1.25);
      b.x = lerp(f.x0, f.x1, s); b.y = lerp(f.y0, f.y1, s);
      b.z = Math.max(0, lerp(f.z0, f.z1, s) + 4 * f.H * s * (1 - s));
      if (this.phase === 'rally') {
        // the late window: a click just after the ideal moment still plays it
        const late = this.kind === 'cpuHit' || this.kind === 'mySet' ? T_OK : 0;
        if (this.auto && !this.clicked && (this.kind === 'cpuHit' || this.kind === 'mySet') && this.ft >= f.T + this.autoErr) this.onClick();
        if (this.ft >= f.T + late) this.arrive();
      }
    }
    if (this.phase === 'serve') {
      const s = this.myServe ? this.me : this.cpu[0];
      b.x = s.x + (this.myServe ? -1 : 1); b.y = s.y; b.z = 14 + Math.abs(Math.sin(this.now * 3)) * 4;
      if (!this.myServe && this.t > 1.2) {                             // they serve
        const [x, y] = this.spot(1, true);
        b.z = 20; s.jump = 0; sfx.spike(0.7);
        this.phase = 'rally'; this.rally = 0; this.t = 0;
        this.launch('cpuHit', x, y, 5, 1.15, 16);
        this.me.hx = x; this.me.hy = y;
      }
      if (this.myServe && this.auto && this.t > 1) this.onClick();
    }
    if (this.phase === 'point' && this.t > 1.6) {
      if (this.mine >= TARGET || this.theirs >= TARGET) {
        this.phase = 'over'; this.t = 0;
        if (this.mine > this.theirs) { this.wins++; localStorage.setItem('pg.volley.wins', String(this.wins)); }
        sfx.jingle(this.mine > this.theirs);
      } else this.newPoint();
    }
    if (this.phase === 'over' && this.auto && this.t > 3) this.onClick();

    // everyone drifts toward where they are needed
    if (this.phase === 'rally') {
      const c = this.cpu;
      if (this.kind === 'myServe' || this.kind === 'myHit') {
        const near = Math.hypot(c[0].x - f.x1, c[0].y - f.y1) < Math.hypot(c[1].x - f.x1, c[1].y - f.y1) ? 0 : 1;
        c[near].hx = f.x1 - 2; c[near].hy = f.y1; c[1 - near].hx = -10; c[1 - near].hy = clamp(f.y1 * -0.5, -14, 14);
      }
      if (this.kind === 'cpuPass') { c[this.cpuServer].hx = -11; c[this.cpuServer].hy = f.y1; }
      if (this.kind === 'cpuSet') { c[1 - this.cpuServer].hx = -8; c[1 - this.cpuServer].hy = f.y1; }
      if (this.kind === 'cpuHit') { c[0].hx = -32; c[0].hy = 10; c[1].hx = -32; c[1].hy = -10; }
      if (this.kind === 'mySet' || this.kind === 'myHit') { this.mate.hx = 26; this.mate.hy = -12; }
    }
    for (const p of [this.me, this.mate, ...this.cpu]) {
      const fast = this.phase === 'rally' ? 70 : 34;
      const moving = walk(p, p.hx, p.hy, fast, dt);
      if (!moving) p.f = faceTo(p.x, p.y, p === this.me || p === this.mate ? -20 : 20, 0);
      const air = p.jump < 0.45;
      const reaching = this.phase === 'rally' && Math.hypot(p.x - b.x, p.y - b.y) < 6 && b.z < 30;
      p.pose = air ? pose({ armF: 3, armB: 2.6, lean: 1 })
        : moving ? pose({ step: p.step, stride: 1, lean: 1, armF: Math.sin(p.step), armB: -Math.sin(p.step) })
        : reaching && b.z < 12 ? pose({ crouch: 2, lean: 1, armF: 1.2, armB: 1.2 })
        : reaching ? pose({ armF: 2.9, armB: 2.9 })
        : pose({ crouch: 1, armF: 0.9, armB: 0.6 });
    }
  }

  // ---- drawing ---------------------------------------------------------------
  private body(ctx: Ctx, p: Body) {
    const lift = p.jump < 0.45 ? Math.round(Math.sin((Math.PI * p.jump) / 0.45) * 9) : 0;
    const X = SX(p.x, p.y), Y = SY(p.x, p.y);
    drawShadow(ctx, X, Y);
    drawPuppet(ctx, X, Y - lift, p.f, p.look, p.pose);
  }
  private net(ctx: Ctx) {
    for (const y of [-CW - 5, CW + 5]) box(ctx, -0.5, 0.5, y - 0.5, y + 0.5, 0, NET_Z + 2, '#e8e2d0', '#cfc8b4', '#bfb8a4');
    wallY(ctx, 0, -CW - 5, CW + 5, NET_Z - 8, NET_Z + 1, (y, z) => {
      if (z >= NET_Z - 1) return '#f4f1e8';
      if (z === NET_Z - 8) return '#f4f1e8';
      return (Math.round(y * 2) + z) % 3 === 0 ? 'rgba(30,30,30,0.75)' : null;
    });
  }
  private ballSprite(ctx: Ctx) {
    const b = this.ball, X = SX(b.x, b.y), Y = SY(b.x, b.y, b.z + 2);
    ctx.fillStyle = '#f4f1e8'; ctx.fillRect(X - 1, Y - 1, 3, 3); ctx.fillRect(X - 2, Y, 5, 1); ctx.fillRect(X, Y - 2, 1, 5);
    ctx.fillStyle = '#f2c230'; ctx.fillRect(X - 1, Y - 1, 1, 1); ctx.fillStyle = '#3a7bd5'; ctx.fillRect(X + 1, Y + 1, 1, 1);
  }
  private ring(ctx: Ctx) {
    if (this.phase !== 'rally' || this.clicked) return;
    if (this.kind !== 'cpuHit' && this.kind !== 'mySet') return;
    const left = this.fl.T - this.ft, f = this.fl;
    if (left > 0.9) return;
    const r = 3 + Math.max(0, left) * 18, near = Math.abs(left) < T_GOOD;
    ctx.fillStyle = near ? '#ffe66b' : left < T_OK ? '#ffffff' : 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2, x = f.x1 + Math.cos(a) * r, y = f.y1 + Math.sin(a) * r;
      ctx.fillRect(SX(x, y), SY(x, y), 1, 1);
    }
    ctx.fillStyle = '#ffe66b';
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ctx.fillRect(SX(f.x1 + Math.cos(a) * 3, f.y1 + Math.sin(a) * 3), SY(f.x1 + Math.cos(a) * 3, f.y1 + Math.sin(a) * 3), 1, 1); }
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    this.ring(ctx);
    const b = this.ball;
    if (b.z > 1) { ctx.fillStyle = 'rgba(90,70,30,0.3)'; ctx.fillRect(SX(b.x, b.y) - 1, SY(b.x, b.y), 3, 1); }
    // the net splits the court: far side first, then the net, then our side
    const far: { key: number; draw: () => void }[] = [], near: typeof far = [];
    for (const p of [this.me, this.mate, ...this.cpu]) (p.x < 0 ? far : near).push({ key: depth(p.x, p.y), draw: () => this.body(ctx, p) });
    (b.x < 0 ? far : near).push({ key: depth(b.x, b.y) + 0.2, draw: () => this.ballSprite(ctx) });
    far.sort((p, q) => p.key - q.key); near.sort((p, q) => p.key - q.key);
    for (const d of far) d.draw();
    this.net(ctx);
    for (const d of near) d.draw();

    // the score: you in red, them in green
    drawText(ctx, `${this.mine}`, HX() - 14, 30, '#e8492f', { scale: 2, center: true });
    drawText(ctx, '-', HX(), 32, '#8a8a8a', { center: true });
    drawText(ctx, `${this.theirs}`, HX() + 14, 30, '#2f8a46', { scale: 2, center: true });
    if (this.phase === 'serve' && (this.myServe ? this.me : this.cpu[0])) drawText(ctx, this.myServe ? 'YOUR SERVE' : 'THEIR SERVE', HX(), 48, '#8a8a8a', { center: true });
    drawMsg(ctx, this.msg);
    if (this.phase === 'over') {
      drawText(ctx, this.mine > this.theirs ? 'YOU WIN!' : 'THEY WIN', HX(), 54, this.mine > this.theirs ? '#e8a013' : '#5a5a5a', { center: true, scale: 2 });
      drawText(ctx, `WINS ${this.wins}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `you ${this.mine}  ·  them ${this.theirs}  ·  first to ${TARGET}`;
    if (this.phase === 'over') return `${this.mine > this.theirs ? 'you won' : 'they won'} ${this.mine}-${this.theirs}  ·  wins ${this.wins}  ·  click to play again`;
    if (this.phase === 'serve') return this.myServe ? `${sc}  ·  click to serve` : `${sc}  ·  they serve`;
    if (this.kind === 'cpuHit') return `${sc}  ·  click as the ring closes to dig`;
    if (this.kind === 'mySet') return `${sc}  ·  click as the ring closes to spike`;
    return sc;
  }
}

export const volleyballGame: GameEntry = {
  id: 'volleyball', label: 'Beach Volleyball',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Volleyball()), focus: [136, 344] }],
};
