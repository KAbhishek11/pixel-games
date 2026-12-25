import type { Game, GameEntry } from '../../engine/types';
import { W, sx, sy, setView, rand, clamp, lerp, HX } from '../../engine/iso';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText, textPixels, textWidth } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { STUMPS, groundVenue } from './ground';
import { gullyVenue } from './gully';
import type { Venue } from './venue';

type Mode = 'bat' | 'bowl';
type Phase = 'wait' | 'aim' | 'runup' | 'flight' | 'play' | 'between' | 'over';
type ShotKind = 'six' | 'four' | 'runs' | 'block' | 'caught';
type Pt = [number, number];

// ---- tuning -----------------------------------------------------------------
const BALLS = 12, WICKETS = 3, TARGET = 16;
const G = 320;              // gravity, world units / s^2
const FRICTION = 90;        // rolling deceleration
const RUNUP = 1.05;         // seconds
const REL_X = -44, REL_Y = 5, REL_Z = 14;   // ball release point
const HIT_X = 37;           // where bat meets ball
const KEEPER_X = 60;
const SWING_LEAD = 0.05;    // click -> bat reaches the ball
// batting timing windows (seconds off perfect)
const T_SIX = 0.032, T_FOUR = 0.07, T_TWO = 0.095, T_ONE = 0.12, T_EDGE = 0.17;

interface Ent {
  x: number; y: number; z: number; hop: number; back?: boolean;
  home: Pt; path: Pt[]; speed: number;
  look: Look; pose: Pose; facing: 1 | -1; rest: 1 | -1;
  moving: boolean;
}
const ent = (x: number, y: number, look: Look, rest: 1 | -1, speed = 62): Ent =>
  ({ x, y, z: 0, hop: 0, home: [x, y], path: [], speed, look, pose: pose(), facing: rest, rest, moving: false });

interface Ball {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  state: 'none' | 'air' | 'held'; holder: Ent | null; bounced: boolean;
}
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; color: string }
interface Popup { text: string; x: number; y: number; t: number; color: string; scale: number }

// bowling: what the CPU batter does with each length. [label, W, dot, 1, 2, 4, 6]
const ZONES: [number, string, number[]][] = [
  [40, 'FULL TOSS', [3, 7, 15, 10, 35, 30]],
  [30, 'YORKER!', [30, 40, 18, 2, 8, 2]],
  [16, 'TOO FULL', [6, 10, 22, 14, 33, 15]],
  [0, 'GOOD LENGTH', [20, 45, 20, 5, 8, 2]],
  [-999, 'TOO SHORT', [6, 18, 18, 12, 26, 20]],
];

export class Cricket implements Game {
  private runs = 0; private wkts = 0; private balls = 0;
  private best = 0; private newBest = false;
  private phase: Phase = 'wait'; private t = 0; private now = 0;
  private waitFor = 1;

