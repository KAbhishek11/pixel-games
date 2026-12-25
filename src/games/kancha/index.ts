import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, setView, hash, vnoise, rand, clamp, lerp, type Cam } from '../../engine/iso';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, type Msg } from '../../engine/island';
import { SKIN, shade } from '../cricket/venue';

/**
 * Kancha: glass marbles in a ring scratched in the dust. You shoot from below
 * the ring and a friend from above. First click stops the swinging line, the
 * second lets the finger go: the further back it is bent, the harder the shot.
 * A marble knocked out of the ring is yours to keep, and earns another go.
 * Three rings, with more marbles and a friend with a better eye each time.
 * Seen from close above: world x runs across the screen, y toward the viewer.
 */
type Ctx = CanvasRenderingContext2D;
const CAM: Cam = { ax: 1, ay: 0, bx: 0, by: 0.66, ox: 240, oy: 208 };
const RING = 60, LINE_Y = 86;                      // the ring, and how far from its middle you shoot
const R = 5, RS = 6;                               // a marble, and the bigger one you shoot with
const MU = 75, ROUGH = 2.6;                        // rolling friction, and how much more there is outside the ring
const V0 = 30, V1 = 225;
const TURNS = 4, SLOW = 10;                        // turns each on one ring; seconds before a turn is lost
const SWING = 0.52;                                // how far the aiming line swings either side of straight on
const COUNT = [6, 7, 9];
const ISLAND = slab(140, 146, 1, 4);
const H = 1 / 120;

const DUST = ['#e3c08c', '#dab37d', '#cfa56e', '#c2975f'];
function groundColor(x: number, y: number, px: number, py: number): string {
  const n = vnoise(px * 0.04, py * 0.05, 8), h = hash(px, py, 6), v = ISLAND(x, y, px, py);
  if (v > 0.86 + (n - 0.5) * 0.12) return grass(px, py);
  const r = Math.hypot(x, y), wob = (vnoise(Math.atan2(y, x) * 5 + 20, 3, 4) - 0.5) * 1.6;
  const d = r - RING - wob;
  if (Math.abs(d) < 1.1) return h < 0.25 ? '#8f6638' : '#7d5830';                      // the scratched groove
  if (d > 0 && d < 2.6) return '#efd3a4';                                              // and the dust thrown up beside it
  for (const s of [-1, 1]) if (Math.abs(y - s * LINE_Y) < 0.9 && Math.abs(x) > 12 && Math.abs(x) < 26) return '#8f6638';
  if (h > 0.996) return '#8a7458';                                                     // grit
  let i = r < RING ? 0 : 1;
  if (n > 0.7) i--; else if (n < 0.27) i++;
  if (h < 0.08) i++;
  return DUST[clamp(i, 0, 3)];
}
let cached: HTMLCanvasElement | null = null;
const buildScene = () => (setView(CAM), cached ??= paintIsland(ISLAND, groundColor));

// ---- the marbles ----
interface Ball { x: number; y: number; vx: number; vy: number; r: number; c: number; roll: number; out: boolean; gone: number }
const GLASS: [string, string][] = [['#3f8fd6', '#d8f0ff'], ['#3fa85a', '#f3ef8a'], ['#8a55c4', '#ffc0e4'], ['#e07a2c', '#fff0b8'],
  ['#2fa8a0', '#ffffff'], ['#c8487e', '#ffd9a0'], ['#5a6fd0', '#ffb070'], ['#7ba83a', '#ffffff'], ['#b0823a', '#fff3c4']];
const YOURS: [string, string] = ['#e8edf2', '#3f7fc4'], FRIENDS: [string, string] = ['#33343c', '#e8574a'];
function drawBall(ctx: Ctx, X: number, Y: number, r: number, [base, swirl]: [string, string], roll = 0) {
  X = Math.round(X); Y = Math.round(Y);
  ctx.fillStyle = 'rgba(60,36,12,0.35)'; ctx.fillRect(X - r + 2, Y + 1, r * 2 + 1, 2);     // it sits on its shadow
  const dark = shade(base, 0.62), lite = shade(base, 1.35);
  Y -= r - 1;
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j);
    if (d > r + 0.2) continue;
    const band = Math.abs(j * 0.8 - i * 0.6 - Math.sin(roll) * r * 0.7);                   // the twist of colour inside
    ctx.fillStyle = d > r - 0.8 ? dark : band < 1.1 && d < r - 1.2 ? swirl : i + j > r * 0.7 ? lite : base;
    ctx.fillRect(X + i, Y + j, 1, 1);
  }
  ctx.fillStyle = '#ffffff'; ctx.fillRect(X - (r >> 1) - 0, Y - (r >> 1) - 1, 2, 2);
}

