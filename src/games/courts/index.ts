import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, sx, sy, depth, setView, unproject, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, wallX, wallY } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { person, shade, SKIN } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Three separate racket games that share one way of playing: your player
 * runs to the ball on their own and you time the swing.
 *  - Padel: doubles across a net inside a glass cage; deep balls come back off the
 *    glass. Scored like tennis (15, 30, 40, deuce); first to two games.
 *  - Squash: singles, both players in one room, taking turns to hit the front wall
 *    above the tin. A point every rally; first to seven.
 *  - Pickleball: doubles with solid paddles and a plastic ball on a small open court.
 *    The strip by the net is the kitchen: you may step in for a ball that has bounced
 *    (a dink) but not to volley. The serve and its return must both bounce, so
 *    volleys only come after that. A point every rally; first to eleven, two clear.
 * World x runs along the court, y across it, z up. In padel and
 * pickleball the net is at x = 0 and you play from x > 0; in squash the front wall is at x = -LEN.
 */
type Kind = 'padel' | 'squash' | 'pickleball';
type Ctx = CanvasRenderingContext2D;
type V = [number, number, number];

const DIM = { padel: { LEN: 60, WID: 30 }, squash: { LEN: 52, WID: 34 }, pickleball: { LEN: 55, WID: 25 } };
const NET_H = 9, GLASS = 18, CAGE = 26, SERVICE_LINE = 42;   // padel
const TIN = 5, SERVICE = 18, OUT = 44, OUT_BACK = 21, SHORT = 8;   // squash
const KITCHEN = 17.5, PNET = 8;               // pickleball: depth of the no-volley zone, height of the net
const GAMES = 2, WIN = { padel: 0, squash: 7, pickleball: 11 };   // padel games to win; points to win in the others
const T_PERFECT = 0.045, T_GOOD = 0.1, T_WEAK = 0.17;

const GRASS = ['#93b552', '#7ea546', '#68913b', '#537d32', '#3f672b', '#2f5024'];
const LINE = '#f4f1e6', RED = '#c8362f';
const TREES: [number, number, number, number][] = [[-88, -30, 0.85, 7], [86, -44, 0.7, 14], [90, 40, 0.4, 23], [-80, 48, 0.42, 31]];
/** Height of the out line along a squash side wall: it slopes down toward the back. */
const outAt = (x: number) => Math.round(lerp(OUT, OUT_BACK, (x + DIM.squash.LEN) / (2 * DIM.squash.LEN)));

function padelFloor(x: number, y: number, px: number, py: number): string | null {
  const { LEN, WID } = DIM.padel, ax = Math.abs(x), ay = Math.abs(y), h = hash(px, py, 1);
  if ((Math.abs(x / 100) ** 5 + Math.abs(y / 64) ** 5) ** 0.2 + (vnoise(px * 0.09, py * 0.09, 5) - 0.5) * 0.07 + (h - 0.5) * 0.02 > 1) return null;
  if (ax <= LEN + 0.6 && ay <= WID + 0.5) {
    const line = Math.abs(ax - LEN) < 0.6 || Math.abs(ay - WID) < 0.5 || Math.abs(ax - SERVICE_LINE) < 0.6 || (ay < 0.5 && ax < SERVICE_LINE);
    if (line) return h < 0.92 ? LINE : '#d6d2c4';
    return h < 0.08 ? '#2a72b4' : h > 0.95 ? '#3f8fd6' : vnoise(px * 0.08, py * 0.08, 6) > 0.7 ? '#2d78bc' : '#3280c6';
  }
  if (ax <= LEN + 6 && ay <= WID + 5) return h < 0.1 ? '#8c8f96' : '#9a9da4';   // paved apron
  if (h < 0.012) return h < 0.006 ? '#f3e8a0' : '#f7f4ec';
  let i = 3;
  const n = vnoise(px * 0.06, py * 0.06, 3);
  if (n > 0.64) i++; else if (n < 0.3) i--;
  if (h < 0.09) i++; else if (h > 0.94) i--;
  for (const [tx, ty, size] of TREES) {
    const dx = (x - (tx + 9 * size)) / (17 * size), dy = (y - (ty - 3 * size)) / (11 * size);
    if (dx * dx + dy * dy < 1) { i++; break; }
  }
  return GRASS[clamp(i, 0, 5)];
}

/** A park court: a teal court with a clay-coloured kitchen, on a slate surround. */
function pickleFloor(x: number, y: number, px: number, py: number): string | null {
  const { LEN, WID } = DIM.pickleball, ax = Math.abs(x), ay = Math.abs(y), h = hash(px, py, 1);
  if (ax <= LEN + 0.6 && ay <= WID + 0.5) {
    const line = Math.abs(ax - LEN) < 0.6 || Math.abs(ay - WID) < 0.5 || Math.abs(ax - KITCHEN) < 0.6 || (ay < 0.5 && ax > KITCHEN);
    if (line) return h < 0.92 ? LINE : '#d6d2c4';
    const worn = vnoise(px * 0.08, py * 0.08, 6) > 0.7;
    if (ax < KITCHEN) return h < 0.08 ? '#cf7f58' : worn ? '#d48660' : '#dc9069';
    return h < 0.08 ? '#2f8a80' : h > 0.95 ? '#4aab9f' : worn ? '#36938a' : '#3c9c92';
  }
  if (ax <= LEN + 13 && ay <= WID + 8) return h < 0.08 ? '#566a8c' : h > 0.95 ? '#6c81a5' : '#5f7497';
  return padelFloor(Math.sign(x) * Math.max(ax, DIM.padel.LEN + 7), y, px, py);       // the same park round it
}

