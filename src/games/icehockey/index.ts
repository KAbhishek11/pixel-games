import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, sx, sy, depth, setView, unproject, hash, vnoise, rand, clamp, lerp, type Cam } from '../../engine/iso';
import { SX, SY, wallY, top, wline } from '../../engine/isodraw';
import { drawPuppet, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { person, shade, wallText, SKIN } from '../cricket/venue';

/**
 * Ice hockey shootout. The skater picks up the puck at the far end and
 * glides in alone on the goalie. Same layout as the football penalties: world
 * x is the distance out from the goal line, y runs along it, z is up, seen
 * from behind the shooter or, turned round, from behind the goalie.
 */
type Mode = 'kick' | 'save';
type Ctx = CanvasRenderingContext2D;

const GW = 14, GH = 11, ND = 7;          // goal half-width, height, net depth
const SPOT = 24, BLUE = 62, START = 96;      // where the shot is taken, the blue line, where the skater sets off
const HALF = 64, U0 = -16, U1 = 116;     // half the rink's width, its two ends
const STAND = 44;                         // depth of the stand beyond the far end
const KICKS = 5;
const LEAD = 0.12;                        // the keeper goes this long before the ball arrives
const DELAY = 0.1, DIVE = 0.26;           // his reaction to a kick, and how long a full dive takes
const NEAR = 6, FAR = 12;              // how far from the middle the shots he faces are placed
const RUN = 1.15;
const CORNER = 18;

const CAMS: Record<Mode, Cam> = {
  kick: { ax: 1, ay: -1, bx: 0.5, by: 0.5, ox: 200, oy: 180 },
  save: { ax: -1, ay: 1, bx: -0.5, by: -0.5, ox: 316, oy: 240 },
};
/** Which way the stand lies from the pitch, and where the island of grass ends. */
const layout = (mode: Mode) => mode === 'kick'
  ? { e: -1, far: U0 - 5, ua: U0 - STAND - 6, ub: U1 + 4 }
  : { e: 1, far: U1 + 5, ua: U0 - 4, ub: U1 + STAND + 6 };

const kit = (shirt: string, pants: string, i: number): Look =>
  ({ shirt, shade: shade(shirt, 0.78), pants, skin: SKIN[i % 5], hat: ['#1f1a17', '#2a211c', '#3a2a20', '#6b4a2a'][i % 4], hair: '#1f1a17', shorts: true });
const HOME = '#d9463a', AWAY = '#22305a';
const home = (i: number): Look => ({ ...kit(HOME, '#1f1f24', i), hat: '#f4f1e8', shorts: false });
const away = (i: number): Look => ({ ...kit(AWAY, '#f4f1e8', i), hat: '#22305a', shorts: false });
const KEEPER: Look = { ...kit('#22305a', '#f4f1e8', 2), hat: '#f4f1e8', shorts: false };   // mask and pads
const REF: Look = { ...kit('#f4f1e8', '#1e1e22', 1), hat: '#1e1e22', shorts: false };


const ICE = ['#f2f8fc', '#e6f1f8', '#dae9f3', '#cde0ee'];
const SNOW = ['#f7f9fb', '#eaf0f5', '#dde6ee', '#cfdbe5', '#b9c9d6', '#a5b6c4'];
/** How far outside the rounded rink a point is (negative inside). */
function rinkOut(u: number, y: number) {
  const cu = clamp(u, U0 + CORNER, U1 - CORNER), cy = clamp(y, -HALF + CORNER, HALF - CORNER);
  return Math.hypot(u - cu, y - cy) - CORNER;
}
function pitchColor(u: number, y: number, px: number, py: number): string {
  const h = hash(px, py, 1), n = vnoise(px * 0.05, py * 0.05, 3);
  const out = rinkOut(u, y);
  if (out > 0) {                                              // packed snow round the rink
    let i = 1;
    if (n > 0.64) i--; else if (n < 0.3) i++;
    if (h < 0.08) i++;
    return SNOW[clamp(i, 0, 5)];
  }
  const c = Math.hypot(u, y);
  if (Math.abs(u) < 0.6) return '#d9463a';                    // goal line
  if (u > 0 && c < 12) return Math.abs(c - 12) < 0.7 ? '#d9463a' : '#a8d4f0';   // the crease
  if (Math.abs(u - BLUE) < 1.2) return '#3a62b0';            // blue line
  for (const fy of [-34, 34]) {                               // faceoff circles
    const d = Math.hypot(u - 34, y - fy);
    if (Math.abs(d - 11) < 0.6 || d < 1.4) return '#d9463a';
  }
  if (Math.hypot(u - SPOT, y) < 1.1) return '#3a62b0';
  if (h < 0.02) return '#ffffff';                             // skate scratches
  let i = 1;
  if (n > 0.66) i--; else if (n < 0.3) i++;
  if (vnoise(px * 0.2, py * 0.02, 7) > 0.8) i++;
  return ICE[clamp(i, 0, 3)];
}

interface Scene { bg: HTMLCanvasElement; idle: HTMLCanvasElement; up: HTMLCanvasElement }
const scenes: Partial<Record<Mode, Scene>> = {};

/** Paint the island of grass, the boards and the stand once for this camera. */
function buildScene(mode: Mode): Scene {
  const have = scenes[mode];
  if (have) return have;
  const { e, far, ua, ub } = layout(mode);
  const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bg = layer(), g = bg.getContext('2d')!;
  const img = g.createImageData(W, H), mask = new Uint8Array(W * H);
  const put = (px: number, py: number, hex: string) => {
    const o = (py * W + px) * 4;
    img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 255;
  };
  // a rounded slab with a ragged edge, like the cricket ground
  const uc = (ua + ub) / 2, A = (ub - ua) / 2, B = HALF + 10;
  const edge = (u: number, y: number, px: number, py: number) =>
    (Math.abs((u - uc) / A) ** 6 + Math.abs(y / B) ** 6) ** (1 / 6)
    + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.06 + (hash(px, py, 9) - 0.5) * 0.02;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [u, y] = unproject(px, py);
    if (edge(u, y, px, py) <= 1) { mask[py * W + px] = 1; put(px, py, pitchColor(u, y, px, py)); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {             // earth lip, then loose tufts
    if (mask[py * W + px]) continue;
    let d = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { d = k; break; }
    const h = hash(px, py, 4);
    if (d) { put(px, py, d <= 1 ? SNOW[5] : d <= 3 ? (h < 0.5 ? '#8a9aaa' : '#7d8d9d') : (h < 0.6 ? '#6c7c8c' : '#7d8d9d')); mask[py * W + px] = 2; continue; }
    const [u, y] = unproject(px, py), v = edge(u, y, px, py);
    if (v < 1.08 && h < (1.08 - v) * 6) put(px, py, SNOW[h < 0.2 ? 2 : 3]);
  }
  g.putImageData(img, 0, 0);
  // the boards round the rink: white, red cap, yellow kick plate
  const mu = (U0 + U1) / 2;
  for (let k = 0; k < 2400; k++) {
    const t = (k / 2400) * Math.PI * 2;
    let u = mu + Math.cos(t) * 300, y = Math.sin(t) * 300;
    for (let it = 0; it < 40; it++) { const o = rinkOut(u, y); if (Math.abs(o) < 0.05) break; const m = Math.hypot(u - mu, y) || 1; u -= ((u - mu) / m) * o; y -= (y / m) * o; }
    for (let z = 0; z < 5; z++) { g.fillStyle = z === 0 ? '#e8c440' : z === 4 ? '#d9463a' : '#f7f9fb'; g.fillRect(SX(u, y), SY(u, y, z), 1, 1); }
  }

  // the far end: a terraced stand, with advertising boards along its foot
  const Y0 = -HALF + 6, Y1 = HALF - 6, TIERS = 5;
  const riser = (r: number) => far + e * (5 + r * 7);
  const span = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
  wallY(g, riser(TIERS), Y0, Y1, 0, TIERS * 5 + 13, (y, z) => (z > TIERS * 5 + 10 ? '#1c1f27' : (y + 400) % 24 === 0 ? '#3d4250' : '#2b2f3a'));
  for (let r = TIERS - 1; r >= 0; r--) {
    const [xa, xb] = span(riser(r), riser(r + 1));
    top(g, xa, xb, Y0, Y1 + 1, (r + 1) * 5, (_x, y) => ((y + 400) % 24 < 2 ? '#565c6e' : '#474c5b'));
    wallY(g, riser(r), Y0, Y1, 0, (r + 1) * 5, (y, z) => (z === (r + 1) * 5 - 1 ? '#565c6e' : (y + 400) % 24 < 2 ? '#3d4250' : '#333845'));
  }
  const ads: [string, string, string][] = [['ICE', '#b3202a', '#ffffff'], ['PIXEL CUP', '#22305a', '#ffe66b'], ['ORCA', '#1c7a4a', '#ffffff']];
  const PW = (Y1 - Y0) / ads.length;
  wallY(g, far, Y0, Y1, 0, 9, (y, z) => {
    const i = Math.min(ads.length - 1, Math.floor((y - Y0) / PW));
    return z === 0 || Math.abs((y - Y0) % PW) < 1 ? shade(ads[i][1], 0.65) : ads[i][1];
  });
  ads.forEach(([t, , fg], i) => {                             // lettering starts at the panel's left-hand end on screen
    const ya = Y0 + i * PW + 3, yb = Y0 + (i + 1) * PW - 3, y = SX(far, ya) < SX(far, yb) ? ya : yb;
    wallText(g, t, SX(far, y), SY(far, y) - 7, fg, -1);
  });

  const crowd = (arms: boolean) => {
    const c = layer(), k = c.getContext('2d')!;
    const f: 1 | -1 = sx(-e, 0) > sx(0, 0) ? 1 : -1;          // everyone faces the pitch
    for (let r = TIERS - 1; r >= 0; r--) {
      const u = riser(r) + e * 3.5, z = (r + 1) * 5;
      const row: number[] = [];
      for (let y = Y0 + 2 + (r & 1) * 2.5; y < Y1 - 1; y += 5) row.push(y);
      row.sort((a, b) => depth(u, a) - depth(u, b));
      row.forEach((y, n) => {
        const id = r * 97 + n, v = hash(id, 3, 70);
        if (v < 0.06) return;                                 // the odd empty place
        const base = v < 0.45 ? HOME : v < 0.62 ? AWAY : null;
        const look: Look = base ? { ...person(id), shirt: base, shade: shade(base, 0.8) } : person(id, { cap: id % 5 === 0 });
        const lift = arms && hash(id, 4, 71) < 0.8;
        drawPuppet(k, SX(u, y), SY(u, y, z) - (lift ? 1 : 0), f, look, pose(lift ? { armF: 2.9, armB: -2.9 } : {}));
      });
    }
    return c;
  };
  return (scenes[mode] = { bg, idle: crowd(false), up: crowd(true) });
}

interface Body { u: number; y: number; z: number; look: Look; pose: Pose; f: 1 | -1; turn?: 'away' | 'toward'; hop: number; team: 0 | 1 | 2 }
type Phase = 'ready' | 'run' | 'fly' | 'result' | 'over';
type Outcome = 'goal' | 'saved' | 'wide' | 'over';

class Penalty implements Game {
  private s: Scene;
  private striker!: Body; private keeper!: Body; private ref!: Body;
  private others: Body[] = [];
  private phase: Phase = 'ready';
  private t = 0; private now = 0;
  private idx = 0;
  private results: boolean[] = [];        // true = went the player's way
  private ball = { u: SPOT, y: 0, z: 0, vu: 0, vy: 0, vz: 0 };
  private target = { y: 0, z: 0 };
  private flyT = 0.5;
  private outcome: Outcome = 'goal';
  private dived = false; private diveY = 0; private diveT = 0;
  private diveZ = 0; private diveDur = DIVE; private flat = false;
  private timing: 'none' | 'good' | 'early' | 'late' = 'none';
  private retake = false;                 // the last shot missed the goal, so it is taken again
  private cheer = 0;
  private msg: { text: string; color: string; t: number } | null = null;
  private best: number; private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 1; private autoErr = 0;

  constructor(private mode: Mode) {
    this.s = buildScene(mode);
    this.best = Number(localStorage.getItem(`pg.icehockey.best.${mode}`) ?? 0);
    const face = (du: number, dy: number): 1 | -1 => (sx(du, dy) > sx(0, 0) ? 1 : -1);   // which way that is on screen
    const body = (u: number, y: number, look: Look, team: 0 | 1 | 2, goalward: boolean | null): Body =>
      ({ u, y, z: 0, look, pose: pose(), hop: 0, team, f: goalward === null ? face(0, 1) : face(goalward ? -1 : 1, 0) });
    this.striker = body(START, 6, home(0), 0, true);
    this.keeper = body(1.5, 0, KEEPER, 1, false);
    this.ref = body(SPOT + 6, -46, REF, 2, null);            // side-on, by the boards
    [-52, -40, -28, 26, 38, 50].forEach((y, i) => {
      const u = START + 4 + hash(i, 1, 80) * 8;              // the teams wait at the far end
      this.others.push(body(u, y, i % 2 ? away(i) : home(i + 1), i % 2 ? 1 : 0, true));
    });
    this.reset();
  }

  private reset() {
    this.phase = 'ready'; this.t = 0;
    this.ball = { u: START - 3, y: 7.5, z: 0, vu: 0, vy: 0, vz: 0 };
    this.striker.u = START; this.striker.y = 6; this.striker.pose = pose();
    this.dived = false; this.diveY = 0; this.diveT = 0; this.diveZ = 0; this.flat = false; this.timing = 'none';
    this.autoAt = rand(0.6, 1.6); this.autoErr = rand(-0.1, 0.08);
    sfx.whistle();
  }

  // ---- what the player aims with -------------------------------------------
  /** Striker: a target that wanders over (and a little outside) the goal mouth. */
  private aim() {
    const k = 1 + this.idx * 0.08;
    return { y: 19 * Math.sin(this.now * 2.5 * k), z: clamp(5.5 + 8 * Math.sin(this.now * 1.7 * k + 1), 1, 14) };
  }

  /** Dive so that his hands meet the ball; for a shot straight at him he just stands up to it. */
  private reachFor(y: number, z: number) {
    const dir = Math.sign(y) || 1;
    this.flat = Math.abs(y) > 5.5;
    this.diveY = this.flat ? y - dir * 8 : y;
    this.diveZ = Math.max(0, this.flat ? z - 4 + sy(0, this.diveY) - sy(0, y) : z - 13);
  }
  /** Striker scores: the keeper goes the wrong way, falls short, jumps past it or never moves, always clear of the ball. */
  private beaten(y: number) {
    const dir = Math.sign(y) || (Math.random() < 0.5 ? 1 : -1), ay = Math.abs(y);
    const ways: [number, boolean][] = [[-GW * rand(0.62, 0.75), true]];
    const short = ay - rand(15, 19);
    if (short > 0) ways.push([short, true], [short, true]);
    if (ay + 18 < GW) ways.push([ay + 10, true]);
    if (ay > 9) ways.push([0, false]);
    const [at, flat] = ways[Math.floor(Math.random() * ways.length)];
    this.diveY = at * dir; this.flat = flat; this.diveZ = rand(0, 4);
  }
  /** Chance that a shot on target goes in: about 35% straight at the keeper, 75% right in a corner. */
  private chance(y: number, z: number) {
    const side = Math.min(1, Math.abs(y) / (GW - 1.5)), height = Math.min(1, Math.abs((2 * z) / (GH - 1) - 1));
    return 0.35 + 0.4 * Math.min(1, 1.2 * (0.85 * side ** 1.2 + 0.15 * height));
  }

  /** The goalkeeper's click. Corners leave less room for error than shots close to him. */
  private dive() {
    const { y, z } = this.target, dir = Math.sign(y) || 1, ay = Math.abs(y);
    const k = clamp((ay - NEAR) / (FAR - NEAR), 0, 1), err = this.t - (this.flyT - LEAD);
    this.dived = true; this.diveT = 0; this.diveDur = DIVE;
    this.timing = err < -0.08 + 0.045 * k ? 'early' : err > 0.075 - 0.04 * k ? 'late' : 'good';
    if (this.timing === 'early') {                            // commits before he has read it, and stops short
      this.flat = ay > 16;
      this.diveY = dir * (this.flat ? ay - 15 : Math.max(-2, ay - 9)); this.diveZ = 3;
    } else {
      this.reachFor(clamp(y, -FAR, FAR), Math.min(z, GH - 3));
      if (this.timing === 'good') this.diveDur = this.flyT - this.t;   // there exactly as the ball is
    }
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.idx = 0; this.results = []; this.newBest = false; this.retake = false; this.reset(); }
      return;
    }
    if (this.mode === 'kick') {
      if (this.phase === 'ready' && this.t > 0.3) { this.target = this.aim(); this.phase = 'run'; this.t = 0; sfx.skate(); }
    } else if (this.phase === 'fly' && !this.dived) this.dive();   // he goes the right way on his own; the click is when
    else if (this.phase === 'result' && this.outcome === 'goal' && !this.dived && this.t < 0.3) {
      this.reachFor(this.target.y, this.target.z);            // after the ball is in: a despairing dive
      this.dived = true; this.diveT = 0; this.diveDur = DIVE; this.timing = 'late';
      if (this.msg) this.msg.text = 'TOO LATE!';
    }
  }

  private kick() {
    sfx.clack();
    this.phase = 'fly'; this.t = 0;
    if (this.mode === 'kick') {
      const { y, z } = this.target;
      this.flyT = 0.3;
      this.outcome = Math.abs(y) > GW - 1.5 ? 'wide' : z > GH - 1 ? 'over' : Math.random() < this.chance(y, z) ? 'goal' : 'saved';
      if (this.outcome === 'goal') this.beaten(y); else this.reachFor(clamp(y, 3 - GW, GW - 3), Math.min(z, GH - 3));
      this.dived = true; this.diveT = -DELAY; this.diveDur = this.flyT - DELAY;   // full stretch as the ball arrives
    } else {
      this.flyT = Math.max(0.42, 0.6 - this.idx * 0.035);
      const side = Math.random() < 0.5 ? -1 : 1, miss = !this.retake && Math.random() < 0.08, over = miss && Math.random() < 0.5;
      this.target = { y: side * (miss && !over ? 18 : rand(NEAR, FAR)), z: over ? GH + 6 : rand(1, 8) };
      this.outcome = over ? 'over' : miss ? 'wide' : 'goal';
    }
  }

  private resolve() {
    const b = this.ball, { y } = this.target;
    if (this.outcome === 'goal' && this.timing === 'good') this.outcome = 'saved';   // only ever 'good' when keeping goal
    const o = this.outcome, off = o === 'wide' || o === 'over';
    const mine = o === (this.mode === 'kick' ? 'goal' : 'saved');
    this.retake = this.mode === 'save' && off;
    if (!this.retake) this.results.push(mine);
    const v = SPOT / this.flyT;
    if (o === 'goal') { b.vu = -v * 0.5; b.vy = 0; b.vz = 0; }
    else if (o === 'saved') { b.vu = 55; b.vy = (y >= this.diveY ? 1 : -1) * 45; b.vz = 30; sfx.thud(); }
    else { b.vu = -v; b.vy = (y / SPOT) * v; b.vz = 30; if (o === 'wide') sfx.boards(); }
    this.msg = { text: o === 'goal' ? (this.timing === 'early' ? 'TOO EARLY!' : this.timing === 'late' ? 'TOO LATE!' : 'GOAL!') : o === 'saved' ? 'SAVED!' : o === 'wide' ? 'WIDE!' : 'OVER!', color: mine ? '#ffe66b' : '#ffffff', t: 0 };
    if (mine) { sfx.cheer(true); this.cheer = 1.5; } else if (this.retake) sfx.groan(); else sfx.boo();
    if (!this.retake) for (const p of this.others) if ((o === 'goal') === (p.team === 0)) p.hop = 1.2;
    if (o === 'goal') this.striker.hop = 1.2; else if (o === 'saved') this.keeper.hop = 0.01;
    this.phase = 'result'; this.t = 0;
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    const st = this.striker, kp = this.keeper, b = this.ball;
    if (this.msg) { this.msg.t += dt; if (this.msg.t > 1.3) this.msg = null; }
    this.cheer -= dt;

    if (this.auto && this.t > this.autoAt && (this.phase === 'ready' || this.phase === 'fly' || this.phase === 'over')) {
      if (this.phase !== 'fly') this.onClick();
      if (this.phase === 'over') this.autoAt = this.t + 2;
    }

    if (this.auto && this.mode === 'save' && this.phase === 'fly' && !this.dived && this.t >= this.flyT - LEAD + this.autoErr) this.onClick();

    switch (this.phase) {
      case 'ready':
        st.u = START; st.y = 6; b.u = START - 3; b.y = 7.5; b.z = 0;
        st.pose = pose({ crouch: 2, lean: 2, armF: 0.4, armB: -0.6, bat: 0.2 });
        if (this.mode === 'save' && this.t > 1.1) { this.phase = 'run'; this.t = 0; }
        break;
      case 'run': {
        const k = clamp(this.t / RUN, 0, 1), e = k * (2 - k);        // fast off the line, easing in
        st.u = lerp(START, SPOT + 3, e); st.y = 6 * Math.cos(k * Math.PI * 2.5) * (1 - k) - 2 * k;
        b.u = st.u - 3; b.y = st.y + 1.5; b.z = 0;                   // the puck stays on his stick
        const s = Math.sin(this.t * 9);
        st.pose = k > 0.85 ? pose({ step: 1.3, stride: 1, lean: 1, crouch: 1, armF: 0.2, armB: -0.6, bat: -1.4 })
          : pose({ step: this.t * 9, stride: 0.7, lean: 2, crouch: 2, armF: 0.4 + s * 0.3, armB: -0.6, bat: 0.2 + s * 0.3 });
        if (k >= 1) { b.u = SPOT; b.y = 0; this.kick(); }
        break;
      }
      case 'fly': {
        const k = clamp(this.t / this.flyT, 0, 1);
        b.u = lerp(SPOT, 0, k); b.y = lerp(0, this.target.y, k);
        b.z = lerp(0, this.target.z, k) + Math.sin(Math.PI * k) * 2;
        st.pose = this.t < 0.3 ? pose({ step: 1.3, stride: 1, lean: 2, armF: 1.3, armB: -0.6, bat: 1.2 }) : pose({ bat: 0.3 });
        if (k >= 1) this.resolve();
        break;
      }
      case 'result':
        b.u += b.vu * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= 190 * dt;
        if (b.z < 0) { b.z = 0; b.vz = 0; b.vu *= 0.985; b.vy *= 0.985; }        // a puck slides on ice
        if (Math.abs(b.y) > HALF - 2) { b.y = Math.sign(b.y) * (HALF - 2); b.vy *= -0.6; }
        if (this.outcome === 'goal' && b.u < -ND + 3) { b.u = -ND + 3; b.vu = 0; }
        if (this.t > 1.7) {
          if (!this.retake) this.idx++;
          if (this.idx < KICKS) this.reset();
          else {
            this.phase = 'over'; this.t = 0; this.autoAt = 2;
            const n = this.results.filter(Boolean).length;
            sfx.jingle(n >= 3);
            this.newBest = n > this.best;
            if (this.newBest) { this.best = n; localStorage.setItem(`pg.icehockey.best.${this.mode}`, String(n)); }
          }
        }
        break;
      case 'over': break;
    }

    // goalkeeper: on his toes, then the dive
    if (this.dived) this.diveT += dt;
    const d = this.dived ? clamp(this.diveT / this.diveDur, 0, 1) : 0, e = d * d * (3 - 2 * d);
    kp.y = this.diveY * e;
    kp.z = Math.max(0, this.diveZ * e - 90 * Math.max(0, this.diveT - this.diveDur) ** 2);   // up to the ball, then down
    kp.pose = this.dived && this.diveT > 0 ? pose({ armF: 3, armB: -3, bat: 3 })
      : pose({ crouch: 1, armF: 1.1 + Math.sin(this.now * 9) * 0.25, armB: -1.1 - Math.sin(this.now * 9) * 0.25, bat: 0.2 });

    const live = this.phase === 'run' || this.phase === 'fly';
    for (const p of [...this.others, st, kp]) {
      p.hop = Math.max(0, p.hop - dt);
      if (p === st || p === kp) { if (p.hop > 0 && p === st) p.pose = pose({ armF: 3, armB: -3, bat: 3 }); continue; }
      p.pose = p.hop > 0 ? pose({ armF: 2.9, armB: -2.9, bat: 3 }) : pose({ crouch: live ? 1 : 0, armF: live ? 0.6 : 0.3, armB: live ? -0.6 : -0.2, bat: 0.2 });
    }
    const whistle = this.phase === 'ready' && this.t < 0.45;
    this.ref.pose = whistle ? pose({ armF: 2.2 }) : pose({ armF: 0.15, armB: -0.15 });
  }

  // ---- drawing ---------------------------------------------------------------
  /** Net: a mesh on the back, the roof and both sides. Drawn point by point so it works from either end. */
  private net(ctx: Ctx) {
    const dot = (u: number, y: number, z: number) => ctx.fillRect(SX(u, y), SY(u, y, z), 1, 1);
    ctx.fillStyle = '#d9463a';                                // the red base frame
    for (let z = 0; z < 2; z++) {
      for (let y = -GW; y <= GW; y += 0.5) dot(-ND, y, z);
      for (const y of [-GW, GW]) for (let u = -ND; u < 0; u += 0.5) dot(u, y, z);
    }
    ctx.fillStyle = 'rgba(245,248,255,0.55)';
    for (let y = -GW; y <= GW; y++) for (let z = 0; z <= GH; z++) if ((y + GW) % 3 === 0 || z % 3 === 0) dot(-ND, y, z);
    for (let y = -GW; y <= GW; y++) for (let u = -ND; u < 0; u++) if ((y + GW) % 3 === 0 || (u + ND) % 3 === 0) dot(u, y, GH);
    for (const y of [-GW, GW]) for (let u = -ND; u < 0; u++) for (let z = 0; z < GH; z++) if ((u + ND) % 3 === 0 || z % 3 === 0) dot(u, y, z);
    for (const y of [-GW, GW]) wline(ctx, [-ND, y, 0], [-ND, y, GH], '#c9ced8');   // back stanchions
  }
  private posts(ctx: Ctx) {
    for (const d of [0, 1]) {
      const col = d ? '#a8322a' : '#d9463a';
      for (const y of [-GW, GW]) wline(ctx, [d * 0.9, y, 0], [d * 0.9, y, GH + 1], col);
      wline(ctx, [0, -GW, GH + 1 - d], [0, GW, GH + 1 - d], col);
    }
  }
  /** Which way along the line he is stretched. */
  private lean() { return this.mode === 'save' || this.outcome !== 'goal' ? this.target.y : this.diveY; }
  private body(ctx: Ctx, p: Body) {
    const X = SX(p.u, p.y), Y = SY(p.u, p.y);
    ctx.fillStyle = 'rgba(40,60,90,0.22)'; ctx.fillRect(X - 2, Y, 7, 1); ctx.fillRect(X - 1, Y + 1, 5, 1);
    const jump = Math.round(p.z + (p.hop > 0 ? Math.abs(Math.sin(p.hop * 13)) * 3 : 0));
    const flat = p === this.keeper && this.dived && this.flat && this.diveT > this.diveDur * 0.4;
    if (!flat) {
      drawPuppet(ctx, X, Y - jump, p.f, p.look, { ...p.pose, thin: true }, p.turn);
      if (p === this.keeper) { ctx.fillStyle = '#f4f1e8'; ctx.fillRect(X - 2, Y - jump - 4, 2, 5); ctx.fillRect(X + 1, Y - jump - 4, 2, 5); }
      return;
    }
    const dir = Math.sign(sx(0, this.lean()) - sx(0, 0)) || 1;                 // full stretch along the line
    ctx.save();
    ctx.translate(X, Y - 4 - jump); ctx.transform(0, dir, -dir, 0, 0, 0);
    drawPuppet(ctx, 0, 6, p.f, p.look, { ...p.pose, thin: true }, p.turn);
    ctx.restore();
  }

  draw(ctx: Ctx) {
    const s = this.s, now = this.now, b = this.ball;
    ctx.drawImage(s.bg, 0, 0);
    if (this.cheer > 0) ctx.drawImage(s.up, 0, Math.floor(now * 9) % 2 ? -1 : 0); else ctx.drawImage(s.idle, 0, 0);

    const list: { key: number; draw: () => void }[] = [
      { key: depth(-ND / 2, 0) + (this.mode === 'kick' ? -20 : 20), draw: () => this.net(ctx) },
      { key: depth(0, 0), draw: () => this.posts(ctx) },
    ];
    for (const p of [this.striker, this.keeper, this.ref, ...this.others]) list.push({ key: depth(p.u, p.y), draw: () => this.body(ctx, p) });
    if (b.u > U0 - 30) list.push({ key: depth(b.u, b.y) + 0.05, draw: () => {
      const X = SX(b.u, b.y), Y = SY(b.u, b.y, b.z);
      if (b.z > 0.5) { ctx.fillStyle = 'rgba(40,60,90,0.25)'; ctx.fillRect(X - 1, SY(b.u, b.y), 3, 1); }
      ctx.fillStyle = '#111316'; ctx.fillRect(X - 1, Y - 1, 3, 2);
      ctx.fillStyle = '#3a3e46'; ctx.fillRect(X - 1, Y - 1, 3, 1);
    } });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    // what the click will do
    if (this.mode === 'kick' && (this.phase === 'ready' || this.phase === 'run')) {
      const a = this.phase === 'ready' ? this.aim() : this.target;
      const out = Math.abs(a.y) > GW - 1.5 || a.z > GH - 1;
      if (this.phase === 'ready' || Math.floor(now * 14) % 2) {
        const X = SX(0, a.y), Y = SY(0, a.y, a.z);
        ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 4, Y - 1, 9, 3); ctx.fillRect(X - 1, Y - 4, 3, 9);
        ctx.fillStyle = out ? '#ff5a5a' : '#ffe66b'; ctx.fillRect(X - 3, Y, 7, 1); ctx.fillRect(X, Y - 3, 1, 7);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(X, Y, 1, 1);
      }
    }
    if (this.mode === 'save' && this.phase === 'fly' && !this.dived) {
      // where the shot is going, and a ring that closes on it as the ball arrives
      const { y, z } = this.target, left = this.flyT - LEAD - this.t, wide = Math.abs(y) > GW - 1.5 || z > GH - 1;
      const X = SX(0, y), Y = SY(0, y, z) - 1, col = wide ? '#ff5a5a' : left < 0.1 ? '#ffe66b' : '#ffffff';
      const ring = (r: number) => {
        const n = Math.max(16, Math.round(r * 5));
        for (const [c, o] of [['#22301a', 1], [col, 0]] as [string, number][]) {
          ctx.fillStyle = c;
          for (let a = 0; a < n; a++) { const t = a / n * Math.PI * 2; ctx.fillRect(Math.round(X + Math.cos(t) * r), Math.round(Y + Math.sin(t) * r) + o, 1, 1); }
        }
      };
      ring(3);
      if (!wide && left > 0) ring(3 + left * 42);
    }

    // the five spot kicks so far
    for (let i = 0; i < KICKS; i++) {
      const X = HX() - 19 + i * 8, r = this.results[i];
      ctx.fillStyle = '#3b3b3b'; ctx.fillRect(X, 42, 6, 6);
      ctx.fillStyle = r === undefined ? '#ffffff' : r ? '#4fc46a' : '#e0443f'; ctx.fillRect(X + 1, 43, 4, 4);
    }
    if (this.msg && !(this.msg.t > 1.05 && Math.floor(this.msg.t * 20) % 2)) {
      drawText(ctx, this.msg.text, Math.round(sx(56, 0)), Math.round(sy(56, 0)) - 20 - Math.min(1, this.msg.t * 3) * 8, this.msg.color, { scale: 3, outline: '#1d2a3a', center: true });
    }
    if (this.phase === 'over') {
      const n = this.results.filter(Boolean).length;
      drawText(ctx, `${n}/${KICKS}`, HX(), 6, '#3b3b3b', { scale: 2, center: true });
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 21, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 31, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const n = this.results.filter(Boolean).length, what = this.mode === 'kick' ? 'goals' : 'saves';
    if (this.phase === 'over') return `${n} of ${KICKS} ${what}  ·  best ${this.best}  ·  click to play again`;
    const hint = this.retake ? `${this.outcome === 'over' ? 'over the bar' : 'wide'}, taken again` : this.idx > 0 ? `best ${this.best}`
      : this.mode === 'kick' ? 'click to pick your spot, he skates in and shoots' : 'click to dive as the ring closes';
    return `shot ${Math.min(this.idx + 1, KICKS)} of ${KICKS}  ·  ${what} ${n}  ·  ${hint}`;
  }
}

export const iceHockeyGame: GameEntry = {
  id: 'icehockey', label: 'Ice Hockey Shootout',
  modes: [
    { id: 'kick', label: 'Shooter', create: () => (setView(CAMS.kick), new Penalty('kick')), focus: [140, 340] },
    { id: 'save', label: 'Goalie', create: () => (setView(CAMS.save), new Penalty('save')), focus: [182, 382] },
  ],
};
