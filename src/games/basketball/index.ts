import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box, wallY } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, walk, faceTo, type Msg } from '../../engine/island';
import { person } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Street basketball: a half court on a park island. Shoot from five spots
 * round the arc, two balls each. First click stops the aim needle, the second
 * stops the power needle; the nearer both are to the middle the cleaner the
 * shot. A swish is worth 3, any other make 2. A friend under the hoop rebounds
 * and passes back.
 * World x runs toward the hoop's far side (the hoop is at -x), y across, z up.
 */
type Ctx = CanvasRenderingContext2D;
const RIM: [number, number, number] = [-47, 0, 34];   // centre of the hoop
const RIM_R = 3.2, BOARD_X = -52;
const GRAV = 170;
const SPOTS = [-74, -36, 0, 36, 74].map((a) => { const r = (a * Math.PI) / 180; return [RIM[0] + 34 * Math.cos(r), 34 * Math.sin(r)] as [number, number]; });
const PER_SPOT = 2, SHOTS = SPOTS.length * PER_SPOT;
const TREES: [number, number, number, number][] = [[-62, -50, 0.75, 3], [-66, 44, 0.55, 12], [40, 52, 0.45, 21]];

const CONCRETE = ['#c9c2b4', '#bfb8a9', '#b3ac9d', '#a7a091'];
function courtColor(x: number, y: number, px: number, py: number): string {
  const inCourt = x > -56 && x < 26 && Math.abs(y) < 48;
  if (!inCourt) return grass(px, py);
  const h = hash(px, py, 2), n = vnoise(px * 0.08, py * 0.08, 6);
  const dh = Math.hypot(x - RIM[0], y);
  const line = (d: number) => Math.abs(d) < 0.55;
  if (line(x + 55.5) || line(x - 25.5) || line(Math.abs(y) - 47.5)) return '#f4f1e8';             // the boundary
  if (x < -30 && Math.abs(y) < 9) {                                                                  // the key
    if (line(x + 30) || line(Math.abs(y) - 9)) return '#f4f1e8';
    return h < 0.1 ? '#a64a32' : n > 0.6 ? '#b65638' : '#c0603f';
  }
  if (line(Math.hypot(x + 30, y) - 9) && x > -30) return '#f4f1e8';                                  // free-throw circle
  if (line(dh - 42) && x > -52) return '#f4f1e8';                                                    // three-point arc
  if (Math.abs(x + 52) < 2 && Math.abs(y) < 2.5) return '#9d9585';                                   // the pole's footing
  let i = 1;
  if (n > 0.62) i++; else if (n < 0.35) i--;
  if (h < 0.07) i++; else if (h > 0.96) i = 3;
  return CONCRETE[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  const bg = paintIsland(slab(76, 64), courtColor);
  const g = bg.getContext('2d')!;
  // a park bench on the far side
  box(g, -20, 2, -56, -53, 4, 5, '#a8743c', '#8a5d2e', '#7a5028');
  box(g, -18, -17, -55, -54, 0, 4, '#555', '#444', '#333'); box(g, -1, 0, -55, -54, 0, 4, '#555', '#444', '#333');
  return (cached = { bg, trees: TREES.map(([, , s, seed]) => makeTree(s, seed)) });
}

interface Body { x: number; y: number; f: 1 | -1; step: number; look: Look; pose: Pose; jump: number }
interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number }
type Outcome = 'swish' | 'in' | 'bank' | 'out' | 'air';
type Phase = 'aim' | 'power' | 'flight' | 'loose' | 'pass' | 'over';