function squashFloor(x: number, y: number, px: number, py: number): string | null {
  const { LEN, WID } = DIM.squash, ay = Math.abs(y), h = hash(px, py, 1);
  if (x < -LEN - 1 || x > LEN + 13 || ay > WID + 1) return null;
  if (x > LEN + 0.5) return h < 0.1 ? '#4f5563' : (Math.floor(x) + Math.floor(y)) % 6 === 0 ? '#5a6070' : '#565c6b';   // gallery carpet
  const line = Math.abs(x - SHORT) < 0.6 || (ay < 0.5 && x > SHORT) ||
    (x > SHORT && x < SHORT + 16 && ay > WID - 16 && (Math.abs(x - SHORT - 16) < 0.6 || Math.abs(ay - (WID - 16)) < 0.5));
  if (line) return RED;
  const plank = Math.floor((y + 100) / 3);
  return (y + 100) % 3 < 0.5 ? '#c9a468' : h < 0.06 ? '#cfab70' : plank % 3 === 0 ? '#ddbb80' : '#d6b378';
}

interface Scene { bg: HTMLCanvasElement; back: HTMLCanvasElement; front: HTMLCanvasElement; trees: HTMLCanvasElement[] }
const scenes: Partial<Record<Kind, Scene>> = {};

function buildScene(kind: Kind): Scene {
  const have = scenes[kind];
  if (have) return have;
  const { LEN, WID } = DIM[kind];
  const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const bg = layer(), g = bg.getContext('2d')!;
  const img = g.createImageData(W, H), mask = new Uint8Array(W * H);
  const put = (px: number, py: number, hex: string) => {
    const o = (py * W + px) * 4;
    img.data[o] = parseInt(hex.slice(1, 3), 16); img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[o + 2] = parseInt(hex.slice(5, 7), 16); img.data[o + 3] = 255;
  };
  const floor = kind === 'padel' ? padelFloor : kind === 'squash' ? squashFloor : pickleFloor;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const [x, y] = unproject(px, py), c = floor(x, y, px, py);
    if (c) { mask[py * W + px] = 1; put(px, py, c); }
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {             // the slab's edge
    if (mask[py * W + px]) continue;
    let d = 0;
    for (let k = 1; k <= 5; k++) if (py - k >= 0 && mask[(py - k) * W + px] === 1) { d = k; break; }
    if (!d) continue;
    const h = hash(px, py, 4);
    put(px, py, kind === 'squash' ? (d <= 1 ? '#8a6f48' : h < 0.5 ? '#3d4150' : '#353947')
      : d <= 1 ? GRASS[5] : d <= 3 ? (h < 0.5 ? '#5d4630' : '#4d3a28') : (h < 0.6 ? '#44331f' : '#5d4630'));
  }
  g.putImageData(img, 0, 0);

  const back = layer(), front = layer(), b = back.getContext('2d')!, f = front.getContext('2d')!;
  if (kind === 'padel') {
    // a cage: glass at the ends and corners, wire mesh along the middle of the sides and above the glass
    const cage = (c: Ctx, x: number, y: number, a: number) => {
      const FRAME = `rgba(40,48,62,${a * 2.4})`, PANE = `rgba(205,232,248,${a * 0.5})`, MESH = `rgba(40,48,62,${a})`;
      wallY(c, x, -WID, WID, 0, CAGE, (yy, z) => ((yy + WID) % 15 === 0 || z === GLASS - 1 || z === CAGE - 1 ? FRAME : z >= GLASS ? ((yy + z) & 1 ? MESH : null) : PANE));
      wallX(c, y, -LEN, LEN, 0, CAGE, (xx, z) => {
        if ((xx + LEN) % 15 === 0 || z === CAGE - 1) return FRAME;
        if (Math.abs(xx) > LEN - 20 && z < GLASS) return z === GLASS - 1 ? FRAME : PANE;
        return (xx + z) & 1 ? MESH : null;
      });
    };
    cage(b, -LEN, -WID, 0.4);
    cage(f, LEN, WID, 0.13);
  } else if (kind === 'pickleball') {
    // a wire park fence along the two far sides only
    const wire = (u: number, z: number) => (u % 14 === 0 || z === 15 ? '#4c5a5c' : (u + z) & 1 ? 'rgba(60,72,76,0.35)' : null);
    wallY(b, -LEN - 13, -WID - 8, WID + 8, 0, 16, (y, z) => wire(y + WID + 8, z));
    wallX(b, -WID - 8, -LEN - 13, LEN + 13, 0, 16, (x, z) => wire(x + LEN + 13, z));
  } else {
    wallX(b, -WID, -LEN, LEN, 0, OUT + 3, (x, z) => { const o = outAt(x); return z > o + 2 ? null : z === o ? RED : z > o ? '#cfc9bb' : (x + z * 5) % 29 === 0 ? '#ded8c9' : '#e6e0d2'; });
    wallY(b, -LEN, -WID, WID, 0, OUT + 3, (y, z) => (z < TIN ? (z === TIN - 1 ? RED : '#b9b3a6') : z === SERVICE || z === OUT ? RED : z > OUT ? '#cfc9bb' : (y + z * 3 + 200) % 23 === 0 ? '#e9e4d6' : '#f3eee1'));
    // the near side wall and the back wall are glass, so the game shows through
    const FRAME = 'rgba(60,70,88,0.5)', PANE = 'rgba(215,236,250,0.07)';
    wallX(f, WID, -LEN, LEN, 0, OUT + 1, (x, z) => { const o = outAt(x); return z > o ? null : z === o || (x + LEN) % 26 === 0 ? FRAME : PANE; });
    wallY(f, LEN, -WID, WID, 0, OUT_BACK + 1, (y, z) => (z === OUT_BACK || (y + WID) % 17 === 0 ? FRAME : PANE));
  }
  return (scenes[kind] = { bg, back, front, trees: kind !== 'squash' ? TREES.map(([, , size, seed]) => makeTree(size, seed)) : [] });
}