/** Move everything on by one short step. Touches nothing but the balls, so the friend can try shots out in his head. */
function step(balls: Ball[], hit?: (v: number) => void): boolean {
  let moving = false;
  for (const b of balls) {
    const v = Math.hypot(b.vx, b.vy);
    if (v === 0) continue;
    const slow = MU * (Math.hypot(b.x, b.y) > RING ? ROUGH : 1) * H, k = v <= slow ? 0 : (v - slow) / v;
    b.vx *= k; b.vy *= k; b.x += b.vx * H; b.y += b.vy * H; b.roll += v * H * 0.12;
    if (k > 0) moving = true;
    if (!b.out && Math.hypot(b.x, b.y) > RING + 1) b.out = true;
  }
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), gap = a.r + b.r;
    if (d >= gap || d === 0) continue;
    const nx = dx / d, ny = dy / d, ma = a.r ** 3, mb = b.r ** 3, push = gap - d;
    a.x -= nx * push * mb / (ma + mb); a.y -= ny * push * mb / (ma + mb);
    b.x += nx * push * ma / (ma + mb); b.y += ny * push * ma / (ma + mb);
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rel <= 0) continue;
    const J = 1.93 * rel / (1 / ma + 1 / mb);
    a.vx -= J / ma * nx; a.vy -= J / ma * ny; b.vx += J / mb * nx; b.vy += J / mb * ny;
    moving = true;
    hit?.(rel);
  }
  return moving;
}

type Phase = 'set' | 'aim' | 'power' | 'roll' | 'next' | 'over';
type Side = 0 | 1;                                 // 0 you, 1 the friend

class Kancha implements Game {
  private bg = buildScene();
  private phase: Phase = 'set';
  private t = 0; private now = 0; private acc = 0; private quiet = 9;
  private ring = 0; private side: Side = 0; private turns = [0, 0];
  private kept = [0, 0]; private here = [0, 0];    // marbles won in all, and off this ring
  private pots: [number[], number[]] = [[], []];   // the colours each has won
  private balls: Ball[] = [];
  private shot: Ball | null = null; private shotCol = YOURS;
  private aim = 0; private pow = 0; private sweep0 = 0; private wonNow = 0;
  private plan = { a: 0, p: 0.8 };
  private msg: Msg | null = null;
  private best = Number(localStorage.getItem('pg.kancha.best') ?? 0);
  private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');

  constructor() { this.newRing(0); }