class Basketball implements Game {
  private s = buildScene();
  private me: Body; private pal: Body; private fans: Body[] = [];
  private ball: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
  private phase: Phase = 'pass';
  private t = 0; private now = 0;
  private shot = 0; private score = 0; private makes = 0; private streak = 0;
  private aim = 0; private power = 0;     // locked needle values, -1..1
  private outcome: Outcome = 'air'; private arrived = false; private scored = false; private bankDone = false;
  private flightT = 1; private netSway = 0; private rimHits = 0;
  private passFrom: [number, number, number] = [0, 0, 0];
  private best = Number(localStorage.getItem('pg.basketball.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 0;

  constructor() {
    const b = (x: number, y: number, look: Look): Body => ({ x, y, f: 1, step: 0, look, pose: pose(), jump: 9 });
    const [x0, y0] = SPOTS[0];
    this.me = b(x0, y0, { shirt: '#e8492f', shade: '#b93a25', pants: '#2b2b33', skin: '#a8724a', hat: '#1f1a17', hair: '#1f1a17', shorts: true });
    this.pal = b(RIM[0] + 10, 6, { shirt: '#3a7bd5', shade: '#2c5ea6', pants: '#e8e2d0', skin: '#e0ac7e', hat: '#e8e2d0', hair: '#3a2a20', shorts: true });
    [[-12, -55], [-5, -55]].forEach(([x, y], i) => this.fans.push(b(x, y, person(i * 3 + 2, { cap: i === 0 }))));
    for (const f of this.fans) f.f = 1;
    this.passFrom = [this.pal.x, this.pal.y, 10];
  }

  private get spot() { return SPOTS[Math.min(SPOTS.length - 1, Math.floor(this.shot / PER_SPOT))]; }
  /** How fast the needles swing: a little quicker every spot. */
  private get speed() { return 1.1 + Math.floor(this.shot / PER_SPOT) * 0.15; }   // half-sweeps a second
  private needle(t: number) { return Math.sin(t * this.speed * Math.PI); }
  private flash(text: string, color: string, x: number, y: number, z: number, scale = 2) { this.msg = say(text, color, sx(x, y), sy(x, y, z) - 14, scale); }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.shot = 0; this.score = 0; this.makes = 0; this.streak = 0; this.newBest = false; this.phase = 'pass'; this.t = 0; this.passFrom = [this.ball.x, this.ball.y, this.ball.z]; }
      return;
    }
    if (this.phase === 'aim' && this.t > 0.15) { this.aim = this.needle(this.t); this.phase = 'power'; this.t = 0; sfx.blip(); return; }
    if (this.phase === 'power' && this.t > 0.1) { this.power = this.needle(this.t + 0.5); this.release(); }
  }

  /** Throw it: pick what happens from how far the needles were off, then aim the ball at the right place. */
  private release() {
    const a = this.aim, p = this.power, e = Math.hypot(a, p * 0.85);
    this.outcome = e < 0.13 ? 'swish' : e < 0.3 ? (p > 0.14 ? 'bank' : 'in') : e < 0.52 ? 'out' : 'air';
    const me = this.me, dx = RIM[0] - me.x, dy = RIM[1] - me.y, d = Math.hypot(dx, dy);
    const ux = dx / d, uy = dy / d;                                   // along the shot, then across it
    const k = this.outcome === 'out' ? RIM_R + 0.6 : this.outcome === 'air' ? 4 + e * 9 : 0;
    const len = this.outcome === 'out' || this.outcome === 'air' ? p / (e || 1) : 0, wide = this.outcome === 'out' || this.outcome === 'air' ? a / (e || 1) : 0;
    let tx = RIM[0] + (ux * len - uy * wide) * k, ty = RIM[1] + (uy * len + ux * wide) * k, tz = RIM[2] + 0.5;
    if (this.outcome === 'bank') { tx = BOARD_X + 1.5; ty = clamp(a * 6, -5, 5); tz = RIM[2] + 6; }
    if (this.outcome === 'air' && p < 0) tz = RIM[2] - 6;               // short: it drops well before the rim
    const b = this.ball, T = this.flightT = 0.78 + d / 160;
    b.x = me.x + ux * 1.5; b.y = me.y + uy * 1.5; b.z = 20;
    b.vx = (tx - b.x) / T; b.vy = (ty - b.y) / T; b.vz = (tz - b.z) / T + (GRAV * T) / 2;
    this.phase = 'flight'; this.t = 0; this.arrived = false; this.scored = false; this.bankDone = false; this.rimHits = 0;
    me.jump = 0; sfx.whoosh();
  }

  private makeBasket(clean: boolean) {
    if (this.scored) return;
    this.scored = true; this.makes++; this.streak++;
    const pts = clean ? 3 : 2;
    this.score += pts; this.netSway = 1;
    if (clean) { sfx.swish(); this.flash('SWISH! +3', '#ffe66b', RIM[0], RIM[1], RIM[2] + 4); }
    else { sfx.swish(); this.flash(this.outcome === 'bank' ? 'OFF THE GLASS +2' : '+2', '#ffffff', RIM[0], RIM[1], RIM[2] + 4, this.outcome === 'bank' ? 1 : 2); }
    if (this.streak >= 3) sfx.cheer(this.streak >= 5);
    for (const f of this.fans) f.jump = 0;
  }

  /** Free ball: gravity, bounces off the floor, the board and the rim. */
  private physics(dt: number) {
    const b = this.ball;
    b.vz -= GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.spin += dt * 10;
    if (b.z < 1.5) {
      b.z = 1.5;
      if (b.vz < -25) { b.vz = -b.vz * 0.62; sfx.bounce(); } else b.vz = 0;
      b.vx *= 0.82; b.vy *= 0.82;
    }
    if (b.x < BOARD_X + 1.5 && b.vx < 0 && Math.abs(b.y) < 9 && b.z > 28 && b.z < 43) { b.x = BOARD_X + 1.5; b.vx = -b.vx * 0.55; sfx.thud(); }
    if (b.x < -58) { b.x = -58; b.vx = Math.abs(b.vx) * 0.5; }
    if (Math.abs(b.y) > 56) { b.y = Math.sign(b.y) * 56; b.vy *= -0.5; }
    if (b.x > 40) { b.x = 40; b.vx *= -0.5; }
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    this.msg = tickMsg(this.msg, dt);
    this.netSway = Math.max(0, this.netSway - dt * 1.6);
    const b = this.ball, me = this.me, pal = this.pal;
    let palMoving = false, mePose: Partial<Pose> | null = null;
    for (const p of [me, pal, ...this.fans]) p.jump = Math.min(9, p.jump + dt);
    const [spx, spy] = this.spot;
    const meMoving = this.phase === 'pass' && walk(me, spx, spy, 40, dt);
    if (!meMoving) me.f = faceTo(me.x, me.y, RIM[0], RIM[1]);

    switch (this.phase) {
      case 'aim': case 'power': {
        b.x = me.x + 0.5; b.y = me.y; b.z = 20; b.vx = b.vy = b.vz = 0;
        mePose = this.phase === 'aim' ? { armF: 2.7, armB: 2.5, crouch: 1 } : { armF: 2.8, armB: 2.6, crouch: 2 };
        if (this.auto && this.t > this.autoAt) {
          this.autoAt = rand(0.3, 1.1);
          // a decent player: wait until the needle is near the middle, most of the time
          const v = this.needle(this.t + (this.phase === 'power' ? 0.5 : 0));
          if (Math.abs(v) < rand(0.05, 0.45)) this.onClick(); else this.autoAt = this.t + 0.01;
        }
        palMoving = walk(pal, RIM[0] + 10, 6, 30, dt);
        if (!palMoving) pal.f = faceTo(pal.x, pal.y, me.x, me.y);
        break;
      }
      case 'flight': {
        if (!this.arrived) {
          this.physics(dt);
          b.z = Math.max(b.z, 2);
          if (this.outcome === 'bank' && !this.bankDone && b.x <= BOARD_X + 1.6) {   // off the glass and down into the hoop
            this.bankDone = true; sfx.thud();
            const T = 0.32;
            b.vx = (RIM[0] - b.x) / T; b.vy = (RIM[1] - b.y) / T; b.vz = (RIM[2] - b.z) / T + (GRAV * T) / 2;
          }
          if (this.t >= this.flightT && this.outcome !== 'bank' || this.outcome === 'bank' && this.bankDone && b.vz < 0 && b.z <= RIM[2] + 0.3) {
            this.arrived = true; this.t = 0;
            if (this.outcome === 'swish' || this.outcome === 'bank') { b.x = RIM[0]; b.y = RIM[1]; b.vx = b.vy = 0; b.vz = -40; this.makeBasket(this.outcome === 'swish'); }
            else if (this.outcome === 'in') { sfx.rim(); this.rimHits = 1; }
            else if (this.outcome === 'out') {
              sfx.rim();
              const ox = b.x - RIM[0], oy = b.y - RIM[1], d = Math.hypot(ox, oy) || 1;
              b.vx = (ox / d) * rand(28, 44); b.vy = (oy / d) * rand(28, 44); b.vz = rand(40, 60);
              this.flash(this.streak ? 'RIMMED OUT' : 'IN AND OUT', '#ffffff', RIM[0], RIM[1], RIM[2] + 4, 1);
              this.streak = 0;
            } else { this.flash(b.z < RIM[2] - 2 ? 'SHORT!' : 'AIR BALL!', '#ffffff', RIM[0] + 6, RIM[1], RIM[2], 1); this.streak = 0; }
          }
        } else if (this.outcome === 'in' && !this.scored) {         // it rattles round the rim, then drops
          const k = this.t / 0.55, ang = k * 9;
          b.x = RIM[0] + Math.cos(ang) * RIM_R * (1 - k * 0.7); b.y = RIM[1] + Math.sin(ang) * RIM_R * (1 - k * 0.7);
          b.z = RIM[2] + 1 + Math.abs(Math.sin(k * 3 * Math.PI)) * 3 * (1 - k);
          if (Math.floor(k * 3) + 1 > this.rimHits) { this.rimHits++; sfx.rim(); }
          if (k >= 1) { b.x = RIM[0]; b.y = RIM[1]; b.vx = b.vy = 0; b.vz = -30; this.makeBasket(false); }
        } else this.physics(dt);
        if (this.arrived && this.t > (this.outcome === 'in' ? 0.6 : 0.15)) { this.phase = 'loose'; this.t = 0; }
        break;
      }
      case 'loose': {                                                 // the friend chases the rebound
        this.physics(dt);
        const reach = Math.hypot(pal.x - b.x, pal.y - b.y) < 3 && b.z < 16;
        palMoving = !reach && walk(pal, b.x + 1, b.y, 56, dt);
        if (reach || this.t > 2.6) {
          this.shot++;
          if (this.shot >= SHOTS) this.finish();
          else { this.phase = 'pass'; this.t = 0; this.passFrom = [pal.x, pal.y, 12]; sfx.bounce(); }
        }
        break;
      }
      case 'pass': {                                                  // a bounce pass to the next spot
        const T = 0.7, k = clamp(this.t / T, 0, 1);
        b.x = lerp(this.passFrom[0], me.x, k); b.y = lerp(this.passFrom[1], me.y, k);
        b.z = k < 0.5 ? lerp(this.passFrom[2], 1.5, k * 2) : lerp(1.5, 16, (k - 0.5) * 2);
        if (k >= 0.5 && k - dt / T < 0.5) sfx.bounce();
        pal.f = faceTo(pal.x, pal.y, me.x, me.y);
        if (this.t < 0.2) palMoving = false;
        if (k >= 1 && !meMoving) { this.phase = 'aim'; this.t = 0; this.autoAt = rand(0.3, 1); }
        break;
      }
      case 'over':
        this.physics(dt);
        palMoving = walk(pal, RIM[0] + 10, 6, 30, dt);
        if (this.auto && this.t > 3) this.onClick();
        break;
    }

    const air = me.jump < 0.45;
    me.pose = air ? pose({ armF: 3, armB: 2.9, lean: 1 })
      : mePose ? pose(mePose)
      : pose({ step: me.step, stride: meMoving ? 1 : 0, armF: meMoving ? Math.sin(me.step) : 0.4, armB: meMoving ? -Math.sin(me.step) : -0.4 });
    pal.pose = pose({ step: pal.step, stride: palMoving ? 1 : 0, lean: palMoving ? 1 : 0, crouch: palMoving ? 0 : 1,
      armF: palMoving ? Math.sin(pal.step) : 0.9, armB: palMoving ? -Math.sin(pal.step) : -0.9 });
    for (const f of this.fans) f.pose = f.jump < 0.6 ? pose({ armF: 2.9, armB: -2.9 }) : pose({ crouch: 2, armF: 0.6, armB: -0.6 });
  }

  private finish() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.score > this.best;
    if (this.newBest) { this.best = this.score; localStorage.setItem('pg.basketball.best', String(this.best)); }
    sfx.jingle(this.score >= 14);
  }

  // ---- drawing ---------------------------------------------------------------
  private body(ctx: Ctx, p: Body) {
    const lift = p.jump < 0.45 ? Math.round(Math.sin((Math.PI * p.jump) / 0.45) * 7) : 0;
    const X = SX(p.x, p.y), Y = SY(p.x, p.y);
    drawShadow(ctx, X, Y);
    drawPuppet(ctx, X, Y - lift, p.f, p.look, p.pose);
  }
  private drawBall(ctx: Ctx) {
    const b = this.ball, X = SX(b.x, b.y), Y = SY(b.x, b.y, b.z);
    ctx.fillStyle = '#e8762c'; ctx.fillRect(X - 1, Y - 2, 3, 3); ctx.fillRect(X - 2, Y - 1, 5, 1);
    ctx.fillStyle = '#b8551c'; ctx.fillRect(X - 1 + (Math.floor(b.spin) % 3), Y - 1, 1, 1);
    ctx.fillStyle = '#f5a25a'; ctx.fillRect(X - 1, Y - 2, 1, 1);
  }
  private ballShadow(ctx: Ctx) {
    const b = this.ball;
    if (b.z < 2) return;
    ctx.fillStyle = 'rgba(30,30,24,0.3)'; ctx.fillRect(SX(b.x, b.y) - 1, SY(b.x, b.y), 3, 1);
  }
  /** The pole, the arm and the glass. */
  private stand(ctx: Ctx) {
    box(ctx, -57, -55, -1, 1, 0, 40, '#4a5560', '#3a444d', '#2e363d');
    box(ctx, -55, BOARD_X, -0.5, 0.5, 37, 39, '#4a5560', '#3a444d', '#2e363d');
    wallY(ctx, BOARD_X, -9, 9, 28, 43, (y, z) => {
      if (z === 28 || z === 42 || Math.abs(y) >= 8.5) return '#e9e6de';
      if ((Math.abs(y) === 3 && z >= 34 && z <= 39) || ((z === 34 || z === 39) && Math.abs(y) <= 3)) return '#d9463a';
      return '#f7f6f1';
    });
  }
  private rim(ctx: Ctx, front: boolean) {
    const sway = Math.sin(this.now * 30) * this.netSway;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, x = RIM[0] + Math.cos(a) * RIM_R, y = RIM[1] + Math.sin(a) * RIM_R;
      if ((depth(x, y) > depth(RIM[0], RIM[1])) !== front) continue;
      // the net: a few white strands tapering down
      ctx.fillStyle = '#f4f1e8';
      for (let z = 1; z < 7; z++) {
        if ((i + z) % 2) continue;
        const k = 1 - z * 0.06;
        ctx.fillRect(SX(RIM[0] + (x - RIM[0]) * k + sway * 0.6, RIM[1] + (y - RIM[1]) * k), SY(RIM[0] + (x - RIM[0]) * k, RIM[1] + (y - RIM[1]) * k, RIM[2] - z), 1, 1);
      }
      ctx.fillStyle = '#e0502e'; ctx.fillRect(SX(x, y), SY(x, y, RIM[2]), 1, 1);
    }
  }

  /** The two needles, drawn above the shooter. */
  private meters(ctx: Ctx) {
    const X = SX(this.me.x, this.me.y), Y = SY(this.me.x, this.me.y) - 32;
    const aimV = this.phase === 'aim' ? this.needle(this.t) : this.aim;
    // aim: a bar across
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 17, Y - 1, 35, 5);
    ctx.fillStyle = '#e9e6de'; ctx.fillRect(X - 16, Y, 33, 3);
    ctx.fillStyle = '#9fd36a'; ctx.fillRect(X - 3, Y, 7, 3);
    ctx.fillStyle = '#5aa33a'; ctx.fillRect(X - 1, Y, 3, 3);
    ctx.fillStyle = '#d9463a'; ctx.fillRect(X + Math.round(aimV * 15), Y - 2, 1, 7);
    if (this.phase !== 'power') return;
    // power: a bar up the side
    const pv = this.needle(this.t + 0.5), PX = X + 21, PY = Y + 7;
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(PX - 1, PY - 31, 5, 33);
    ctx.fillStyle = '#e9e6de'; ctx.fillRect(PX, PY - 30, 3, 31);
    ctx.fillStyle = '#9fd36a'; ctx.fillRect(PX, PY - 18, 3, 7);
    ctx.fillStyle = '#5aa33a'; ctx.fillRect(PX, PY - 16, 3, 3);
    ctx.fillStyle = '#d9463a'; ctx.fillRect(PX - 2, PY - 15 - Math.round(pv * 15), 7, 1);
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    // where the shots are taken from
    SPOTS.forEach(([x, y], i) => {
      const done = i < Math.floor(this.shot / PER_SPOT), cur = i === Math.floor(this.shot / PER_SPOT) && this.phase !== 'over';
      ctx.fillStyle = cur ? '#ffe66b' : done ? '#8f887a' : '#f4f1e8';
      ctx.fillRect(SX(x, y) - 1, SY(x, y), 3, 1);
    });
    this.ballShadow(ctx);

    const b = this.ball, list: { key: number; draw: () => void }[] = [];
    TREES.forEach(([x, y], i) => list.push({ key: depth(x, y), draw: () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); } }));
    list.push({ key: depth(-55, 0), draw: () => this.stand(ctx) });
    for (const p of [this.me, this.pal, ...this.fans]) list.push({ key: depth(p.x, p.y), draw: () => this.body(ctx, p) });
    // the ball sorts with the hoop: behind the front of the rim when it is dropping through it
    const nearHoop = Math.hypot(b.x - RIM[0], b.y - RIM[1]) < RIM_R + 1.5 && b.z > RIM[2] - 8 && b.z < RIM[2] + 4;
    list.push({ key: depth(RIM[0], RIM[1]) - 0.01, draw: () => this.rim(ctx, false) });
    list.push({ key: nearHoop ? depth(RIM[0], RIM[1]) : depth(b.x, b.y) + 0.3, draw: () => this.drawBall(ctx) });
    list.push({ key: depth(RIM[0], RIM[1]) + 0.01, draw: () => this.rim(ctx, true) });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    if (this.phase === 'aim' || this.phase === 'power') this.meters(ctx);

    drawText(ctx, `${this.score}`, HX(), 34, '#3b3b3b', { scale: 2, center: true });
    for (let i = 0; i < SHOTS; i++) {                                 // one pip a ball
      ctx.fillStyle = i < this.shot ? '#8f887a' : '#e8762c';
      ctx.fillRect(HX() - SHOTS * 2 + i * 4, 50, 3, 3);
    }
    drawMsg(ctx, this.msg);
    if (this.phase === 'over') {
      drawText(ctx, `${this.makes} OF ${SHOTS} MADE`, HX(), 60, '#3b3b3b', { center: true });
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const sc = `${this.score} pts  ·  ball ${Math.min(this.shot + 1, SHOTS)}/${SHOTS}`;
    if (this.phase === 'over') return `${this.score} pts  ·  ${this.makes}/${SHOTS} made  ·  best ${this.best}  ·  click to play again`;
    if (this.phase === 'aim') return `${sc}  ·  click to stop the aim in the green`;
    if (this.phase === 'power') return `${sc}  ·  click to stop the power in the green`;
    return `${sc}  ·  best ${this.best}`;
  }
}

export const basketballGame: GameEntry = {
  id: 'basketball', label: 'Basketball',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Basketball()), focus: [128, 336] }],
};