interface Seg { a: V; b: V; H: number; T: number }
interface Flight {
  segs: Seg[]; t: number; hitAt: number; total: number; si: number;
  to: 'me' | 'cpu'; fault?: boolean; returns?: boolean; weak?: boolean;
}
type ShotKind = 'drive' | 'volley' | 'short' | 'smash' | 'lob' | 'fault';

/** The path of one shot: a few arcs joined at each bounce, and the moment it can be played. */
function buildShot(kind: Kind, s: ShotKind, p: V, d: 1 | -1, yAim: number): { segs: Seg[]; hitAt: number } {
  const { LEN, WID } = DIM[kind], cy = (y: number) => clamp(y, -WID + 3, WID - 3);
  if (kind === 'pickleball' && s !== 'fault') {
    const far = (run: number, bx: number) => d * (bx + run), yEnd = (k: number) => cy(yAim + (yAim - p[1]) * k);
    if (s === 'volley') {                                     // flat and fast: met in the air from just behind the kitchen
      const b: V = [d * rand(36, 46), cy(yAim), 0], T = 0.85, line = d * (KITCHEN + 5);
      return { segs: [{ a: p, b, H: 5, T }, { a: b, b: [far(14, Math.abs(b[0])), yEnd(0.2), 0], H: 5, T: 0.5 }], hitAt: T * clamp((line - p[0]) / (b[0] - p[0]), 0.4, 0.85) };
    }
    // where it lands, height and time of the flight, then run, height and time of the bounce
    const [bx, H1, T1, run, H2, T2] = s === 'short' ? [rand(8, 14), 11, 0.85, 9, 6, 0.65]                     // a dink into the kitchen
      : s === 'smash' ? [rand(28, 42), 0, 0.42, 18, 9, 0.6] : s === 'lob' ? [rand(38, 47), 25, 1.2, 10, 8, 0.75] : [rand(32, 46), 12, 0.78, 14, 7, 0.65];
    const a: V = s === 'smash' ? [p[0], p[1], Math.max(p[2], 18)] : p, b: V = [d * bx, cy(yAim), 0];
    return { segs: [{ a, b, H: H1, T: T1 }, { a: b, b: [far(run, bx), yEnd(0.25), 0], H: H2, T: T2 }], hitAt: T1 + T2 * 0.5 };
  }
  if (kind !== 'squash') {
    if (s === 'fault') {
      const n: V = [-d * 1.5, p[1] * 0.8, 3];
      return { segs: [{ a: p, b: n, H: 4, T: 0.45 }, { a: n, b: [-d * 7, n[1], 0], H: 0, T: 0.25 }], hitAt: Infinity };
    }
    if (s === 'short') {                                      // deep: lands near the back and comes off the glass
      const b: V = [d * rand(45, 52), cy(yAim), 0], w: V = [d * LEN, cy(yAim + (yAim - p[1]) * 0.15), 6], e: V = [d * (LEN - 19), w[1], 0];
      return { segs: [{ a: p, b, H: 18, T: 0.95 }, { a: b, b: w, H: 3, T: 0.3 }, { a: w, b: e, H: 4, T: 0.55 }], hitAt: 0.95 + 0.3 + 0.27 };
    }
    const [bx, H1, T1, run, H2, T2] = s === 'smash' ? [rand(28, 40), 0, 0.45, 20, 11, 0.6] : s === 'lob' ? [rand(34, 44), 26, 1.25, 12, 10, 0.8] : [rand(22, 36), 14, 0.8, 16, 8, 0.7];
    const a: V = s === 'smash' ? [p[0], p[1], Math.max(p[2], 20)] : p;
    const b: V = [d * bx, cy(yAim), 0], e: V = [d * (bx + run), cy(yAim + (yAim - p[1]) * 0.25), 0];
    return { segs: [{ a, b, H: H1, T: T1 }, { a: b, b: e, H: H2, T: T2 }], hitAt: T1 + T2 * 0.55 };
  }
  const T1 = clamp((p[0] + LEN) / 120, 0.22, 0.5) * (s === 'smash' ? 0.7 : 1), yw = cy(lerp(p[1], yAim, 0.5));
  if (s === 'fault') {
    const w: V = [-LEN, yw, 2.5];
    return { segs: [{ a: p, b: w, H: 1, T: T1 }, { a: w, b: [-LEN + 8, yw, 0], H: 0, T: 0.3 }], hitAt: Infinity };
  }
  const [zw, bx, H2, T2, run, H3, T3] = s === 'smash' ? [7, rand(-10, 10), 1, 0.35, 12, 6, 0.5]
    : s === 'short' ? [8, -LEN + rand(12, 20), 3, 0.42, 9, 6, 0.55]
    : s === 'lob' ? [30, rand(26, 38), 8, 0.95, 10, 8, 0.7] : [14, rand(4, 28), 5, 0.6, 14, 8, 0.7];
  const w: V = [-LEN, yw, zw], b: V = [bx, cy(yAim), 0], e: V = [Math.min(LEN - 3, bx + run), cy(yAim * 1.06), 0];
  return { segs: [{ a: p, b: w, H: 2, T: T1 }, { a: w, b, H: H2, T: T2 }, { a: b, b: e, H: H3, T: T3 }], hitAt: T1 + T2 + T3 * 0.5 };
}

