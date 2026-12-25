import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, walk, faceTo, type Msg, type Walker } from '../../engine/island';
import { SKIN } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Seven stones (lagori, pitthu), six a side. One team knocks the pile down with
 * a ball and must stack it again, three of them fetching stones at a time. The
 * other six stand round them and throw the ball at whoever is stacking. They may
 * not run with it, so they pass, and a throw that misses goes to the man behind.
 *
 * Builder: click to throw at the pile, then click to make whoever is being
 * thrown at jump as the ring closes. Every tower rebuilt is a point.
 * Fielder: a builder can jump the ball unless he is bent over a stone, so click
 * when the line turns yellow. Six out stops the tower; the game ends when three
 * towers have been rebuilt.
 * World x runs down-right, y down-left, z up; the pile stands at the origin.
 */
type Ctx = CanvasRenderingContext2D;
type Side = 'build' | 'field';
type XY = [number, number];
const STONES = 7, TEAM = 6, AT_WORK = 3, LOSE = 3;
const LINE: XY = [44, 44];                         // where the pile is thrown at from
const HOMES: XY[] = [LINE, [57, 36], [36, 57], [60, 24], [24, 60], [64, 48]];   // the builders at the line
const POSTS: XY[] = [[-42, 42], [42, -42], [-52, 2], [2, -52], [54, -8], [-8, 54]];   // the fielders, all round
const DOWN = 1;                                    // seconds a builder who was hit stays down
const BALL_V = 112, FETCH_V = 46;
const AIR = 0.5, JUMP = 14, CLEAR = 6, LAND = 0.5; // a jump: seconds up, height, height that clears the ball, stumble after
const GATHER = 1.7;                                // fielding: seconds to gather a throw that was jumped
const HIT_PX = 5, CLEAN_PX = 2;                  // how near the middle of the pile a throw must be, in pixels
const ISLAND = slab(76, 76);
const TREES: [number, number, number, number][] = [[-66, -34, 0.75, 4], [-30, -68, 0.55, 12], [70, -44, 0.45, 21]];