  private newRing(i: number) {
    this.ring = i; this.here = [0, 0]; this.turns = [0, 0];
    this.balls = [];
    const n = COUNT[i], spin = rand(0, 6.28);
    for (let k = 0; k < n; k++) {
      // a loose ring of them with some in the middle; later rings are spread wider
      const inner = k < Math.floor(n / 3), m = inner ? Math.floor(n / 3) : n - Math.floor(n / 3), a = spin + k / m * 6.283 + rand(-0.15, 0.15), r = inner ? 9 : 31 + i * 3 + rand(-3, 3);
      this.balls.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, r: R, c: (k * 2 + i * 3) % GLASS.length, roll: rand(0, 6), out: false, gone: 0 });
    }
    this.side = i % 2 ? 1 : 0;
    this.phase = 'set'; this.t = 0;
    this.msg = say(`RING ${i + 1}`, '#ffffff', sx(0, 0), sy(0, 0) - 50);
  }
  private get inRing() { return this.balls.filter((b) => !b.out); }
  /** Which way is straight at the middle: up the screen for you, down it for the friend. */
  private get ahead() { return this.side ? Math.PI / 2 : -Math.PI / 2; }
  private get from(): [number, number] { return [0, this.side ? -LINE_Y : LINE_Y]; }
  private swing(t: number) { return Math.sin(this.sweep0 + t * (1.15 + this.ring * 0.2)) * SWING; }
  private bend(t: number) { return (1 - Math.cos(t * (2.3 + this.ring * 0.25))) / 2; }

  private ready() {
    this.phase = 'aim'; this.t = 0; this.wonNow = 0; this.shot = null;
    this.sweep0 = rand(0, 6.28);
    const p = this.think(), err = this.side ? [0.30, 0.24, 0.19][this.ring] : 0.05;
    this.plan = { a: clamp(p.a + rand(-err, err), -SWING, SWING), p: clamp(p.p + rand(-0.1, 0.1), 0.3, 1) };
  }
  private launch(a: number, p: number): Ball {
    const [x, y] = this.from, v = lerp(V0, V1, p), ang = this.ahead + a;
    return { x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, r: RS, c: -1, roll: 0, out: true, gone: 0 };
  }
  /** Try a fan of shots on a copy of the ring and keep the one that knocks out most. */
  private think() {
    const [fx, fy] = this.from;
    let best = { a: 0, p: 0.8 }, top = -1;
    for (const b of this.inRing) for (const off of [-0.05, 0, 0.05]) for (const p of [0.7, 0.95]) {
      const a = Math.atan2(b.y - fy, b.x - fx) - this.ahead + off;
      const all = [this.launch(a, p), ...this.inRing.map((o) => ({ ...o }))];
      for (let k = 0; k < 500 && step(all); k++);
      const n = all.filter((o, i) => i && o.out).length + Math.random() * 0.3;
      if (n > top) { top = n; best = { a, p }; }
    }
    return best;
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.kept = [0, 0]; this.pots = [[], []]; this.newBest = false; this.newRing(0); }
      return;
    }
    if (this.side || this.t < 0.12) return;
    this.press();
  }
  private press() {
    if (this.phase === 'aim') { this.aim = this.side ? this.plan.a : this.swing(this.t); this.phase = 'power'; this.t = 0; sfx.blip(); }
    else if (this.phase === 'power') {
      this.pow = this.side ? this.plan.p : this.bend(this.t);
      this.shot = this.launch(this.aim, this.pow);
      this.shotCol = this.side ? FRIENDS : YOURS;
      this.phase = 'roll'; this.t = 0; this.acc = 0; sfx.marble(0.2);
    }
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.quiet += dt;
    this.msg = tickMsg(this.msg, dt, 1.3);
    for (const b of this.balls) if (b.out) b.gone += dt;
    switch (this.phase) {
      case 'set': if (this.t > 1.2) this.ready(); break;
      case 'aim':
        if (this.side) { if (this.t > 1.1) this.press(); break; }
        if (this.auto && this.t > 0.7 && Math.abs(this.swing(this.t) - this.plan.a) < 0.02) { this.press(); break; }
        if (this.t > SLOW) { this.msg = say('TOO SLOW', '#ffffff', sx(0, 0), sy(0, 0)); this.endTurn(false); }
        break;
      case 'power':
        if (this.side) { if (this.t > 0.7) this.press(); break; }
        if (this.auto && this.t > 0.3 && Math.abs(this.bend(this.t) - this.plan.p) < 0.05) { this.press(); break; }
        if (this.t > SLOW) this.press();
        break;
      case 'roll': this.roll(dt); break;
      case 'next':
        if (this.t < 0.7) break;
        if (this.inRing.length && Math.min(...this.turns) < TURNS) { this.balls = this.inRing; this.ready(); break; }
        if (this.t < 1.9) { if (this.msg === null && this.t < 1) this.ringSays(); break; }
        if (this.ring + 1 < COUNT.length) this.newRing(this.ring + 1); else this.over();
        break;
      case 'over': if (this.auto && this.t > 3) this.onClick(); break;
    }
  }
  private ringSays() {
    const [a, b] = this.here;
    this.msg = say(a > b ? 'YOUR RING!' : a < b ? 'FRIENDS RING' : 'EVEN', a > b ? '#ffe66b' : '#ffffff', sx(0, 0), sy(0, 0));
    if (a > b) sfx.cheer();
  }

  private roll(dt: number) {
    const all = [this.shot!, ...this.balls];
    let moving = true;
    for (this.acc += dt; this.acc >= H && moving; this.acc -= H) {
      const was = this.balls.map((b) => b.out);
      moving = step(all, (v) => { if (v > 8 && this.quiet > 0.03) { this.quiet = 0; sfx.marble(clamp(v / 120, 0.2, 1)); } });
      this.balls.forEach((b, i) => {
        if (!b.out || was[i]) return;
        this.wonNow++; this.kept[this.side]++; this.here[this.side]++; this.pots[this.side].push(b.c);
        this.msg = say(this.side ? 'FRIEND +1' : `+${this.wonNow}`, this.side ? '#ffffff' : '#ffe66b', sx(b.x, b.y), sy(b.x, b.y) - 8);
        sfx.catch();
      });
    }
    if (moving && this.t < 6) return;
    for (const b of this.balls) b.vx = b.vy = 0;
    if (this.wonNow > 1 && !this.side) sfx.cheer();
    this.endTurn(this.wonNow > 0);
  }
  private endTurn(again: boolean) {
    if (!again) { this.turns[this.side]++; this.side = this.side ? 0 : 1; }
    if (this.turns[this.side] >= TURNS && this.turns[this.side ? 0 : 1] < TURNS) this.side = this.side ? 0 : 1;
    this.phase = 'next'; this.t = 0;
  }
  private over() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.kept[0] > this.best;
    if (this.newBest) { this.best = this.kept[0]; localStorage.setItem('pg.kancha.best', String(this.best)); }
    sfx.dhol(this.kept[0] > this.kept[1]);
  }

  // ---- drawing ---------------------------------------------------------------
  /** A fat line with round ends, for fingers and arms. */
  private limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, r: number, col: string) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    ctx.fillStyle = col;
    for (let i = 0; i <= n; i++) {
      const x = Math.round(lerp(x0, x1, i / n)), y = Math.round(lerp(y0, y1, i / n));
      for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r + r * 0.8 - j * j)); ctx.fillRect(x - w, y + j, w * 2 + 1, 1); }
    }
  }
  /** The shooting hand: thumb planted in the dust, forefinger bent back like a bow behind the marble. */
  private hand(ctx: Ctx, side: Side, a: number, pull: number) {
    const X = sx(0, 0), Y = sy(0, side ? -LINE_Y : LINE_Y), up = side ? 1 : -1, skin = SKIN[side ? 1 : 0], dark = shade(skin, 0.68), mid = shade(skin, 0.86);
    const ca = Math.cos(side ? -a : a), sa = Math.sin(side ? -a : a);
    // local u runs along the shot, v to the right of it
    const at = (u: number, v: number): [number, number] => { const h = v * ca + u * sa, w = u * ca - v * sa; return [X + h * (side ? -1 : 1), Y + w * up * 0.95]; };
    const seg = (p: [number, number], q: [number, number], r: number, col: string) => { this.limb(ctx, ...at(...p), ...at(...q), r + 1, dark); this.limb(ctx, ...at(...p), ...at(...q), r, col); };
    const sleeve = side ? '#c9584c' : '#4f8fc0';
    seg([-34, 11], [-52, 18], 5, skin);                             // forearm, then the sleeve
    seg([-54, 19], [-62, 22], 7, sleeve);
    seg([-30, 2], [-19, -12], 2, mid);                              // thumb
    seg([-30, 8], [-33, 9], 8, skin);                               // palm
    for (const [u, v] of [[-22, 17], [-20, 12]]) seg([u - 6, v], [u, v], 2, mid);   // curled fingers
    const knee: [number, number] = [-19 - pull * 2, 5 + pull * 5], tip: [number, number] = [-9 - pull * 11, -pull * 2];
    seg([-26, 5], knee, 2, skin); seg(knee, tip, 2, skin);          // forefinger
  }
  /** Where the line you are aiming along first meets a marble. */
  private reach(a: number): number {
    const [x, y] = this.from, ux = Math.cos(this.ahead + a), uy = Math.sin(this.ahead + a);
    let to = 150;
    for (const b of this.inRing) {
      const dx = b.x - x, dy = b.y - y, along = dx * ux + dy * uy, off = Math.abs(dx * uy - dy * ux);
      if (along > 0 && off < R + RS) to = Math.min(to, along - Math.sqrt((R + RS) ** 2 - off * off));
    }
    return to;
  }
  private guide(ctx: Ctx, a: number) {
    const [x, y] = this.from, ux = Math.cos(this.ahead + a), uy = Math.sin(this.ahead + a), to = this.reach(a), hit = to < 150;
    ctx.fillStyle = this.phase === 'power' ? '#ffe66b' : '#ffffff';
    for (let d = 10 + (this.now * 10) % 5; d < to; d += 5) ctx.fillRect(Math.round(sx(x + ux * d, 0)), Math.round(sy(0, y + uy * d)) - 3, 2, 1);
    if (!hit) return;
    // a ghost of your marble where it would strike
    const X = sx(x + ux * to, 0), Y = sy(0, y + uy * to) - RS + 1;
    for (let i = 0; i < 26; i++) { const q = i / 26 * 6.283; ctx.fillRect(Math.round(X + Math.cos(q) * RS), Math.round(Y + Math.sin(q) * RS), 1, 1); }
  }
  /** Marbles won, lined up in the dust beside each player. */
  private pot(ctx: Ctx, side: Side) {
    const list = this.pots[side], x0 = side ? 40 : -100, y0 = side ? -82 : 80;
    list.forEach((c, i) => drawBall(ctx, sx(x0 + (i % 6) * 11, 0), sy(0, y0 + Math.floor(i / 6) * 15), 4, GLASS[c], i));
    drawText(ctx, side ? `FRIEND ${list.length}` : `YOU ${list.length}`, sx(x0 + 27, 0), sy(0, y0) - 17, '#6d4c28', { center: true });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.bg, 0, 0);
    this.pot(ctx, 0); this.pot(ctx, 1);
    const mine: Phase[] = ['aim', 'power'], busy = mine.includes(this.phase), side = this.side;
    const a = this.phase === 'aim' ? (side ? lerp(this.plan.a - 0.25, this.plan.a, clamp(this.t, 0, 1)) : this.swing(this.t)) : this.aim;
    if (busy && !side) this.guide(ctx, a);
    const list = [...this.balls.filter((b) => !b.out || b.gone < 0.7 || this.phase === 'roll' && (b.vx || b.vy)), ...(this.shot && (this.phase === 'roll' || this.phase === 'next') ? [this.shot] : [])].sort((p, q) => p.y - q.y);
    const col = side ? FRIENDS : YOURS;
    for (const b of list) {
      if (b.out && b.gone > 0.4 && Math.floor(b.gone * 14) % 2) continue;                 // picked up
      drawBall(ctx, sx(b.x, b.y), sy(b.x, b.y), b.r, b.c < 0 ? this.shotCol : GLASS[b.c], b.roll);
    }
    if (busy || this.phase === 'roll' && this.t < 0.45) {
      const pull = this.phase === 'power' ? (side ? this.plan.p * clamp(this.t / 0.6, 0, 1) : this.bend(this.t)) : 0;
      this.hand(ctx, side, a, this.phase === 'roll' ? -0.6 : pull);
      if (busy) { const [x, y] = this.from; drawBall(ctx, sx(x, y), sy(x, y), RS, col); }
      if (this.phase === 'power' && !side) {
        const X = Math.round(sx(-22, 0)), Y = Math.round(sy(0, LINE_Y)) + 22, h = Math.round(38 * pull);
        ctx.fillStyle = '#3a2a1c'; ctx.fillRect(X - 1, Y - 39, 8, 40);
        ctx.fillStyle = '#f0dcb4'; ctx.fillRect(X, Y - 38, 6, 38);
        ctx.fillStyle = pull > 0.75 ? '#e8574a' : pull > 0.4 ? '#f2a33a' : '#7ba83a'; ctx.fillRect(X, Y - h, 6, h);
        drawText(ctx, 'POWER', X + 3, Y + 4, '#ffffff', { center: true, outline: '#3a2a1c' });
      }
    }

    drawText(ctx, `${this.kept[0]} - ${this.kept[1]}`, HX(), 30, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, this.phase === 'over' ? 'YOU - FRIEND' : `RING ${this.ring + 1}/${COUNT.length}  ${side ? 'FRIENDS TURN' : 'YOUR TURN'}`, HX(), 44, '#5a5a5a', { center: true });
    drawMsg(ctx, this.msg, '#3a2a1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }
  status(): string {
    if (this.phase === 'over') return `marbles ${this.kept[0]}  ·  friend ${this.kept[1]}  ·  best ${this.best}  ·  click to play again`;
    const s = `ring ${this.ring + 1} of ${COUNT.length}  ·  marbles ${this.kept[0]}  ·  friend ${this.kept[1]}`;
    if (this.side) return `${s}  ·  friend is shooting`;
    if (this.phase === 'aim') return `${s}  ·  click to set the line`;
    if (this.phase === 'power') return `${s}  ·  click to flick when the power is high`;
    return s;
  }
}

export const kanchaGame: GameEntry = {
  id: 'kancha', label: 'Kancha',
  modes: [{ id: 'play', label: 'Play', create: () => (setView(CAM), new Kancha()), focus: [130, 350] }],
};