interface Body { x: number; y: number; hx: number; hy: number; look: Look; pose: Pose; f: 1 | -1; hop: number; swing: number; step: number }
type Phase = 'serve' | 'rally' | 'point' | 'over';

const kit = (shirt: string, pants: string, i: number, hat: string): Look =>
  ({ shirt, shade: shade(shirt, 0.8), pants, skin: SKIN[i % 5], hat, hair: '#2a211c', shorts: true });

class Rally implements Game {
  private s: Scene;
  private mine: Body[] = []; private theirs: Body[] = [];
  private act = { me: 0, cpu: 0 };       // who on each side is playing the ball
  private fansFar: Body[] = []; private fansNear: Body[] = [];
  private phase: Phase = 'serve';
  private t = 0; private now = 0;
  private score = [0, 0];                // points (in padel, points in the current game)
  private games = [0, 0];                // padel only
  private server: 'me' | 'cpu' = 'me';
  private fl: Flight | null = null;
  private sh = { x: 0, y: 0, z: 0 };
  private swung = false;
  private rally = 0;
  private best: number;
  private msg: { text: string; color: string; t: number; x: number; y: number } | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoErr = 0;

  constructor(private kind: Kind) {
    this.s = buildScene(kind);
    this.best = Number(localStorage.getItem(`pg.${kind}.best`) ?? 0);
    const { LEN, WID } = DIM[kind];
    const b = (x: number, y: number, look: Look, f: 1 | -1): Body => ({ x, y, hx: x, hy: y, look, pose: pose(), f, hop: 0, swing: 9, step: 0 });
    const red = (i: number) => kit('#f4f1e8', '#c8362f', i, '#c8362f'), blue = (i: number) => kit('#3f6fd0', '#22305a', i + 2, '#1f1a17');
    if (kind !== 'squash') {
      const [a, z] = kind === 'padel' ? [32, 38] : [KITCHEN + 5, KITCHEN + 7], w = kind === 'padel' ? 14 : 12;   // pickleball is played from the kitchen line
      this.mine = [b(a, -w, red(0), -1), b(z, w, red(3), -1)];
      this.theirs = [b(-a, w, blue(0), 1), b(-z, -w, blue(2), 1)];
      for (let x = -50, n = 0; x <= 50; x += 9, n++) if (hash(n, 2, 50) > 0.25) this.fansFar.push(b(x + hash(n, 1, 40) * 3, -WID - 9, person(n * 7 + 2, { cap: n % 3 === 0 }), x < 0 ? 1 : -1));
    } else {
      this.mine = [b(16, 10, red(0), -1)];
      this.theirs = [b(16, -10, blue(0), -1)];
      for (let y = -24, n = 0; y <= 24; y += 8, n++) if (n !== 3) this.fansNear.push(b(LEN + 8, y, person(n * 5 + 1, { cap: n % 2 === 0 }), -1));
    }
    this.startPoint('me');
  }

  private startPoint(server: 'me' | 'cpu') {
    this.server = server; this.phase = 'serve'; this.t = 0; this.fl = null; this.rally = 0; this.swung = false;
    this.act = { me: 0, cpu: 0 };
    for (const p of [...this.mine, ...this.theirs]) { p.x = p.hx; p.y = p.hy; }
    if (this.kind === 'padel') {
      // a proper serve: from behind the service line, diagonally into the opposite box: first from the right, then sides alternating each point
      const d = server === 'me' ? 1 : -1, side = ((this.score[0] + this.score[1]) % 2 ? 1 : -1) * d * 13;
      const [srv, mate] = server === 'me' ? this.mine : this.theirs, [rec, other] = server === 'me' ? this.theirs : this.mine;
      Object.assign(srv, { x: d * (SERVICE_LINE + 6), y: side }); Object.assign(mate, { x: d * 14, y: -side });
      Object.assign(rec, { x: -d * (SERVICE_LINE + 3), y: -side }); Object.assign(other, { x: -d * 26, y: side });
    } else if (this.kind === 'pickleball') {
      // from behind the baseline, on the right when the server's score is even; the server's partner stays back too, as the return must bounce
      const { LEN } = DIM.pickleball, d = server === 'me' ? 1 : -1, side = (this.score[server === 'me' ? 0 : 1] % 2 ? 1 : -1) * d * 12;
      const [srv, mate] = server === 'me' ? this.mine : this.theirs, [rec, other] = server === 'me' ? this.theirs : this.mine;
      Object.assign(srv, { x: d * (LEN + 5), y: side }); Object.assign(mate, { x: d * (LEN - 2), y: -side });
      Object.assign(rec, { x: -d * (LEN + 2), y: -side }); Object.assign(other, { x: -d * (KITCHEN + 5), y: side });
    } else {
      // squash: a server who holds changes box each time, and serves to the other back quarter
      const side = this.score[server === 'me' ? 0 : 1] % 2 ? -10 : 10;
      this.mine[0].y = server === 'me' ? side : -side; this.theirs[0].y = -this.mine[0].y;
    }
  }
  /** Where a serve is aimed: diagonally opposite the server, or the other back quarter in squash. */
  private serveAim(server: Body) { return -Math.sign(server.y || 1) * rand(7, 21); }