const DUST = ['#e0bd86', '#d6b079', '#caa26c', '#b98f5c'];
function groundColor(x: number, y: number, px: number, py: number): string {
  const r = Math.hypot(x, y), n = vnoise(px * 0.05, py * 0.05, 8), h = hash(px, py, 6);
  if (Math.max(Math.abs(x), Math.abs(y)) > 60 + (n - 0.5) * 16) return grass(px, py);
  if (Math.abs(r - 11) < 0.6) return '#f4f1e8';                                       // the chalk ring round the pile
  if (Math.abs(x + y - LINE[0] - LINE[1] + 6) < 1 && Math.abs(x - y) < 26) return '#f4f1e8';   // the throwing line
  let i = r < 11 ? 0 : 1;
  if (n > 0.62) i--; else if (n < 0.35) i++;
  if (h < 0.06) i++; else if (h > 0.97) i--;
  return DUST[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  return (cached = { bg: paintIsland(ISLAND, groundColor), trees: TREES.map(([, , s, seed]) => makeTree(s, seed)) });
}

// ---- the stones: flat discs, widest at the bottom ----
const WIDE = [9, 9, 7, 7, 5, 5, 3], THICK = 2;
const ROCK: [string, string, string][] = [
  ['#a9a49a', '#8b867d', '#6d6962'], ['#c08a66', '#a06d4c', '#7f5439'], ['#b7b2a6', '#979287', '#77736a'],
  ['#94999e', '#767b81', '#5b6066'], ['#cb9a72', '#a97a55', '#865d3f'], ['#bdb8ac', '#9b968b', '#7a766c'], ['#a8a39f', '#87827e', '#686461'],
];
/** One stone with its underside resting z pixels above (X, Y). */
function drawStone(ctx: Ctx, i: number, X: number, Y: number) {
  const w = WIDE[i], x = X - (w >> 1), [a, b, c] = ROCK[i];
  ctx.fillStyle = b; ctx.fillRect(x, Y - THICK + 1, w, THICK - 1);
  ctx.fillStyle = c; ctx.fillRect(x + 1, Y, w - 2, 1); ctx.fillRect(x + w - 1, Y - THICK + 1, 1, THICK - 1);
  ctx.fillStyle = a; ctx.fillRect(x + 1, Y - THICK, w - 2, 1);
}

// ---- a builder's job. Several work at once, so each has a stone of his own ----
type Job = 'bench' | 'home' | 'go' | 'pick' | 'back' | 'wait' | 'place' | 'placed' | 'out';
interface Run { x: number; y: number; k: Job; b: number; s: number; home: XY }
const busy = (r: Run) => r.k === 'pick' || r.k === 'place';
const working = (r: Run) => r.k !== 'bench' && r.k !== 'home' && r.k !== 'out';
const carrying = (r: Run) => r.k === 'back' || r.k === 'wait' || r.k === 'place';
const KEEP = 7;                                    // he works beside the pile, not on it
/** Move one builder on by dt. Touches nothing but `r`, so a throw can look ahead along it. n = stones on the pile. */
function stepRun(r: Run, spots: XY[], n: number, dt: number, speed: number, bend: number, air: boolean) {
  if (r.k === 'bench' || r.k === 'out' || r.k === 'placed') return;
  if (r.k === 'wait') { if (r.s === n) { r.k = 'place'; r.b = 0; } return; }      // the wider stones go on first
  if (busy(r)) {
    if (air) return;                               // a jump interrupts the stone he is handling
    if ((r.b += dt) >= bend) { r.b = 0; r.k = r.k === 'pick' ? 'back' : 'placed'; }
    return;
  }
  let [tx, ty] = r.k === 'home' ? r.home : spots[r.s];
  if (r.k === 'back') { const d = Math.hypot(tx, ty) || 1; tx = tx / d * KEEP; ty = ty / d * KEEP; }
  const dx = tx - r.x, dy = ty - r.y, d = Math.hypot(dx, dy), st = speed * dt;
  if (d <= st) { r.x = tx; r.y = ty; r.b = 0; r.k = r.k === 'home' ? 'bench' : r.k === 'go' ? 'pick' : 'wait'; return; }
  r.x += dx / d * st; r.y += dy / d * st;
  if (Math.hypot(r.x, r.y) < KEEP - 0.5) {         // go round the pile
    const a = Math.atan2(r.y, r.x) + st / KEEP;
    r.x = Math.cos(a) * (KEEP - 0.5); r.y = Math.sin(a) * (KEEP - 0.5);
  }
}

interface Kid extends Walker { look: Look; pose: Pose }
interface Builder extends Run { f: 1 | -1; step: number; look: Look; pose: Pose; hop: number; down: number; seat: number }
type BallState = 'held' | 'wind' | 'throw' | 'past' | 'loose';
type Phase = 'aim' | 'toss' | 'play' | 'done' | 'over';
const redLook = (i: number): Look => ({ shirt: '#d9503f', shade: '#b03c2f', pants: '#34466e', skin: SKIN[(i + 1) % 5], hat: '#2a211c', hair: '#2a211c', shorts: true });
const blueLook = (i: number): Look => ({ shirt: '#3f7fc4', shade: '#2f629b', pants: '#4a4036', skin: SKIN[(i + 3) % 5], hat: '#1f1a17', hair: '#1f1a17', shorts: true });

class SevenStones implements Game {
  private s = buildScene();
  private phase: Phase = 'aim';
  private t = 0; private now = 0;
  private level = 0; private towers = 0; private outs = 0;
  private tries = 3;
  private mark = 0;                                // where the throw at the pile goes, pixels off its middle
  private spots: XY[] = [];                        // where each stone lies
  private n = STONES;                              // stones on the pile
  private fallen = 9;                              // seconds since the pile came down
  private team: Builder[] = [];
  private men: Kid[];
  private ball = { m: 'held' as BallState, x: 0, y: 0, z: 0, t: 0, T: 1, a: [0, 0, 0], b: [0, 0, 0] };
  private who = 0;                                 // which fielder has the ball, or is after it
  private victim: Builder | null = null;            // the builder being thrown at
  private wait = 0; private ringT = 1; private passes = 0;
  private steady = 0;                              // > 0 while a catcher gathers a throw that was jumped
  private jumped = false;
  private cheer = 9;
  private msg: Msg | null = null;
  private best: number; private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 0.25;

  constructor(private side: Side) {
    this.best = Number(localStorage.getItem(`pg.sevenstones.best.${side}`) ?? 0);
    this.men = POSTS.map(([x, y], i) => ({ x, y, f: faceTo(x, y, 0, 0), step: 0, look: blueLook(i), pose: pose() }));
    this.newTeam();
    this.newRound();
  }

  private get score() { return this.side === 'build' ? this.towers : this.outs; }
  private get speed() { return this.side === 'build' ? 30 : 22 + Math.min(34, this.level * 3); }
  private get bend() { return this.side === 'build' ? 0.45 : Math.max(0.14, 0.55 - this.level * 0.05); }
  private get left() { return this.team.filter((b) => b.k !== 'out').length; }
  private sweep(t: number) { return Math.sin(t * (1.9 + Math.min(1.2, this.level * 0.2))) * 26; }
  private height(b: Builder) { return b.hop < AIR ? 4 * JUMP * (b.hop / AIR) * (1 - b.hop / AIR) : 0; }

  private newTeam() {
    this.team = Array.from({ length: TEAM }, (_, i) => ({ x: 0, y: 0, k: 'bench' as Job, b: 0, s: 0, home: HOMES[i], f: 1 as const, step: 0, look: redLook(i + this.level), pose: pose(), hop: 9, down: 0, seat: -1 }));
  }
  private newRound() {
    this.phase = 'aim'; this.steady = 0; this.t = this.side === 'build' ? rand(0, 3) : 0; this.tries = 3;
    if (this.side === 'field') this.newTeam();
    this.spots = []; this.fallen = 9; this.n = STONES; this.victim = null;
    this.lineUp();
  }
  /** Everyone still in goes to the throwing line; the first of them has the ball. */
  private lineUp() {
    this.team.filter((b) => b.k !== 'out').forEach((b, i) => { b.home = HOMES[i]; [b.x, b.y] = b.home; b.k = 'bench'; b.hop = 9; b.f = faceTo(b.x, b.y, 0, 0); });
    Object.assign(this.ball, { m: 'held', x: LINE[0], y: LINE[1], z: 10, t: 0 });
  }
  private thrower() { return this.team.find((b) => b.k !== 'out'); }
  private shoot(m: BallState, to: number[], T: number) {
    const b = this.ball;
    b.m = m; b.a = [b.x, b.y, b.z]; b.b = to; b.t = 0; b.T = Math.max(0.05, T);
  }
  private flash(text: string, color: string, x = 0, y = 0, up = 34) { this.msg = say(text, color, sx(x, y), sy(x, y) - up, 2); }

  /** Where a builder will be when a ball thrown at him now gets there. */
  private lead(who: Builder): { r: Run; T: number } {
    const { x, y } = this.ball;
    let T = 0.4, r: Run = who;
    for (let k = 0; k < 3; k++) {
      r = { ...who };
      for (let s = 0; s < T; s += 1 / 60) stepRun(r, this.spots, this.n, 1 / 60, this.speed, this.bend, false);
      T = Math.hypot(r.x - x, r.y - y) / BALL_V;
    }
    return { r, T };
  }
  private launch() {
    const { r, T } = this.lead(this.victim!);
    this.shoot('throw', [r.x, r.y, 6], T);
    sfx.toss();
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.level = this.towers = this.outs = 0; this.newBest = false; this.newTeam(); this.newRound(); }
      return;
    }
    if (this.side === 'build') {
      if (this.phase === 'aim' && this.ball.m === 'held') this.toss(this.sweep(this.t));
      else if (this.ringLeft() !== null && this.victim!.hop > AIR + LAND) { this.victim!.hop = 0; sfx.step(2); }
    } else if (this.ready()) this.launch();
  }

  /** Fielding: is there a ball in hand and somebody to throw it at? */
  private ready() { return this.phase === 'play' && this.ball.m === 'held' && !!this.victim && this.steady <= 0; }

  private toss(mark: number) {
    this.mark = mark; this.phase = 'toss'; this.t = 0;
    this.shoot('throw', [mark / 2, -mark / 2, 9], 0.42);
    sfx.toss();
  }
  /** The ball reaches the pile. */
  private strike() {
    const off = Math.abs(this.mark);
    if (off > HIT_PX) {
      this.tries--;
      this.shoot('past', [this.mark / 2 - 40, -this.mark / 2 - 40, 2], 0.5);
      if (this.tries > 0) this.flash('MISSED', '#ffffff');
      return;
    }
    // the cleaner the hit, the further the ball runs on and the longer they take to fetch it
    const clean = off < CLEAN_PX, far = clean ? 62 : 36, turn = this.mark / HIT_PX * 14;
    this.roll(-far + turn, -far - turn);
    const a0 = rand(0, 6.28);
    this.spots = Array.from({ length: STONES }, (_, i) => {
      const a = a0 + i * 2.4 + rand(-0.25, 0.25), r = rand(19, 34);
      return [Math.cos(a) * r, Math.sin(a) * r] as XY;
    });
    this.fallen = 0; this.n = 0; this.passes = 0;
    this.phase = 'play'; this.t = 0;
    this.flash(clean ? 'CLEAN HIT!' : 'DOWN!', clean ? '#ffe66b' : '#ffffff');
    sfx.stonesFall(); sfx.cheer();
  }
  /** The ball runs loose to a spot; the nearest fielder goes after it. */
  private roll(x: number, y: number) {
    this.shoot('loose', [clamp(x, -62, 62), clamp(y, -62, 62), 1], 0.55);
    const [bx, by] = this.ball.b, d = this.men.map((m) => Math.hypot(m.x - bx, m.y - by));
    this.who = d.indexOf(Math.min(...d));
  }
  private settle() { this.ball.m = 'held'; this.ball.t = 0; this.wait = rand(0.3, 0.8) - Math.min(0.25, this.level * 0.05); }
  /** They may not run with the ball, so it goes from hand to hand. */
  private passTo(i: number) {
    const b = this.ball, m = this.men[i];
    this.who = i;
    this.shoot('past', [m.x, m.y, 10], Math.hypot(m.x - b.x, m.y - b.y) / BALL_V);
  }
  private passOn() {
    const b = this.ball, near = this.men.map((m, i) => ({ i, d: Math.hypot(m.x - b.x, m.y - b.y) })).filter((o) => o.i !== this.who).sort((p, q) => p.d - q.d);
    this.jumped = false; this.victim = null;
    this.passTo(near[Math.floor(rand(0, 4))].i);
    sfx.catch();
  }

  /** The throw reaches the builder it was meant for. */
  private arrive() {
    const b = this.ball, v = this.victim!, near = v.k !== 'out' && Math.hypot(v.x - b.x, v.y - b.y) < 7;
    if (this.side === 'field' && near && !busy(v)) v.hop = AIR * 0.4;               // he saw it coming
    if (near && this.height(v) < CLEAR) { this.struck(v); return; }
    // on to whoever stands behind him
    const vx = b.b[0] - b.a[0], vy = b.b[1] - b.a[1];
    let to = 0, top = -9;
    this.men.forEach((m, i) => { const d = Math.hypot(m.x - b.x, m.y - b.y) || 1, c = ((m.x - b.x) * vx + (m.y - b.y) * vy) / d; if (i !== this.who && c > top) { top = c; to = i; } });
    this.jumped = true; this.victim = null;
    this.passTo(to);
    if (this.side === 'field') this.flash('JUMPED IT', '#ffffff', v.x, v.y, 30);
  }
  private struck(v: Builder) {
    if (carrying(v)) this.dropStone(v);
    v.k = 'out'; v.down = 0.01; v.seat = TEAM - 1 - this.left; this.outs++; this.victim = null;
    this.flash('OUT!', this.side === 'field' ? '#ffe66b' : '#ff8a70', v.x, v.y, 26);
    sfx.bump();
    if (this.side === 'field') { sfx.cheer(); this.cheer = 0; } else if (this.left) sfx.groan();
    this.roll(v.x + rand(-12, 12), v.y + rand(-12, 12));
    if (!this.left) this.finish(this.side === 'field' ? 'ALL OUT!' : 'EVERYONE IS OUT', this.side === 'field');
  }
  private dropStone(v: Builder) {
    const d = Math.hypot(v.x, v.y) || 1, k = Math.max(1, 17 / d);
    this.spots[v.s] = [v.x * k, v.y * k];
  }

  private finish(text: string, good: boolean) {
    this.phase = 'done'; this.t = 0; this.victim = null;
    this.flash(text, good ? '#ffe66b' : '#ff8a70');
    if (good) { sfx.dhol(); sfx.cheer(true); this.cheer = 0; } else sfx.dhol(false);
  }
  private gameOver() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.score > this.best;
    if (this.newBest) { this.best = this.score; localStorage.setItem(`pg.sevenstones.best.${this.side}`, String(this.best)); }
    sfx.fullTime();
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.fallen += dt; this.cheer += dt;
    for (const b of this.team) { b.hop += dt; if (b.down) b.down += dt; }
    this.msg = tickMsg(this.msg, dt, 1.4);
    if (this.phase === 'over') { this.poses(); if (this.auto && this.t > 3) this.onClick(); return; }
    if (this.phase === 'done') {
      if (this.t > 1.9) {
        if (this.side === 'build' ? !this.left : this.towers >= LOSE) this.gameOver();
        else { this.level++; this.newRound(); }
      }
    }
    if (this.phase === 'aim') {
      if (this.side === 'field') { if (this.t > 1.1) this.toss(rand(-4, 4)); }
      else if (this.auto && this.t > 1 && this.ball.m === 'held' && Math.abs(this.sweep(this.t)) < 2) this.onClick();
    }
    if (this.phase === 'play' && this.fallen > 0.45) this.build(dt);
    this.moveBall(dt);
    this.moveMen(dt);
    this.poses();
  }

  /** Hand out the stones, then move every builder on. */
  private build(dt: number) {
    const taken = new Set(this.team.filter(working).map((b) => b.s));
    let next = this.n;
    while (taken.has(next)) next++;
    if (next < STONES && this.team.filter(working).length < AT_WORK) {
      const [x, y] = this.spots[next], free = this.team.filter((b) => b.k === 'bench' || b.k === 'home');
      free.sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y));
      if (free[0]) { free[0].k = 'go'; free[0].s = next; }
    }
    // the stone needed now is on the ground and nobody is free: someone waiting puts his down and goes for it
    if (!taken.has(this.n) && !this.team.some((b) => b.k === 'bench' || b.k === 'home' || b.s === this.n && working(b))) {
      const w = this.team.filter((b) => b.k === 'wait').sort((p, q) => q.s - p.s)[0];
      if (w) { this.dropStone(w); w.s = this.n; w.k = 'go'; }
    }
    for (const b of this.team) {
      if (b.k === 'out') continue;
      const ox = b.x, oy = b.y, was = b.k, air = b.hop < AIR;
      const slow = this.side === 'build' && !air && b.hop < AIR + LAND ? 0.4 : 1;
      stepRun(b, this.spots, this.n, dt, this.speed * slow, this.bend, air && this.side === 'build');
      const dx = b.x - ox, dy = b.y - oy;
      b.step += Math.hypot(dx, dy) * 0.35;
      if (Math.abs(dx - dy) > 0.05) b.f = dx - dy > 0 ? 1 : -1;
      else if (b.k === 'wait' || b.k === 'place' || b.k === 'bench') b.f = faceTo(b.x, b.y, 0, 0);
      if (was === 'pick' && b.k === 'back') sfx.stone();
      if (b.k === 'placed') { this.n++; b.k = 'home'; sfx.stone(); }
    }
    if (this.n >= STONES) { this.towers++; this.finish('SEVEN STONES!', this.side === 'build'); return; }
    if (this.auto) this.play();
  }
  /** Self-play, not perfect on purpose. */
  private play() {
    if (this.side === 'build') {
      const left = this.ringLeft();
      if (left !== null && left < this.autoAt && this.victim!.hop > AIR + LAND) { this.onClick(); this.autoAt = Math.random() < 0.12 ? 0.03 : rand(0.15, 0.35); }
    } else if (this.ready() && this.ball.t > 0.25 && this.hot() && Math.random() < 0.15) this.onClick();
  }

  /** Seconds until the ball gets to the builder it is meant for, or null if none is on its way. */
  private ringLeft(): number | null {
    const b = this.ball;
    if (this.phase !== 'play' || !this.victim) return null;
    if (b.m === 'wind') return this.wait + this.lead(this.victim).T;
    return b.m === 'throw' ? b.T - b.t : null;
  }
  /** Fielding: would a ball thrown now find him bent over a stone? */
  private hot() { return busy(this.lead(this.victim!).r); }
  /** The builder nearest the ball among those at work. */
  private pick(): Builder | null {
    const b = this.ball, d = (r: Builder) => Math.hypot(r.x - b.x, r.y - b.y);
    const up = this.team.filter(working).sort((p, q) => (p.k === 'wait' ? 99 : 0) + d(p) - (q.k === 'wait' ? 99 : 0) - d(q));
    return up[0] ?? null;
  }

  private moveBall(dt: number) {
    const b = this.ball;
    b.t += dt;
    if (b.m === 'held') this.steady = Math.max(0, this.steady - dt);
    if (b.m === 'throw' || b.m === 'past' || b.m === 'loose') {
      const u = Math.min(1, b.t / b.T), k = b.m === 'loose' ? 1 - (1 - u) ** 2 : u;
      b.x = lerp(b.a[0], b.b[0], k); b.y = lerp(b.a[1], b.b[1], k);
      b.z = lerp(b.a[2], b.b[2], k) + (b.m === 'loose' ? Math.abs(Math.sin(u * 9)) * 6 * (1 - u) : 0);
      if (u < 1) return;
      if (this.phase === 'toss') {
        if (b.m === 'past') sfx.pitch(0.6);          // a miss drops in the dirt behind the pile
        if (b.m === 'throw') this.strike();
        else if (this.tries > 0) { this.phase = 'aim'; this.t = 0; this.lineUp(); }   // thrown back for another go
        else {                                     // three misses cost a builder
          const v = this.thrower()!;
          v.k = 'out'; v.down = 0.01; v.seat = TEAM - 1 - this.left; this.outs++;
          if (this.left) { this.flash('THREE MISSES', '#ff8a70'); sfx.groan(); this.phase = 'aim'; this.t = 0; this.tries = 3; this.lineUp(); }
          else this.finish('EVERYONE IS OUT', false);
        }
      } else if (b.m === 'throw') { if (this.phase === 'play' && this.victim) this.arrive(); else this.passOn(); }
      else if (b.m === 'past') { sfx.catch(); this.settle(); if (this.jumped) this.steady = GATHER; }
      return;
    }
    if (this.phase !== 'play') return;
    if (this.side === 'field') {
      if (b.m !== 'held') return;
      if (!this.victim || !working(this.victim) || this.victim.k === 'wait') this.victim = this.pick();
      return;
    }
    if (b.m === 'held' && b.t > this.wait) {
      if (this.passes < 2 && Math.random() < 0.45) { this.passes++; this.passOn(); return; }
      const up = this.team.filter(working);
      if (!up.length) return;
      this.victim = Math.random() < 0.6 ? this.pick()! : up[Math.floor(rand(0, up.length))];
      this.passes = 0;
      this.wait = Math.max(0.35, 0.65 - this.level * 0.05); b.m = 'wind'; b.t = 0;
      this.ringT = this.wait + this.lead(this.victim).T;
    } else if (b.m === 'wind' && (this.wait -= dt) <= 0) this.launch();
  }

  private moveMen(dt: number) {
    const b = this.ball, idle = this.phase === 'aim' || this.phase === 'toss';
    this.men.forEach((m, i) => {
      const mine = i === this.who && !idle, has = mine && (b.m === 'held' || b.m === 'wind');
      let [tx, ty] = POSTS[i];
      if (mine && b.m === 'loose') [tx, ty] = b.b as unknown as XY;
      else if (has || mine && b.m === 'past') { tx = m.x; ty = m.y; }   // no running with the ball
      const moving = walk(m, tx, ty, FETCH_V, dt);
      m.pose = moving ? pose({ step: m.step, stride: 1, lean: 1, armF: Math.sin(m.step), armB: -Math.sin(m.step) }) : pose({ crouch: 1, armF: 0.6, armB: 0.3 });
      if (!moving) m.f = faceTo(m.x, m.y, b.x, b.y);
      if (this.phase === 'done' && this.n < STONES) m.pose = pose({ armF: 2.8, armB: -2.8 });
      if (!mine) return;
      if (b.m === 'loose' && !moving && b.t >= b.T) { this.settle(); this.victim = null; }
      if (b.m === 'held' || b.m === 'wind') {
        b.x = m.x; b.y = m.y; b.z = b.m === 'wind' ? 15 : 10;
        m.f = this.victim ? faceTo(m.x, m.y, this.victim.x, this.victim.y) : faceTo(m.x, m.y, 0, 0);
        m.pose = b.m === 'wind' ? pose({ armF: 1.2, armB: -2.4, lean: -1 }) : pose({ armF: this.steady > 0 ? 0.6 : 1.5, armB: 0.4, crouch: this.steady > 0 ? 3 : 1 });
      } else if (!moving && b.m === 'past') m.pose = pose({ armF: 1.5, armB: 1.4, crouch: 1 });   // hands out to catch
      else if (b.m === 'throw' && b.t < 0.25) m.pose = pose({ armF: 1.6, armB: -0.9, lean: 2 });
    });
  }

  private poses() {
    const first = this.thrower();
    for (const b of this.team) {
      const k = b.k;
      if (k === 'out') b.pose = b.down < DOWN ? pose({ crouch: 4, lean: 1, armF: 0.4, armB: -0.4 }) : pose({ crouch: 3, armF: 0.8, armB: 0.6 });
      else if (b === first && this.phase === 'aim') b.pose = pose({ armF: 2.4 + Math.sin(this.now * 3) * 0.2, armB: -0.3 });
      else if (b === first && this.phase === 'toss') b.pose = pose({ armF: 1.4, armB: -0.8, stride: 0.5, step: 1.5 });
      else if (this.phase === 'done' || this.phase === 'over') b.pose = this.n >= STONES ? pose({ armF: 2.9, armB: -2.9 }) : pose();
      else if (b.hop < AIR) b.pose = pose({ stride: 1, step: 1.6, armF: 2.5, armB: -2.5 });
      else if (busy(b)) b.pose = pose({ crouch: 3, lean: 2, armF: 0.9, armB: 0.7 });
      else if (k === 'bench') b.pose = pose({ armF: 0.3, armB: -0.3, crouch: this.phase === 'play' ? 1 : 0 });
      else if (k === 'wait') b.pose = pose({ armF: 1.4, armB: 1.4 });
      else if (k === 'back') b.pose = pose({ step: b.step, stride: 1, armF: 1.4, armB: 1.4 });
      else b.pose = pose({ step: b.step, stride: 1, lean: 1, armF: Math.sin(b.step), armB: -Math.sin(b.step) });
    }
  }

  // ---- drawing ---------------------------------------------------------------
  private drawKid(ctx: Ctx, k: Kid, z = 0, turn?: 'away' | 'toward') {
    drawShadow(ctx, SX(k.x, k.y), SY(k.x, k.y));
    drawPuppet(ctx, SX(k.x, k.y), SY(k.x, k.y) - Math.round(z), k.f, k.look, k.pose, turn);
  }
  private drawBuilder(ctx: Ctx, b: Builder) {
    const ready = this.phase === 'aim' || this.phase === 'toss', X = SX(b.x, b.y), Y = SY(b.x, b.y);
    const joy = this.phase === 'done' && this.n >= STONES ? Math.abs(Math.sin(this.now * 8 + b.home[0])) * 4 : 0, z = this.height(b) + joy;
    const stone = this.phase === 'play' && carrying(b), dy = b.k === 'place' ? 4 : 8;
    this.drawKid(ctx, b, z, ready ? 'away' : undefined);
    if (stone) drawStone(ctx, b.s, X + b.f * 4, Y - Math.round(z) - dy);
  }
  private drawBall(ctx: Ctx) {
    const b = this.ball, X = SX(b.x, b.y), G = SY(b.x, b.y), Y = G - Math.round(b.z);
    let dx = 0;
    if (b.m === 'held') dx = this.phase === 'aim' ? 4 : this.men[this.who].f * 6;
    else if (b.m === 'wind') dx = -this.men[this.who].f * 5;
    else { ctx.fillStyle = 'rgba(40,26,12,0.35)'; ctx.fillRect(X - 1, G, 3, 1); }
    ctx.fillStyle = '#6f7d1c'; ctx.fillRect(X + dx - 2, Y - 1, 5, 3); ctx.fillRect(X + dx - 1, Y - 2, 3, 5);
    ctx.fillStyle = '#dcec4e'; ctx.fillRect(X + dx - 1, Y - 1, 3, 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(X + dx - 1, Y - 1, 1, 1);
  }
  private dots(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, gap = 4) {
    const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, y1 - y0) / gap)), off = (this.now * 3) % 1;
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) { const u = (i + off) / n; ctx.fillRect(Math.round(lerp(x0, x1, u)), Math.round(lerp(y0, y1, u)), 1, 1); }
  }
  private arrow(ctx: Ctx, X: number, Y: number, col: string) {
    ctx.fillStyle = '#3a2a1c'; ctx.fillRect(X - 3, Y - 1, 7, 3); ctx.fillRect(X - 2, Y + 2, 5, 1); ctx.fillRect(X - 1, Y + 3, 3, 1);
    ctx.fillStyle = col; ctx.fillRect(X - 2, Y, 5, 1); ctx.fillRect(X - 1, Y + 1, 3, 1); ctx.fillRect(X, Y + 2, 1, 1);
  }

  /** Aim line, timing ring and throw line. */
  private guides(ctx: Ctx) {
    const b = this.ball, v = this.victim;
    if (this.side === 'build' && this.phase === 'aim' && b.m === 'held') {
      const m = this.sweep(this.t), col = Math.abs(m) <= HIT_PX ? '#ffe66b' : '#ffffff';
      const X = Math.round(sx(0, 0) + m), Y = SY(0, 0);
      this.dots(ctx, SX(...LINE), SY(...LINE) - 20, X, Y + 6, col);
      this.arrow(ctx, X, Y - STONES * THICK - 9, col);
    }
    const left = this.side === 'build' ? this.ringLeft() : null;
    if (left !== null && v && v.hop > AIR) {
      const now = left < AIR * 0.8, R = 9 + 20 * clamp(left / this.ringT, 0, 1), col = now ? '#ffe66b' : '#ffffff';
      const X = SX(v.x, v.y), Y = SY(v.x, v.y) - 8;
      ctx.fillStyle = col;
      const n = Math.round(R * 5);
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ctx.fillRect(Math.round(X + Math.cos(a) * R), Math.round(Y + Math.sin(a) * R), 1, 1); }
      this.arrow(ctx, X, Y - 17, col);
    }
    if (this.side === 'field' && v && this.ready()) {
      const { r } = this.lead(v), hot = busy(r), X = SX(r.x, r.y), Y = SY(r.x, r.y) - 6;
      this.dots(ctx, SX(b.x, b.y) + this.men[this.who].f * 8, SY(b.x, b.y) - 10, X, Y, hot ? '#ffe66b' : 'rgba(255,255,255,0.75)', hot ? 3 : 5);
      this.arrow(ctx, SX(v.x, v.y), SY(v.x, v.y) - 24, hot ? '#ffe66b' : '#ffffff');
      if (hot) { ctx.fillStyle = '#ffe66b'; for (const [i, j] of [[-7, -9], [6, -9], [-7, 5], [6, 5]]) { ctx.fillRect(X + i - (i > 0 ? 2 : 0), Y + j, 4, 1); ctx.fillRect(X + i + (i > 0 ? 1 : 0), Y + j - (j > 0 ? 3 : 0), 1, 4); } }
    }
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    const list: { key: number; draw: () => void }[] = [];
    const add = (x: number, y: number, draw: () => void) => list.push({ key: depth(x, y), draw });
    TREES.forEach(([x, y], i) => add(x, y, () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); }));
    // a low mud wall at the back; whoever is out sits along it
    add(-66, -60, () => box(ctx, -66, -60, -30, 24, 0, 7, '#d8b88a', '#b8946a', '#a58058'));
    // the pile, and the stones still lying about
    const n = this.n, drop = clamp(this.fallen / 0.45, 0, 1);
    add(0, 0, () => {
      ctx.fillStyle = 'rgba(40,26,12,0.3)'; ctx.fillRect(SX(0, 0) - 5, SY(0, 0) + 1, 11, 1);
      for (let i = 0; i < n; i++) drawStone(ctx, i, SX(0, 0) + (i % 3 === 1 ? 1 : 0), SY(0, 0) - i * THICK);
    });
    const inHand = new Set(this.team.filter(carrying).map((b) => b.s));
    this.spots.forEach(([x, y], i) => {
      if (i < n || inHand.has(i)) return;
      const X = x * drop, Y = y * drop, z = lerp(i * THICK, 0, drop) + Math.sin(drop * Math.PI) * 12;
      add(X, Y - 1, () => {
        ctx.fillStyle = 'rgba(40,26,12,0.3)'; ctx.fillRect(SX(X, Y) - (WIDE[i] >> 1), SY(X, Y) + 1, WIDE[i] + 1, 1);
        drawStone(ctx, i, SX(X, Y), SY(X, Y) - Math.round(z));
      });
    });
    for (const b of this.team) {
      if (b.k !== 'out') add(b.x, b.y, () => this.drawBuilder(ctx, b));
      else if (b.down < DOWN) { if (Math.floor(b.down * 10) % 2 === 0) add(b.x, b.y, () => this.drawKid(ctx, b)); }
      else { const y = 18 - b.seat * 8; add(-54, y, () => drawPuppet(ctx, SX(-60, y), SY(-60, y), 1, b.look, b.pose)); }
    }
    this.men.forEach((m, i) => add(m.x, m.y, () => this.drawKid(ctx, m, this.cheer < 0.6 && this.side === 'field' && i !== this.who ? Math.abs(Math.sin(this.cheer * 10 + i)) * 3 : 0)));
    add(this.ball.x + 0.2, this.ball.y + 0.2, () => this.drawBall(ctx));
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();
    this.guides(ctx);

    drawText(ctx, `${this.score}`, HX(), 30, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, this.side === 'build' ? (this.score === 1 ? 'TOWER' : 'TOWERS') : 'OUT', HX(), 44, '#5a5a5a', { center: true });
    drawMsg(ctx, this.msg, '#3a2a1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const stones = `stones ${this.n} of ${STONES}`, left = `builders ${this.left}`;
    if (this.side === 'build') {
      if (this.phase === 'over') return `towers ${this.towers}  ·  best ${this.best}  ·  click to play again`;
      if (this.phase === 'aim' || this.phase === 'toss') return `towers ${this.towers}  ·  ${left}  ·  throws ${this.tries}  ·  click to throw when the arrow is over the stones`;
      return `${stones}  ·  ${left}  ·  click to jump as the ring closes`;
    }
    if (this.phase === 'over') return `out ${this.outs}  ·  best ${this.best}  ·  click to play again`;
    return `${stones}  ·  ${left}  ·  towers lost ${this.towers} of ${LOSE}  ·  click to throw when the line turns yellow`;
  }
}

const mode = (id: Side, label: string) => ({ id, label, create: () => (setView('iso'), new SevenStones(id)), focus: [136, 344] as [number, number] });
export const sevenStonesGame: GameEntry = {
  id: 'sevenstones', label: 'Seven Stones',
  modes: [mode('build', 'Builder'), mode('field', 'Fielder')],
};