  private ball: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, state: 'none', holder: null, bounced: false };
  private tArrive = 0;
  private contactAt: number | null = null;   // batting: when the bat gets there
  private pending: (() => void) | null = null;
  private swingAt: number | null = null;      // swing animation start
  private swung = false;
  private missTag: string | null = null;
  private edged = false;
  private shot: { kind: ShotKind; n: number; T?: number; catcher?: Ent } | null = null;
  private chaser: Ent | null = null;
  private brokenAt: number | null = null;
  private swapEnds = false; private lastWicket = false; private freshBatter = 0;

  // bowling
  private markerX = 0; private markerPhase = Math.random(); private locked = false;
  private ai: { out: 'bowled' | 'miss' | ShotKind; n: number; done: boolean } | null = null;
  private zoneLabel: string | null = null;

  private umpSig: 'out' | 'four' | 'six' | null = null; private umpT = 0;
  private cheerT = 0; private celebT = 0;

  private bowler: Ent; private batter: Ent; private non: Ent; private keeper: Ent; private umpire: Ent;
  private fielders: Ent[]; private crowd: Ent[];
  private particles: Particle[] = []; private popups: Popup[] = [];
  /** Dev aid: plays itself when the URL has ?auto */
  private auto = new URLSearchParams(location.search).has('auto');
  private autoJitter = 0;

  private v: Venue;

  constructor(private mode: Mode, venue: 'ground' | 'gully' = 'ground') {
    this.v = venue === 'gully' ? gullyVenue() : groundVenue();
    const { field, bat, umpire } = this.v.kits(mode);
    this.bowler = ent(-100, 6, field(0), 1, 70);
    this.keeper = ent(KEEPER_X, 0, field(1), -1);
    this.batter = ent(40, -5, bat(0), -1, 105);
    this.non = ent(-44, -8, bat(3), 1, 105);
    this.umpire = ent(-60, 0, umpire, 1);
    this.fielders = this.v.fielders.map(([x, y], i) => ent(x, y, field(i + 2), sx(x, y) < sx(40, 0) ? 1 : -1));
    this.crowd = this.v.spectators.map((p) => {
      const e = ent(p.x, p.y, p.look, sx(p.x, p.y) < sx(0, 0) ? 1 : -1);
      e.z = p.z ?? 0; e.back = p.back;
      return e;
    });
    this.best = Number(localStorage.getItem(this.v.bestKey) ?? 0);
    this.reset();
  }

  private reset() {
    this.runs = this.wkts = this.balls = 0;
    this.newBest = false; this.swapEnds = false; this.lastWicket = false;
    this.popups = [];
    this.startBall();
  }

  // ---- flow -----------------------------------------------------------------
  private startBall() {
    if (this.swapEnds) { [this.batter, this.non] = [this.non, this.batter]; this.swapEnds = false; }
    this.batter.home = [40, -5]; this.non.home = [-44, -8];
    this.batter.rest = -1; this.non.rest = 1;
    for (const e of [this.batter, this.non, this.bowler, this.keeper, ...this.fielders]) e.path = [e.home];
    if (this.lastWicket) { this.freshBatter = 0.7; this.batter.x = 40; this.batter.y = -5; this.lastWicket = false; }
    this.ball.state = 'none'; this.ball.holder = null;
    this.shot = null; this.chaser = null; this.pending = null; this.contactAt = null;
    this.swingAt = null; this.swung = false; this.missTag = null; this.edged = false;
    this.brokenAt = null; this.ai = null; this.locked = false; this.zoneLabel = null;
    this.phase = this.mode === 'bat' ? 'wait' : 'aim';
    this.t = 0; this.waitFor = rand(0.3, 0.9);
  }

  onClick() {
    if (this.phase === 'over') { if (this.t > 0.8) { sfx.blip(); this.reset(); } return; }
    if (this.mode === 'bowl') {
      if (this.phase === 'aim' && this.atHome(this.bowler)) {
        this.locked = true; this.phase = 'runup'; this.t = 0; sfx.blip();
      }
      return;
    }
    // batting: one swing per ball
    if ((this.phase === 'flight' || this.phase === 'runup') && !this.swung) {
      this.swung = true;
      this.swingAt = this.now;
      this.contactAt = this.now + SWING_LEAD;
      sfx.whoosh();
    }
  }

  private atHome(e: Ent) { return !e.path.length && Math.hypot(e.x - e.home[0], e.y - e.home[1]) < 1; }

  private release() {
    const b = this.ball;
    let bx: number, speed: number, line: number;
    if (this.mode === 'bat') {
      bx = rand(4, 34);
      speed = rand(105, 140) + Math.min(this.balls, 12) * 2;
      if (Math.random() < 0.18) speed = rand(84, 94);                 // slower ball
      line = Math.random() < 0.5 ? rand(-1.5, 1.5) : rand(3.5, 6);
    } else {
      bx = this.markerX; speed = 135;
      const zone = ZONES.find((z) => bx > z[0])!;
      this.zoneLabel = zone[1];
      const w = zone[2];
      let r = Math.random() * 100, k = 0;
      while (k < 5 && r >= w[k]) r -= w[k++];
      const out = k === 0 ? (Math.random() < 0.6 ? 'bowled' : 'caught')
        : k === 1 ? (Math.random() < 0.5 ? 'miss' : 'block')
        : k === 2 || k === 3 ? 'runs' : k === 4 ? 'four' : 'six';
      this.ai = { out, n: k === 3 ? 2 : 1, done: false };
      line = out === 'miss' ? rand(3.5, 5.5) : rand(-1.2, 1.2);
      if (bx > 40) this.popup(this.zoneLabel, sx(HIT_X, 0), sy(HIT_X, 0) - 34, '#fff');
    }
    const t1 = (bx - REL_X) / speed;
    b.x = REL_X; b.y = REL_Y; b.z = REL_Z;
    b.vx = speed; b.vz = (G * t1 * t1 / 2 - REL_Z) / t1;
    b.vy = (line - REL_Y) / ((bx - REL_X) / speed + Math.max(0, STUMPS - bx) / (speed * 0.9));
    b.state = 'air'; b.holder = null; b.bounced = false;
    this.tArrive = this.now + (bx < HIT_X ? t1 + (HIT_X - bx) / (speed * 0.9) : (HIT_X - REL_X) / speed);
    this.phase = 'flight'; this.t = 0;
    this.autoJitter = rand(-0.22, 0.22) * Math.random();
    sfx.step(1.8);                                                     // the front foot comes down as the arm goes over
  }

  /** Batting: the bat arrives. Timing against the ball decides everything. */
  private contact() {
    this.contactAt = null;
    const b = this.ball;
    if (this.phase !== 'flight' || b.state !== 'air' || this.edged) return;
    const d = this.now - this.tArrive, a = Math.abs(d);
    const phi = clamp(d / T_ONE, -1, 1) * 1.1 + rand(-0.25, 0.25);
    const side = Math.random() < 0.5 ? 1 : -1;
    let act: () => void;
    if (a < T_SIX) act = () => this.play('six', 0, rand(-0.9, 0.9));
    else if (a < T_FOUR) act = () => this.play('four', 0, phi);
    else if (a < T_ONE) act = () => this.play('runs', a < T_TWO ? 2 : 1, phi);
    else if (a < T_EDGE) {
      const r = Math.random();
      if (d > 0) {
        if (r < 0.45) act = () => this.edge();
        else if (r < 0.75) act = () => this.play('runs', 1, rand(2.2, 2.6) * side);
        else { this.missTag = 'LATE'; return; }
      } else if (r < 0.35) act = () => this.play('caught', 0, 0);
      else if (r < 0.75) act = () => this.play('runs', 1, rand(1.2, 1.5) * side);
      else act = () => this.play('block', 0, rand(-0.5, 0.5));
    } else { this.missTag = d < 0 ? 'EARLY' : 'LATE'; return; }
    // an early swing connects when the ball actually gets to the bat
    if (b.x >= HIT_X - 5) act(); else this.pending = act;
  }

  private edge() {
    const b = this.ball, T = 0.22;
    this.edged = true;
    b.vx = (KEEPER_X - b.x) / T; b.vy = (rand(-2, 2) - b.y) / T; b.vz = (8 - b.z) / T + G * T / 2;
    sfx.hit(0.2);
    this.popup('EDGE', sx(b.x, b.y), sy(b.x, b.y) - 26, '#fff');
  }

  /** Send the ball off the bat. phi: 0 = straight back past the bowler. */
  private play(kind: ShotKind, n: number, phi: number) {
    const b = this.ball;
    this.shot = { kind, n }; this.phase = 'play'; this.t = 0; this.pending = null;
    b.bounced = false; b.z = Math.max(b.z, 3);
    if (kind === 'caught') {
      const f = this.fielders[(Math.random() * Math.min(4, this.fielders.length)) | 0];
      const T = clamp(Math.hypot(f.x - b.x, f.y - b.y) / 105, 0.8, 1.5);
      b.vx = (f.x - b.x) / T; b.vy = (f.y - b.y) / T; b.vz = (10 - b.z) / T + G * T / 2;
      this.shot.T = T; this.shot.catcher = f;
      sfx.hit(0.5);
      return;
    }
    const dx = -Math.cos(phi), dy = Math.sin(phi);
    let sp = 22;
    if (kind === 'six') { sp = rand(180, 200); b.vz = 185; }
    else if (kind === 'four') { sp = 240; b.vz = 22; }
    else if (kind === 'runs') {
      sp = n === 1 ? 100 : 138; b.vz = 14;
      const stop = () => sp * sp / (2 * FRICTION);
      while (sp > 40 && !this.v.inRope(b.x + dx * stop(), b.y + dy * stop(), 0.92)) sp *= 0.92;
      const by = this.batter.y, ny = this.non.y;
      this.batter.path = n === 1 ? [[-40, by]] : [[-40, by], [40, by]];
      this.non.path = n === 1 ? [[40, ny]] : [[40, ny], [-44, ny]];
    } else b.vz = 6;
    b.vx = dx * sp; b.vy = dy * sp;
    if (kind === 'runs' || kind === 'four') {
      const px = b.x + dx * 60, py = b.y + dy * 60;
      this.chaser = this.fielders.reduce((m, f) =>
        Math.hypot(f.x - px, f.y - py) < Math.hypot(m.x - px, m.y - py) ? f : m);
    }
    sfx.hit(kind === 'six' ? 1 : kind === 'four' ? 0.8 : kind === 'runs' ? 0.5 : 0.15);
  }

  private bowled() {
    const b = this.ball;
    this.brokenAt = this.now;
    for (let i = 0; i < 6; i++) {
      this.particles.push({ x: STUMPS, y: rand(-2, 2), z: 8, vx: rand(10, 60), vy: rand(-30, 30), vz: rand(40, 110),
        life: 0.9, color: i < 2 ? '#f6ecc6' : '#d9c48c' });
    }
    b.vx *= 0.25; b.vy = rand(-20, 20); b.vz = 45;
    this.done(0, true, 'BOWLED!');
  }

  /** Ball is finished: book the result and move on. */
  private done(runs: number, wicket: boolean, label: string | null) {
    if (this.phase === 'between' || this.phase === 'over') return;
    this.runs += runs; this.balls++;
    if (wicket) { this.wkts++; this.lastWicket = true; }
    if (runs === 1 && this.shot?.kind === 'runs') this.swapEnds = true;
    this.phase = 'between'; this.t = 0;
    this.bowler.path = [this.bowler.home];
    const px = sx(this.batter.home[0], this.batter.home[1]), py = sy(40, -5) - 30;
    if (wicket) {
      this.umpSig = 'out'; this.umpT = 1.4; this.celebT = 1.3; this.cheerT = this.mode === 'bowl' ? 1.3 : 0;
      if (label === 'CAUGHT!') sfx.catch(); else sfx.wicket();
      if (this.mode === 'bowl') sfx.cheer(true); else sfx.boo();
      this.popup(label ?? 'OUT!', px, py, '#ffd9d0', 2);
    } else if (runs >= 4) {
      this.umpSig = runs === 6 ? 'six' : 'four'; this.umpT = 1.4;
      if (this.mode === 'bat') { this.cheerT = 1.4; sfx.cheer(runs === 6); } else sfx.groan();
      this.popup(runs === 6 ? 'SIX!' : 'FOUR!', px, py, runs === 6 ? '#ffe28a' : '#fff', 2);
    } else if (label) this.popup(label, px, py, '#fff');
  }

  private over(): boolean {
    return this.balls >= BALLS || this.wkts >= WICKETS || (this.mode === 'bowl' && this.runs >= TARGET);
  }

  // ---- simulation -----------------------------------------------------------
  update(dt: number) {
    this.now += dt; this.t += dt;
    const b = this.ball;

    switch (this.phase) {
      case 'wait':
        if (this.t > this.waitFor && this.atHome(this.bowler)) { this.phase = 'runup'; this.t = 0; }
        break;
      case 'aim': {
        const period = Math.max(0.95, 1.6 - this.balls * 0.05);
        this.markerPhase = (this.markerPhase + dt / period) % 1;
        this.markerX = -12 + 58 * (1 - Math.abs(2 * this.markerPhase - 1));
        if (this.auto && this.atHome(this.bowler) && this.t > 0.5 && Math.random() < 0.05) this.onClick();
        break;
      }
      case 'runup': {
        const u = clamp(this.t / RUNUP, 0, 1);
        const nx = lerp(-100, -46, u * (0.6 + 0.4 * u));
        const stride = Math.floor(this.bowler.pose.step / Math.PI);
        this.bowler.pose.step += (nx - this.bowler.x) * 0.3;
        if (Math.floor(this.bowler.pose.step / Math.PI) !== stride && u < 0.88) sfx.step(0.5 + 0.5 * u);
        this.bowler.x = nx; this.bowler.path = [];
        if (this.t >= RUNUP) this.release();
        break;
      }
      case 'flight': {
        const prevX = b.x;
        this.stepBall(dt);
        if (this.auto && this.mode === 'bat' && !this.swung && this.now >= this.tArrive - SWING_LEAD + this.autoJitter) this.onClick();
        if (this.contactAt !== null && this.now >= this.contactAt) this.contact();
        if (this.pending && b.x >= HIT_X - 5) { const p = this.pending; this.pending = null; p(); }
        if (this.phase !== 'flight') break;
        if (this.ai && !this.ai.done) {
          if (this.swingAt === null && this.ai.out !== 'miss' && this.now >= this.tArrive - 0.07) this.swingAt = this.now;
          if (b.x >= HIT_X) {
            this.ai.done = true;
            if (this.ai.out === 'miss' && Math.random() < 0.5) this.swingAt = this.now;
            if (this.ai.out !== 'bowled' && this.ai.out !== 'miss') {
              const wide = this.ai.out === 'runs' ? rand(-1.4, 1.4) : rand(-1, 1);
              this.play(this.ai.out, this.ai.n, wide);
              break;
            }
          }
        }
        if (!this.edged && prevX < STUMPS && b.x >= STUMPS && Math.abs(b.y) < 2.6 && b.z < 10) { this.bowled(); break; }
        if (b.x >= KEEPER_X - 3) {
          b.state = 'held'; b.holder = this.keeper;
          if (this.edged) this.done(0, true, 'CAUGHT!');
          else this.done(0, false, this.missTag);
        }
        break;
      }
      case 'play': {
        const s = this.shot!;
        const wasIn = this.v.inRope(b.x, b.y);
        if (b.state === 'air') this.stepBall(dt);
        if (s.kind === 'caught') {
          if (this.t >= s.T!) { b.state = 'held'; b.holder = s.catcher!; this.done(0, true, 'CAUGHT!'); }
        } else if (wasIn && !this.v.inRope(b.x, b.y)) {
          this.done(b.bounced ? 4 : 6, false, null);
        } else if (s.kind === 'block') {
          if (this.t > 0.5) this.done(0, false, null);
        } else if (s.kind === 'runs') {
          const c = this.chaser;
          const got = c && b.z < 6 && Math.hypot(c.x - b.x, c.y - b.y) < 4;
          if (got) { b.state = 'held'; b.holder = c; }
          if (got || (Math.hypot(b.vx, b.vy) < 6 && b.z < 1)) this.done(s.n, false, String(s.n));
        }
        if (this.t > 6) this.done(s.kind === 'runs' ? s.n : 0, false, null);
        break;
      }
      case 'between':
        if (b.state === 'air') this.stepBall(dt);
        if (this.t > 1.0 && !this.batter.path.length && !this.non.path.length) {
          if (this.over()) {
            this.phase = 'over'; this.t = 0;
            if (this.mode === 'bat') {
              this.newBest = this.runs > this.best;
              if (this.newBest) { this.best = this.runs; localStorage.setItem(this.v.bestKey, String(this.best)); }
              sfx.jingle(true);
            } else sfx.jingle(this.runs < TARGET);
          } else this.startBall();
        }
        break;
      case 'over':
        if (b.state === 'air') this.stepBall(dt);
        if (this.auto && this.t > 2) this.onClick();
        break;
    }

    // the fielder nearest the shot chases the ball
    if (this.chaser && (this.phase === 'play' || this.phase === 'between') && b.state === 'air' && this.v.inRope(b.x, b.y, 1.05)) {
      this.chaser.path = [[b.x, b.y]];
    }

    for (const e of [this.bowler, this.batter, this.non, this.keeper, this.umpire, ...this.fielders]) this.moveEnt(e, dt);
    this.updatePoses(dt);

    this.v.update?.(dt);
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vz -= G * dt; p.z += p.vz * dt;
      if (p.z < 0 && this.v.inField(p.x, p.y)) { p.z = 0; p.vz *= -0.4; p.vx *= 0.6; p.vy *= 0.6; }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.popups) p.t += dt;
    this.popups = this.popups.filter((p) => p.t < 1.2);
    this.umpT -= dt; this.cheerT -= dt; this.celebT -= dt; this.freshBatter -= dt;
  }

  private stepBall(dt: number) {
    const b = this.ball;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.vz -= G * dt; b.z += b.vz * dt;
    const w = this.v.walls;
    if (w && b.z < w.height) {   // houses: the ball comes back off the wall
      if (b.y < w.back && b.y > w.back - 9 && b.vy < 0) { b.y = w.back; b.vy *= -0.45; b.vx *= 0.8; sfx.thud(); }
      if (b.x < w.left && b.x > w.left - 9 && b.vx < 0) { b.x = w.left; b.vx *= -0.45; b.vy *= 0.8; sfx.thud(); }
    }
    if (b.z <= 0 && b.z > -6 && this.v.inField(b.x, b.y)) {
      b.z = 0;
      if (b.vz < -40) {
        const pitch = this.phase === 'flight';
        b.vz = -b.vz * (pitch ? 0.62 : 0.5);
        const k = pitch ? 0.9 : 0.85;
        b.vx *= k; b.vy *= k;
        sfx.pitch(pitch ? 1 : 0.6);
        for (let i = 0; i < 4; i++) {
          this.particles.push({ x: b.x, y: b.y, z: 0, vx: rand(-25, 25), vy: rand(-25, 25), vz: rand(20, 50),
            life: 0.3, color: pitch ? '#efe2ba' : '#b6cf7a' });
        }
        if (pitch && this.zoneLabel && !b.bounced) {
          this.popup(this.zoneLabel, sx(b.x, b.y), sy(b.x, b.y) - 16, '#fff');
        }
      } else {
        b.vz = 0;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 0) { const ns = Math.max(0, sp - FRICTION * dt); b.vx *= ns / sp; b.vy *= ns / sp; }
      }
      b.bounced = true;
    }
    if (b.z < -220) b.state = 'none';
  }

  private moveEnt(e: Ent, dt: number) {
    const tgt = e.path[0];
    e.moving = false;
    if (!tgt) { e.facing = e.rest; return; }
    const dx = tgt[0] - e.x, dy = tgt[1] - e.y, d = Math.hypot(dx, dy);
    const step = e.speed * dt;
    if (d <= step || d < 1e-6) { e.x = tgt[0]; e.y = tgt[1]; e.path.shift(); return; }
    e.x += dx / d * step; e.y += dy / d * step;
    e.pose.step += step * 0.3;
    e.moving = true;
    const sdx = dx - dy;
    if (Math.abs(sdx) > 0.2 * d) e.facing = sdx > 0 ? 1 : -1;
  }

  private updatePoses(dt: number) {
    const live = this.phase === 'runup' || this.phase === 'flight';
    const run = (e: Ent, bat: number | null = null): Pose => {
      const s = Math.sin(e.pose.step);
      return pose({ step: e.pose.step, stride: 1, armF: s * 1.1, armB: -s * 1.1, lean: 1, bat });
    };

    // bowler
    const bw = this.bowler;
    if (this.phase === 'runup') {
      const w = clamp((this.t - (RUNUP - 0.28)) / 0.28, 0, 1);
      const s = Math.sin(bw.pose.step);
      bw.pose = pose({ step: bw.pose.step, stride: 1, armB: -s * 1.1, lean: 1,
        armF: w > 0 ? lerp(-0.8, -3.44, w) : s * 1.1 });
      bw.facing = 1;
    } else if (this.phase === 'flight' && this.t < 0.3) {
      bw.x += (1 - this.t / 0.3) * 40 * dt;
      bw.pose = pose({ step: bw.pose.step + this.t * 8, stride: 0.6, lean: 2, armF: lerp(-3.44, -5.6, this.t / 0.3), armB: 1 });
    } else bw.pose = bw.moving ? run(bw) : pose({ step: bw.pose.step });

    // striker
    const bt = this.batter;
    if (bt.moving) bt.pose = run(bt, 0.7);
    else if (this.swingAt !== null) {
      const u = clamp((this.now - this.swingAt) / 0.2, 0, 1), e = u * u * (3 - 2 * u);
      bt.pose = pose({ step: bt.pose.step, crouch: 1, lean: 1, armF: lerp(-0.6, 1.9, e), armB: lerp(-0.2, 1.3, e), bat: lerp(-2.0, 2.6, e) });
    } else if (this.phase === 'flight' || (this.phase === 'runup' && this.t > RUNUP - 0.3)) {
      bt.pose = pose({ step: bt.pose.step, crouch: 1, lean: 1, armF: -0.5, armB: -0.1, bat: -2.0 });
    } else bt.pose = pose({ step: bt.pose.step, crouch: 1, lean: 1, armF: 0.5, armB: 0.25, bat: -0.15 });

    const ns = this.non;
    ns.pose = ns.moving ? run(ns, 0.7) : pose({ step: ns.pose.step, armF: 0.3, bat: 0.1 });

    // keeper and fielders
    const hands = this.celebT > 0;
    const jump = hands ? Math.abs(Math.sin(this.now * 14)) * 3 : 0;
    const kp = this.keeper;
    kp.hop = jump;
    kp.pose = hands ? pose({ armF: 3.0, armB: -3.0 })
      : kp.moving ? run(kp) : pose({ crouch: live ? 2 : 1, armF: 1.3, armB: 1.0, lean: 1 });
    for (const f of this.fielders) {
      f.hop = jump;
      const catching = this.shot?.catcher === f && this.phase === 'play';
      f.pose = hands || catching ? pose({ armF: 2.9, armB: -2.9 })
        : f.moving ? run(f) : pose({ step: f.pose.step, crouch: live ? 1 : 0, armF: live ? 0.7 : 0.15, armB: live ? 0.5 : -0.15 });
      if (!f.moving) f.rest = sx(f.x, f.y) < sx(40, 0) ? 1 : -1;
    }

    // umpire signals
    const um = this.umpire;
    um.pose = this.umpT <= 0 || !this.umpSig ? pose({ armF: 0.1, armB: -0.1 })
      : this.umpSig === 'out' ? pose({ armF: 3.0 })
      : this.umpSig === 'six' ? pose({ armF: 3.0, armB: -3.0 })
      : pose({ armF: 1.6 + Math.sin(this.now * 16) * 0.5 });

    this.crowd.forEach((c, i) => {
      const up = this.cheerT > 0;
      c.hop = up ? Math.abs(Math.sin(this.now * 12 + i * 1.3)) * 2 : 0;
      c.pose = up ? pose({ armF: 2.8, armB: -2.8 }) : pose();
    });
  }

  private popup(text: string, x: number, y: number, color: string, scale = 1) {
    x = clamp(x, textWidth(text, scale) / 2 + 2, W - textWidth(text, scale) / 2 - 2);
    this.popups.push({ text, x, y, t: 0, color, scale });
  }

  // ---- drawing --------------------------------------------------------------
  private drawEnt(ctx: CanvasRenderingContext2D, e: Ent) {
    const X = Math.round(sx(e.x, e.y)), Y = Math.round(sy(e.x, e.y, e.z));
    if (!e.z) drawShadow(ctx, X, Y);
    drawPuppet(ctx, X, Y - Math.round(e.hop), e.facing, e.look, e.pose);
  }

  draw(ctx: CanvasRenderingContext2D) {
    const v = this.v;
    const score = { runs: this.runs, wkts: this.wkts, balls: this.balls };
    ctx.drawImage(v.ground, 0, 0);
    for (const e of this.crowd) if (e.back) this.drawEnt(ctx, e);
    v.drawBack?.(ctx, this.now, score);

    // bowling aim marker on the pitch
    if (this.mode === 'bowl' && (this.phase === 'aim' || ((this.phase === 'runup' || this.phase === 'flight') && !this.ball.bounced))) {
      const mx = Math.round(sx(this.markerX, 0)), my = Math.round(sy(this.markerX, 0));
      const on = this.locked ? Math.floor(this.now * 12) % 2 === 0 : true;
      if (on) {
        ctx.fillStyle = this.locked ? '#b3202a' : '#5a3a22';
        ctx.fillRect(mx - 3, my - 2, 6, 1); ctx.fillRect(mx - 3, my + 2, 6, 1);
        ctx.fillRect(mx - 5, my - 1, 2, 1); ctx.fillRect(mx + 3, my - 1, 2, 1);
        ctx.fillRect(mx - 5, my + 1, 2, 1); ctx.fillRect(mx + 3, my + 1, 2, 1);
        ctx.fillRect(mx - 6, my, 1, 1); ctx.fillRect(mx + 5, my, 1, 1);
        ctx.fillStyle = '#fff'; ctx.fillRect(mx - 1, my, 2, 1);
      }
    }

    const list = v.props(ctx, this.now, score);
    const people = [this.bowler, this.batter, this.non, this.keeper, this.umpire, ...this.fielders, ...this.crowd];
    for (const e of people) {
      if (e.back) continue;
      if (e === this.batter && this.freshBatter > 0 && Math.floor(this.now * 14) % 2) continue;
      list.push({ key: e.x + e.y, draw: () => this.drawEnt(ctx, e) });
    }
    list.push({ key: -STUMPS, draw: () => (v.bowlerEnd === 'brick' ? this.drawBrick(ctx) : this.drawStumps(ctx, -STUMPS, null)) });
    list.push({ key: STUMPS, draw: () => this.drawStumps(ctx, STUMPS, this.brokenAt) });
    const b = this.ball;
    if (b.state !== 'none') {
      const h = b.holder;
      const bx = h ? h.x : b.x, by = h ? h.y : b.y, bz = h ? 12 + h.hop : b.z;
      list.push({ key: bx + by + 0.5, draw: () => this.drawBall(ctx, bx, by, bz) });
    }
    list.sort((a, c) => a.key - c.key);
    for (const d of list) d.draw();
    v.drawOver?.(ctx, this.now);

    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(sx(p.x, p.y)), Math.round(sy(p.x, p.y, p.z)), 1, 1);
    }
    for (const p of this.popups) {
      if (p.t > 0.95 && Math.floor(p.t * 20) % 2) continue;
      drawText(ctx, p.text, p.x, p.y - Math.min(1, p.t * 2.5) * 10, p.color, { scale: p.scale, outline: '#2a2a2a', center: true });
    }

    if (this.phase === 'over') {
      let title: string, sub: string;
      if (this.mode === 'bat') {
        title = `${this.runs}/${this.wkts}`;
        sub = this.newBest ? 'NEW BEST!' : `BEST ${this.best}`;
      } else {
        title = this.runs >= TARGET ? 'CPU WINS' : 'YOU WIN!';
        sub = `CPU ${this.runs}/${this.wkts} - TARGET ${TARGET}`;
      }
      drawText(ctx, title, HX(), 8, '#3b3b3b', { scale: 2, center: true });
      drawText(ctx, sub, HX(), 23, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 33, '#8a8a8a', { center: true });
    }
  }

  private drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, z: number) {
    const X = Math.round(sx(x, y)), Y = Math.round(sy(x, y, z));
    const v = this.v, w = v.walls;
    const m = X >= 0 && X < W && Y >= 0 && Y < v.ground.height ? v.mask[Y * W + X] : 0;
    if (w && (y < w.back || x < w.left)) {
      if (m === 3) return;                        // gone behind the houses
    } else if (z < 0) {
      if (m) return;                              // fallen off the far edge of the diorama
    } else if (v.inField(x, y)) {
      ctx.fillStyle = 'rgba(18,30,12,0.3)';
      ctx.fillRect(X, Math.round(sy(x, y)) + 1, 2, 1);
    }
    ctx.fillStyle = '#a81c26'; ctx.fillRect(X, Y - 1, 2, 2);
    ctx.fillStyle = '#ee6b6b'; ctx.fillRect(X, Y - 1, 1, 1);
  }

  /** Gully rules: a brick marks the bowler's end. */
  private drawBrick(ctx: CanvasRenderingContext2D) {
    const X = Math.round(sx(-STUMPS, 0)), Y = Math.round(sy(-STUMPS, 0));
    ctx.fillStyle = '#b5583a'; ctx.fillRect(X - 2, Y - 3, 5, 3);
    ctx.fillStyle = '#d07a55'; ctx.fillRect(X - 2, Y - 3, 5, 1);
    ctx.fillStyle = '#8a3f28'; ctx.fillRect(X + 2, Y - 2, 1, 2);
  }

  private drawStumps(ctx: CanvasRenderingContext2D, x: number, brokenAt: number | null) {
    const k = brokenAt === null ? 0 : clamp((this.now - brokenAt) * 6, 0, 1);
    const tilt = [-4, 1, 5];
    [-2, 0, 2].forEach((y, i) => {
      const X = Math.round(sx(x, y)), Y = Math.round(sy(x, y));
      const hgt = Math.round(9 - k * 4);
      for (let j = 0; j < hgt; j++) {
        ctx.fillStyle = j === hgt - 1 && !k ? '#fbf3d6' : i === 2 ? '#c9b47c' : '#ead9a6';
        ctx.fillRect(X + Math.round(tilt[i] * k * j / hgt), Y - j, 1, 1);
      }
    });
  }

  /** On a phone the view follows the ball once it is hit, and rests on the pitch otherwise. */
  lookAt(): number {
    const b = this.ball, live = this.phase === 'play' || (this.phase === 'between' && this.t < 0.9);
    return live && b.state !== 'none' ? sx(b.x, b.y) : sx(0, 0);
  }

  status(): string {
    const ov = `${Math.floor(this.balls / 6)}.${this.balls % 6}`;
    if (this.mode === 'bat') {
      const hint = this.phase === 'over' ? 'click to play again' : this.balls < 2 ? 'click to swing as the ball arrives' : `best ${this.best}`;
      return `${this.runs}/${this.wkts}  ·  ${ov} of 2 overs  ·  ${hint}`;
    }
    const hint = this.phase === 'over' ? 'click to play again' : this.balls < 2 ? 'click to bowl, aim for a good length' : `cpu needs ${Math.max(0, TARGET - this.runs)}`;
    return `cpu ${this.runs}/${this.wkts}  ·  ${ov} of 2 overs  ·  ${hint}`;
  }
}

const modes = (venue: 'ground' | 'gully') => [
  { id: 'bat', label: 'Batting', create: () => (setView('iso'), new Cricket('bat', venue)), focus: [116, 364] as [number, number] },
  { id: 'bowl', label: 'Bowling', create: () => (setView('iso'), new Cricket('bowl', venue)), focus: [116, 364] as [number, number] },
];
export const cricketGames: GameEntry[] = [
  { id: 'cricket', label: 'Cricket', modes: modes('ground') },
  { id: 'gully', label: 'Gully Cricket', modes: modes('gully') },
];