  private at(f: Flight, t: number): V {
    let i = 0, u = clamp(t, 0, f.total);
    while (i < f.segs.length - 1 && u > f.segs[i].T) u -= f.segs[i++].T;
    const g = f.segs[i], s = clamp(u / g.T, 0, 1);
    return [lerp(g.a[0], g.b[0], s), lerp(g.a[1], g.b[1], s), lerp(g.a[2], g.b[2], s) + 4 * g.H * s * (1 - s)];
  }

  private launch(to: 'me' | 'cpu', s: ShotKind, yAim: number, more: Partial<Flight> = {}) {
    const p: V = [this.sh.x, this.sh.y, Math.max(this.sh.z, 8)];
    const { segs, hitAt } = buildShot(this.kind, s, p, to === 'me' ? 1 : -1, yAim);
    const f: Flight = { segs, hitAt, total: segs.reduce((n, g) => n + g.T, 0), t: 0, si: 0, to, fault: s === 'fault', ...more };
    this.fl = f; this.swung = false; this.phase = 'rally'; this.rally++;
    this.autoErr = rand(-0.13, 0.13);
    if (s !== 'fault') {                                      // whoever is nearer takes it
      const [hx, hy] = this.at(f, hitAt), team = to === 'me' ? this.mine : this.theirs;
      let k = 0;
      team.forEach((p, i) => { if (Math.hypot(p.x - hx, p.y - hy) < Math.hypot(team[k].x - hx, team[k].y - hy)) k = i; });
      this.act[to] = k;
    }
  }

  private cpuShot(serve = false, afterWeak = false) {
    const { WID } = DIM[this.kind], me = this.mine[this.act.me];
    this.theirs[this.act.cpu].swing = 0; sfx.racket(this.kind);
    const r = Math.random(), smashP = serve ? 0 : afterWeak ? 0.55 : 0.12 + 0.03 * this.score[0];
    const wide = rand(-WID + 6, WID - 6), away = me.y > 0 ? rand(-WID + 6, -4) : rand(4, WID - 6);
    if (serve) this.launch('me', 'drive', this.serveAim(this.theirs[0]));
    else if (this.kind === 'pickleball') {
      const early = this.rally < 2;                           // the return of serve has to bounce
      if (!early && r < (afterWeak ? 0.55 : 0.08 + 0.015 * this.score[0])) this.launch('me', 'smash', away);
      else if (!early && r > 0.8) this.launch('me', 'volley', wide);
      else if (!early && r > 0.42) this.launch('me', 'short', wide);
      else this.launch('me', 'drive', wide);
    }
    else if (r < smashP) this.launch('me', 'smash', away);
    else if (!serve && r < smashP + 0.3) this.launch('me', 'short', wide);
    else this.launch('me', 'drive', wide);
  }

  private myShot(q: 'perfect' | 'good' | 'weak' | 'serve') {
    const { WID } = DIM[this.kind], foe = this.theirs[this.act.cpu], tired = this.rally * (this.kind === 'pickleball' ? 0.01 : 0.02);
    const get = (p: number) => Math.random() < (this.kind === 'pickleball' ? 1 - (1 - p) * 0.55 : p) - tired;   // pickleball rallies run long: they get more back
    const away = (foe.y > 0 ? -1 : 1) * (WID - 7), any = rand(-WID + 6, WID - 6);
    sfx.racket(this.kind);
    if (q === 'serve') this.launch('cpu', 'drive', this.serveAim(this.mine[0]), { returns: Math.random() < 0.9 });
    else if (q === 'perfect' && Math.random() < 0.4) { this.launch('cpu', 'smash', away, { returns: get(0.35) }); this.say(this.kind === 'squash' ? 'KILL!' : 'SMASH!', '#ffe66b'); }
    else if (q === 'perfect') { this.launch('cpu', 'short', away, { returns: get(0.6) }); if (this.kind === 'pickleball') this.say('DINK!', '#ffe66b'); }
    else if (q === 'weak' && Math.random() < 0.2) this.launch('cpu', 'fault', any);
    else if (q === 'weak') this.launch('cpu', 'lob', clamp(foe.y + rand(-6, 6), -WID + 6, WID - 6), { weak: true, returns: Math.random() < 0.98 });
    else this.launch('cpu', 'drive', any, { returns: get(0.9) });
  }

  private say(text: string, color: string) {
    const who = this.mine[this.act.me];
    this.msg = { text, color, t: 0, x: clamp(sx(who.x, who.y), 30, W - 30), y: sy(who.x, who.y) - 34 };
  }

  private point(who: 0 | 1, why?: string) {
    this.score[who]++;
    this.phase = 'point'; this.t = 0;
    if (this.rally > this.best) { this.best = this.rally; localStorage.setItem(`pg.${this.kind}.best`, String(this.best)); }
    if (why) this.say(why, '#ffffff');
    if (who === 0) sfx.clap(); else sfx.groan();
    for (const p of who === 0 ? [...this.mine, ...this.fansFar, ...this.fansNear] : this.theirs) p.hop = 1 + Math.random() * 0.3;
    if (this.kind !== 'padel') this.server = who === 0 ? 'me' : 'cpu';   // in padel one side serves the whole game
    const [a, b] = this.score;
    if (this.kind === 'padel' && Math.max(a, b) >= 4 && Math.abs(a - b) >= 2) {   // that point took the game
      this.games[who]++; this.score = [0, 0]; this.server = this.server === 'me' ? 'cpu' : 'me';
      if (!why) this.say(who === 0 ? 'GAME!' : 'GAME CPU', who === 0 ? '#ffe66b' : '#ffffff');
    }
  }
  private won(): 0 | 1 | null {
    const s = this.kind === 'padel' ? this.games : this.score, n = this.kind === 'padel' ? GAMES : WIN[this.kind];
    if (this.kind === 'pickleball' && Math.abs(s[0] - s[1]) < 2) return null;             // two clear
    return s[0] >= n ? 0 : s[1] >= n ? 1 : null;
  }
  /** Tennis calling for padel: 15, 30, 40, then advantage. */
  private calls(): [string, string] {
    const [a, b] = this.score;
    if (this.kind !== 'padel') return [`${a}`, `${b}`];
    const n = ['0', '15', '30', '40'];
    return a >= 3 && b >= 3 ? [a > b ? 'AD' : '40', b > a ? 'AD' : '40'] : [n[Math.min(a, 3)], n[Math.min(b, 3)]];
  }

  onClick() {
    if (this.phase === 'over') { if (this.t > 0.8) { sfx.blip(); this.score = [0, 0]; this.games = [0, 0]; this.startPoint('me'); } return; }
    if (this.phase === 'serve' && this.server === 'me' && this.t > 0.3) { this.mine[0].swing = 0; this.myShot('serve'); return; }
    const f = this.fl;
    if (this.phase !== 'rally' || !f || f.to !== 'me' || this.swung) return;
    this.swung = true; this.mine[this.act.me].swing = 0;
    // a light ball at close quarters: a little less time, and less again as the game goes on
    const err = f.t - f.hitAt, a = Math.abs(err) * (this.kind === 'pickleball' ? 1.2 + 0.03 * this.score[0] : 1);
    if (a < T_PERFECT) this.myShot('perfect');
    else if (a < T_GOOD) this.myShot('good');
    else if (a < T_WEAK) this.myShot('weak');
    else { sfx.whoosh(); this.say(err < 0 ? 'TOO EARLY' : 'TOO LATE', '#ffffff'); }
  }

  update(dt: number) {
    this.now += dt; this.t += dt;
    const f = this.fl, squash = this.kind === 'squash';
    if (this.msg) { this.msg.t += dt; if (this.msg.t > 1.1) this.msg = null; }
    const goal = new Map<Body, [number, number, number]>();   // where each player is heading, and how fast

    if (this.phase === 'serve') {
      const who = (this.server === 'me' ? this.mine : this.theirs)[0];
      Object.assign(this.sh, { x: who.x + who.f * 3, y: who.y, z: this.kind === 'pickleball' ? 5 : 9 });
      if (this.server === 'cpu' && this.t > 1) this.cpuShot(true);
      else if (this.server === 'me' && this.auto && this.t > 0.8) this.onClick();
    } else if (this.phase === 'rally' && f) {
      f.t += dt;
      const [x, y, z] = this.at(f, f.t);
      Object.assign(this.sh, { x, y, z });
      let n = 0, u = f.t;
      while (n < f.segs.length - 1 && u > f.segs[n].T) u -= f.segs[n++].T;
      if (n > f.si) { f.si = n; sfx.ballBounce(this.kind, f.segs[n].a[2] > 1 ? 1 : 0.7); }   // off a wall, or off the floor
      if (!f.fault) {
        const [hx, hy] = this.at(f, f.hitAt), side = squash || f.to === 'me' ? 1 : -1;
        const taker = f.to === 'me' ? this.mine[this.act.me] : this.theirs[this.act.cpu];
        goal.set(taker, [hx + 3 * side, hy, f.to === 'me' ? 100 : f.returns ? 90 : 45]);
        if (squash) goal.set(f.to === 'me' ? this.theirs[0] : this.mine[0], [20, hy > 0 ? -13 : 13, 70]);   // clear out of the way
      }
      if (f.to === 'me') {
        if (this.auto && !this.swung && f.t >= f.hitAt + this.autoErr) this.onClick();
        if (this.fl === f && f.t >= f.total) this.point(1);
      } else if (f.fault) { if (f.t >= f.total) this.point(1, squash ? 'TIN' : 'NET'); }
      else if (f.returns && f.t >= f.hitAt) this.cpuShot(false, f.weak);
      else if (f.t >= f.total) this.point(0);
    } else if (this.phase === 'point') {
      this.sh.z = 0;
      if (this.t > 1.4) {
        if (this.won() !== null) { this.phase = 'over'; this.t = 0; sfx.jingle(this.won() === 0); }
        else this.startPoint(this.server);
      }
    } else if (this.auto && this.t > 2.5) this.onClick();

    // a pickleball serve is underhand
    const srv = this.kind === 'pickleball' && this.rally <= 1 && this.phase !== 'point' ? (this.server === 'me' ? this.mine : this.theirs)[0] : null, under = (b: Body) => b === srv;
    for (const b of [...this.mine, ...this.theirs]) {
      const [gx, gy, speed] = goal.get(b) ?? [b.hx, b.hy, 60];
      const dx = gx - b.x, dy = gy - b.y, d = Math.hypot(dx, dy), st = speed * dt;
      const moving = this.phase !== 'serve' && d > st && d > 1e-6;
      if (moving) { b.x += dx / d * st; b.y += dy / d * st; b.step += st * 0.35; } else if (this.phase !== 'serve') { b.x = gx; b.y = gy; }
      b.swing += dt; b.hop = Math.max(0, b.hop - dt);
      const k = clamp(b.swing / 0.16, 0, 1);
      const arm = b.hop > 0 ? 3 : b.swing < 0.4 ? (under(b) ? lerp(-0.8, 1.9, k) : lerp(2.6, 0.5, k * k * (3 - 2 * k))) : under(b) ? -0.6 : 1.5;
      b.pose = pose({ step: b.step, stride: moving ? 1 : 0, lean: moving || b.swing < 0.4 ? 1 : 0, crouch: moving || b.hop > 0 ? 0 : 1,
        armF: arm, armB: b.hop > 0 ? -3 : moving ? -Math.sin(b.step) : -0.4 });
    }
    for (const p of [...this.fansFar, ...this.fansNear]) { p.hop = Math.max(0, p.hop - dt); p.pose = p.hop > 0 ? pose({ armF: 2.9, armB: -2.9 }) : pose(); }
  }

  // ---- drawing ---------------------------------------------------------------
  private person(ctx: Ctx, b: Body, racket: boolean) {
    const X = SX(b.x, b.y), Y = SY(b.x, b.y) - (b.hop > 0 ? Math.round(Math.abs(Math.sin(b.hop * 13)) * (racket ? 3 : 2)) : 0);
    drawShadow(ctx, X, SY(b.x, b.y));
    drawPuppet(ctx, X, Y, b.f, b.look, b.pose);
    if (!racket) return;
    // a short, solid bat: handle from the front hand, then the head
    const p = b.pose, a = p.armF, top = Y - 12 + Math.round(p.crouch);
    const hx = X + 2 * b.f + Math.round(p.lean) * b.f + Math.round(Math.sin(a) * 5) * b.f, hy = top + 1 + Math.round(Math.cos(a) * 5);
    const dx = Math.sin(a) * b.f, dy = Math.cos(a), padel = this.kind !== 'squash';
    ctx.fillStyle = '#2b2b30';
    for (let k = 1; k <= (padel ? 2 : 3); k++) ctx.fillRect(Math.round(hx + dx * k), Math.round(hy + dy * k), 1, 1);
    const cx = Math.round(hx + dx * (padel ? 4 : 5)), cy = Math.round(hy + dy * (padel ? 4 : 5));
    if (this.kind === 'pickleball') { ctx.fillStyle = '#1e1e24'; ctx.fillRect(cx - 2, cy - 2, 5, 5); ctx.fillStyle = b.f < 0 ? '#ffd23f' : '#ff6f91'; ctx.fillRect(cx - 1, cy - 2, 3, 4); return; }   // a squarer paddle
    if (padel) { ctx.fillStyle = '#1e1e24'; ctx.fillRect(cx - 1, cy - 2, 3, 5); ctx.fillRect(cx - 2, cy - 1, 5, 3); ctx.fillStyle = '#ff7a3d'; ctx.fillRect(cx - 1, cy - 1, 3, 3); return; }
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(cx - 1, cy - 1, 3, 3);
    ctx.fillStyle = '#2f6fd0';
    ctx.fillRect(cx - 1, cy - 2, 3, 1); ctx.fillRect(cx - 1, cy + 2, 3, 1); ctx.fillRect(cx - 2, cy - 1, 1, 3); ctx.fillRect(cx + 2, cy - 1, 1, 3);
  }

  private ball(ctx: Ctx) {
    const s = this.sh, X = SX(s.x, s.y), Y = SY(s.x, s.y, s.z);
    ctx.fillStyle = 'rgba(18,30,12,0.3)'; ctx.fillRect(X, SY(s.x, s.y), 2, 1);
    if (this.kind === 'pickleball') { ctx.fillStyle = '#f2ff5c'; ctx.fillRect(X, Y - 3, 3, 3); ctx.fillStyle = '#8f9a1f'; ctx.fillRect(X + 1, Y - 2, 1, 1); ctx.fillRect(X + 2, Y - 1, 1, 1); }   // plastic, with holes
    else if (this.kind === 'padel') { ctx.fillStyle = '#e6f04a'; ctx.fillRect(X, Y - 2, 2, 2); ctx.fillStyle = '#b9c22e'; ctx.fillRect(X + 1, Y - 1, 1, 1); }
    else { ctx.fillStyle = '#1b1b1f'; ctx.fillRect(X, Y - 2, 2, 2); ctx.fillStyle = '#f2c94c'; ctx.fillRect(X, Y - 2, 1, 1); }
  }

  draw(ctx: Ctx) {
    const now = this.now, f = this.fl, { WID } = DIM[this.kind];
    ctx.drawImage(this.s.bg, 0, 0);
    const TR = TREES.map(([x, y], i) => ({ x, y, i })).filter(() => this.s.trees.length > 0);
    const tree = (t: { x: number; y: number; i: number }) => { const im = this.s.trees[t.i]; ctx.drawImage(im, Math.round(sx(t.x, t.y) - im.width / 2), Math.round(sy(t.x, t.y) - im.height + 1)); };
    for (const t of TR) if (t.y < 0) tree(t);
    for (const p of this.fansFar) this.person(ctx, p, false);
    ctx.drawImage(this.s.back, 0, 0);

    if (this.phase === 'rally' && f && f.to === 'me' && !this.swung) {
      const [hx, hy] = this.at(f, f.hitAt), left = f.hitAt - f.t;
      const X = SX(hx, hy), Y = SY(hx, hy), near = Math.abs(left) < T_GOOD;
      const ring = (r: number, col: string) => {
        ctx.fillStyle = col;
        for (let a = 0; a < 48; a++) { const t = a / 48 * Math.PI * 2; ctx.fillRect(Math.round(X + Math.cos(t) * r * 2), Math.round(Y + Math.sin(t) * r), 1, 1); }
      };
      ring(4, near ? '#ffe66b' : '#ffffff');
      if (left > 0) ring(4 + left * 24, near ? '#ffe66b' : 'rgba(255,255,255,0.85)');
    }

    type Item = { key: number; front: boolean; draw: () => void };
    const list: Item[] = [];
    const add = (x: number, y: number, draw: () => void, bias = 0) => list.push({ key: depth(x, y) + bias, front: this.kind === 'squash' || x >= 0, draw });
    for (const p of [...this.theirs, ...this.mine]) add(p.x, p.y, () => this.person(ctx, p, true));
    if (this.phase !== 'over') add(this.sh.x, this.sh.y, () => this.ball(ctx), 0.5);
    list.sort((p, q) => p.key - q.key);
    for (const d of list) if (!d.front) d.draw();
    if (this.kind !== 'squash') {
      const top = this.kind === 'padel' ? NET_H : PNET, end = this.kind === 'padel' ? WID : WID + 2;
      for (const y of [-end, end]) for (let z = 0; z <= top; z++) { ctx.fillStyle = '#3a4150'; ctx.fillRect(SX(0, y), SY(0, y, z), 1, 1); }
      wallY(ctx, 0, -end, end, 0, top, (y, z) => (z === top - 1 ? '#ffffff' : (y + z) % 2 ? 'rgba(20,24,32,0.45)' : null));
    }
    for (const d of list) if (d.front) d.draw();
    for (const p of this.fansNear) this.person(ctx, p, false);
    ctx.drawImage(this.s.front, 0, 0);
    for (const t of TR) if (t.y >= 0) tree(t);

    const [ca, cb] = this.calls(), gap = this.kind === 'padel' ? 18 : 14;
    drawText(ctx, ca, HX() - gap, 40, '#c8362f', { scale: 2, center: true });
    drawText(ctx, '-', HX(), 43, '#8a8a8a', { center: true });
    drawText(ctx, cb, HX() + gap, 40, '#3f6fd0', { scale: 2, center: true });
    if (this.kind === 'padel') drawText(ctx, `GAMES ${this.games[0]}-${this.games[1]}`, HX(), 55, '#8a8a8a', { center: true });
    if (this.msg && !(this.msg.t > 0.9 && Math.floor(this.msg.t * 20) % 2)) {
      const big = this.msg.color !== '#ffffff';
      drawText(ctx, this.msg.text, this.msg.x, this.msg.y - Math.min(1, this.msg.t * 3) * 8, this.msg.color, { outline: '#22301a', center: true, scale: big ? 2 : 1 });
    }
    if (this.phase === 'over') {
      drawText(ctx, this.won() === 0 ? 'YOU WIN!' : 'CPU WINS', HX(), 6, '#3b3b3b', { scale: 2, center: true });
      drawText(ctx, `LONGEST RALLY ${this.best}`, HX(), 21, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 31, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const [ca, cb] = this.calls();
    const sc = this.kind === 'padel' ? `you ${ca}  ·  cpu ${cb}  ·  games ${this.games[0]}\u2011${this.games[1]} (first to ${GAMES})`
      : `you ${ca}  ·  cpu ${cb}  ·  ${this.kind === 'pickleball' ? `to ${WIN.pickleball}, win by 2` : `first to ${WIN[this.kind]}`}`;
    if (this.phase === 'over') return `${sc}  ·  click to play again`;
    if (this.phase === 'serve' && this.server === 'me') return `${sc}  ·  click to serve`;
    return `${sc}  ·  ${this.score[0] + this.score[1] + this.games[0] + this.games[1] < 2 ? 'click to swing when the ring closes' : `longest rally ${this.best}`}`;
  }
}

export const padelGame: GameEntry = {
  id: 'padel', label: 'Padel',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Rally('padel')), focus: [140, 340] }],
};
export const squashGame: GameEntry = {
  id: 'squash', label: 'Squash',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Rally('squash')), focus: [146, 348] }],
};
export const pickleballGame: GameEntry = {
  id: 'pickleball', label: 'Pickleball',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('iso'), new Rally('pickleball')), focus: [140, 340] }],
};
