import type { Game, GameEntry } from '../../engine/types';
import { W, H, HX, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { drawText, textWidth } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { say, tickMsg, drawMsg, type Msg } from '../../engine/island';

/**
 * Darts in a pub, seen through the thrower's own eyes: the board is at eye
 * height on the wall in front, your hand and dart are in the corner. The crosshair drifts over the
 * board; click to throw where it is. Five rounds of three darts. Treble 20 is
 * the big score, the bull is 50.
 * Drawn mostly in screen space: the board faces you square on.
 */
type Ctx = CanvasRenderingContext2D;
const CX = 240, CY = 92, R = 34;                         // the board's centre and scoring radius, in pixels
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const ROUNDS = 5, DARTS = 3;
const T_IN = 18.5, T_OUT = 21, D_IN = 31, BULL = 1.6, OUTER = 3.6;

/** What a dart at (dx, dy) from the centre scores, and how to call it. */
function scoreAt(dx: number, dy: number): { pts: number; call: string; mult: number } {
  const r = Math.hypot(dx, dy);
  if (r < BULL) return { pts: 50, call: 'BULLSEYE!', mult: 3 };
  if (r < OUTER) return { pts: 25, call: '25', mult: 1 };
  if (r >= R) return { pts: 0, call: 'MISS', mult: 0 };
  const a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const n = ORDER[Math.floor((((a + 9) % 360) + 360) % 360 / 18)];
  if (r >= T_IN && r < T_OUT) return { pts: n * 3, call: `TREBLE ${n}`, mult: 3 };
  if (r >= D_IN) return { pts: n * 2, call: `DOUBLE ${n}`, mult: 2 };
  return { pts: n, call: `${n}`, mult: 1 };
}

let boardCache: HTMLCanvasElement | null = null;
/** The board, pixel by pixel: alternating segments, red and green rings, wire, numbers. */
function board(): HTMLCanvasElement {
  if (boardCache) return boardCache;
  const S = 2 * (R + 8) + 1, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!, o = R + 8;
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const dx = px - o, dy = py - o, r = Math.hypot(dx, dy);
    if (r > R + 7.5) continue;
    let col: string;
    if (r >= R) col = r > R + 6.5 ? '#3a2a1c' : '#1c1c1c';
    else if (r < BULL) col = '#d43a2f';
    else if (r < OUTER) col = '#2f8a46';
    else {
      const a = (Math.atan2(dx, -dy) * 180) / Math.PI, seg = Math.floor((((a + 9) % 360) + 360) % 360 / 18);
      const dark = seg % 2 === 0, ring = (r >= T_IN && r < T_OUT) || r >= D_IN;
      col = ring ? (dark ? '#d43a2f' : '#2f8a46') : dark ? '#262422' : '#efe3c2';
      const edge = Math.abs((((a + 9) % 18) + 18) % 18);
      if (edge < 18 / (r * 0.9) * 2 && r > OUTER + 1 && hash(px, py, 4) < 0.55) col = '#a9a9a9';   // the spider wire
    }
    g.fillStyle = col; g.fillRect(px, py, 1, 1);
  }
  ORDER.forEach((n, i) => {
    const a = (i * 18 * Math.PI) / 180, s = String(n), r = R + 3.5;
    const x = o + Math.sin(a) * r, y = o - Math.cos(a) * r;
    drawText(g, s, Math.round(x - textWidth(s) / 2), Math.round(y - 2), '#f4f1e8');
  });
  return (boardCache = c);
}

let roomCache: HTMLCanvasElement | null = null;
function room(): HTMLCanvasElement {
  if (roomCache) return roomCache;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // the board is at eye height, so the horizon runs through its middle; at that distance the
  // wall meets the floor near the bottom of the view and only a strip of floor shows
  const RAIL = 286, BASE = 340;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const h = hash(px, py, 7), n = vnoise(px * 0.05, py * 0.05, 1);
    let col: string;
    if (py < RAIL) {                                       // dark green wallpaper with a faint stripe
      col = px % 14 === 0 ? '#2c4a3a' : n > 0.6 ? '#35584a' : '#31533f';
      if (h < 0.03) col = '#2a4536';
    } else if (py < BASE) {                                // wood panelling below the dado rail
      col = py === RAIL ? '#c9a46a' : py === RAIL + 1 ? '#5a3a22' : py >= BASE - 3 ? '#3e2716' : px % 24 === 0 ? '#4a2f1c' : n > 0.55 ? '#7a5030' : '#6c4628';
    } else {                                               // floorboards running toward the wall, meeting at the horizon
      const u = ((px - W / 2) / (py - CY)) * 6, board = Math.floor(u + 0.5);
      const seam = Math.abs(u + 0.5 - board - 0.5) > 0.45;
      col = seam ? '#3e2716' : (board & 1) ? (n > 0.5 ? '#8a5a34' : '#80532f') : (n > 0.5 ? '#94643a' : '#8a5b33');
      if (h < 0.04) col = '#6e4526';
    }
    g.fillStyle = col; g.fillRect(px, py, 1, 1);
  }
  // the cabinet behind the board, doors open
  g.fillStyle = '#4a2f1c'; g.fillRect(CX - 46, CY - 46, 93, 93);
  g.fillStyle = '#5e3c22'; g.fillRect(CX - 44, CY - 44, 89, 89);
  g.fillStyle = '#6c4628'; g.fillRect(CX - 76, CY - 46, 28, 93); g.fillRect(CX + 49, CY - 46, 28, 93);
  g.fillStyle = '#4a2f1c'; g.fillRect(CX - 74, CY - 44, 24, 89); g.fillRect(CX + 51, CY - 44, 24, 89);
  // chalk scores live on the left door
  g.fillStyle = '#1e2422'; g.fillRect(CX - 72, CY - 40, 20, 81);
  // a lamp over the board
  g.fillStyle = '#1c1c1c'; g.fillRect(CX, 0, 1, 26);
  g.fillStyle = '#2f5d3a'; g.fillRect(CX - 10, 26, 21, 5); g.fillRect(CX - 7, 24, 15, 2);
  g.fillStyle = '#ffe9a8'; g.fillRect(CX - 8, 31, 17, 1);
  // a window on the right, a framed picture on the left
  g.fillStyle = '#5a3a22'; g.fillRect(372, 76, 56, 64);
  g.fillStyle = '#9fc3d8'; g.fillRect(376, 80, 22, 26); g.fillRect(402, 80, 22, 26); g.fillRect(376, 110, 22, 26); g.fillRect(402, 110, 22, 26);
  g.fillStyle = '#c3dcea'; g.fillRect(377, 81, 6, 3); g.fillRect(403, 81, 6, 3);
  g.fillStyle = '#c9a46a'; g.fillRect(60, 86, 38, 30);
  g.fillStyle = '#7a9a5a'; g.fillRect(63, 89, 32, 24);
  g.fillStyle = '#9ab87a'; g.fillRect(63, 89, 32, 10);
  g.fillStyle = '#5a7a3a'; g.fillRect(70, 98, 6, 15); g.fillRect(82, 102, 8, 11);
  // a shelf of glasses on the right
  g.fillStyle = '#5a3a22'; g.fillRect(372, 176, 70, 4);
  g.fillStyle = '#3e2716'; g.fillRect(372, 180, 70, 1);
  for (const [x, hgt] of [[378, 10], [390, 12], [402, 10], [416, 14], [430, 10]] as [number, number][]) {
    g.fillStyle = 'rgba(200,225,235,0.55)'; g.fillRect(x, 176 - hgt, 6, hgt);
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(x, 176 - hgt, 1, hgt);
  }
  return (roomCache = c);
}

interface Dart { x: number; y: number; flying: number; fx: number; fy: number }
type Phase = 'aim' | 'fly' | 'collect' | 'over';

class Darts implements Game {
  private bg = room(); private bd = board();
  private phase: Phase = 'aim';
  private t = 0; private now = 0;
  private round = 0; private dart = 0; private score = 0; private roundPts = 0;
  private rounds: number[] = [];
  private stuck: Dart[] = [];
  private aimT = rand(0, 10);
  private best = Number(localStorage.getItem('pg.darts.best') ?? 0);
  private newBest = false;
  private msg: Msg | null = null;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoGoal: [number, number] = [0, -19.7];


  /** The crosshair: a slow figure-of-eight that grows quicker every round. */
  private cross(): [number, number] {
    const t = this.aimT, k = 1 + this.round * 0.12;
    return [Math.sin(t * 1.15 * k) * 30 + Math.sin(t * 2.9 * k) * 6, Math.sin(t * 1.7 * k + 1) * 26 + Math.cos(t * 3.4 * k) * 5];
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) { sfx.blip(); this.round = 0; this.dart = 0; this.score = 0; this.roundPts = 0; this.rounds = []; this.stuck = []; this.newBest = false; this.phase = 'aim'; this.t = 0; }
      return;
    }
    if (this.phase !== 'aim' || this.t < 0.25) return;
    const [ax, ay] = this.cross();
    // a hand is never perfectly still
    const x = ax + rand(-0.8, 0.8), y = ay + rand(-0.8, 0.8);
    this.stuck.push({ x, y, flying: 0, fx: 316 - CX, fy: 244 - CY });
    this.phase = 'fly'; this.t = 0; sfx.whoosh();
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.aimT += dt;
    this.msg = tickMsg(this.msg, dt, 1.1);
    switch (this.phase) {
      case 'aim': {
        if (this.auto && this.t > 0.6) {
          const [ax, ay] = this.cross();
          if (Math.hypot(ax - this.autoGoal[0], ay - this.autoGoal[1]) < 3 || this.t > 4) this.onClick();
        }
        break;
      }
      case 'fly': {
        const d = this.stuck[this.stuck.length - 1];
        d.flying = clamp(this.t / 0.32, 0, 1);
        if (d.flying >= 1) {
          const s = scoreAt(d.x, d.y);
          this.score += s.pts; this.roundPts += s.pts; this.dart++;
          if (s.pts) sfx.dart(); else sfx.thud();
          const col = s.mult >= 3 ? '#ffe66b' : s.pts ? '#ffffff' : '#b0b0b0';
          this.msg = say(s.call, col, CX + d.x, CY + d.y - 6, s.mult >= 3 ? 2 : 1);
          if (s.mult >= 3) { if (s.pts >= 50) sfx.cheer(true); else sfx.clap(); }
          if (this.dart >= DARTS) {
            this.phase = 'collect'; this.t = 0; this.rounds.push(this.roundPts);
            if (this.roundPts >= 100) { this.msg = say(this.roundPts === 180 ? 'ONE HUNDRED AND EIGHTY!' : `TON ${this.roundPts}!`, '#ffe66b', CX, CY - 46, 2); sfx.cheer(true); }
          } else { this.phase = 'aim'; this.t = 0; }
          this.autoGoal = Math.random() < 0.3 ? [0, 0] : [rand(-1, 1), -19.7];
        }
        break;
      }
      case 'collect':                                              // pull the darts out, next round
        if (this.t > 1.6) {
          this.stuck = []; this.dart = 0; this.roundPts = 0; this.round++;
          if (this.round >= ROUNDS) this.finish(); else { this.phase = 'aim'; this.t = 0; }
        }
        break;
      case 'over':
        if (this.auto && this.t > 3) this.onClick();
        break;
    }
  }

  private finish() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.score > this.best;
    if (this.newBest) { this.best = this.score; localStorage.setItem('pg.darts.best', String(this.best)); }
    sfx.jingle(this.score >= 300);
  }

  // ---- drawing ---------------------------------------------------------------
  private drawDart(ctx: Ctx, d: Dart) {
    const k = d.flying, e = 1 - (1 - k) * (1 - k);
    const x = Math.round(CX + lerp(d.fx, d.x, e)), y = Math.round(CY + lerp(d.fy, d.y, e) - Math.sin(k * Math.PI) * 16);
    if (k < 1) {                                                   // in the air: a short dart that shrinks toward the board
      const L = Math.round(lerp(10, 2, k));
      ctx.fillStyle = '#c9c9c0'; ctx.fillRect(x, y, 1, L);
      ctx.fillStyle = '#d9463a'; ctx.fillRect(x - 1, y + L, 3, 2);
      return;
    }
    // stuck: barrel and flight seen end-on, poking out
    ctx.fillStyle = '#9a9a92'; ctx.fillRect(x, y - 1, 1, 2);
    ctx.fillStyle = '#d9463a'; ctx.fillRect(x - 1, y - 3, 3, 2);
    ctx.fillStyle = '#f2c230'; ctx.fillRect(x, y - 3, 1, 1);
  }

  /** Your forearm and hand in the bottom corner, a dart pinched ready, pointing at the board. */
  private hand(ctx: Ctx) {
    const throwing = this.phase === 'fly' && this.t < 0.25;
    const ready = this.phase === 'aim';
    // pushed forward and up on the throw, dropped away between rounds
    const k = throwing ? Math.sin((this.t / 0.25) * Math.PI) : 0;
    const ox = Math.round(-k * 14 + (ready || throwing ? 0 : 30)), oy = Math.round(-k * 22 + (ready || throwing ? Math.sin(this.now * 1.3) * 1.5 : 60));
    // drawn at double size about the hand: it is much nearer you than the board is
    ctx.save();
    ctx.translate(326 + ox, 250 + oy); ctx.scale(2, 2);
    for (let i = 0; i <= 60; i++) {                         // forearm, sleeve rolled to the elbow
      const s = i / 60, x = Math.round(lerp(26, 3, s)), y = Math.round(lerp(60, 7, s)), w = Math.round(lerp(10, 6, s));
      ctx.fillStyle = s < 0.25 ? '#3a7bd5' : '#e0ac7e'; ctx.fillRect(x - w / 2, y, w, 1);
      ctx.fillStyle = s < 0.25 ? '#2c5ea6' : '#c98f62'; ctx.fillRect(x + w / 2 - 1, y, 1, 1);
    }
    ctx.fillStyle = '#e0ac7e'; ctx.fillRect(-2, 1, 8, 7);    // back of the hand
    ctx.fillStyle = '#c98f62'; ctx.fillRect(4, 1, 2, 7); ctx.fillRect(-2, 7, 8, 1);
    ctx.fillStyle = '#e0ac7e'; ctx.fillRect(-4, -1, 3, 3);   // thumb and finger pinching the barrel
    ctx.fillStyle = '#c98f62'; ctx.fillRect(-4, 2, 3, 1);
    if (this.phase === 'aim') {                             // the dart: tip toward the board, flights toward you
      ctx.fillStyle = '#9a9a92'; ctx.fillRect(-7, -5, 1, 1); ctx.fillRect(-6, -4, 1, 1);
      ctx.fillStyle = '#c9c9c0'; ctx.fillRect(-5, -3, 2, 2);
      ctx.fillStyle = '#d9463a'; ctx.fillRect(-2, -4, 3, 1); ctx.fillRect(-1, -5, 1, 4);
      ctx.fillStyle = '#f2c230'; ctx.fillRect(-1, -4, 1, 1);
    }
    ctx.restore();
  }

  private chalk(ctx: Ctx) {
    const X = CX - 70, Y = CY - 36;
    this.rounds.forEach((r, i) => drawText(ctx, String(r), X + 8 - textWidth(String(r)) / 2, Y + i * 8, '#e9e6de'));
    if (this.phase !== 'over' && this.rounds.length < ROUNDS) drawText(ctx, String(this.roundPts), X + 8 - textWidth(String(this.roundPts)) / 2, Y + this.rounds.length * 8, '#ffe66b');
    ctx.fillStyle = '#e9e6de'; ctx.fillRect(X + 1, Y + 42, 16, 1);
    const s = String(this.score);
    drawText(ctx, s, X + 9 - textWidth(s) / 2, Y + 46, '#e9e6de');
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.bg, 0, 0);
    ctx.drawImage(this.bd, CX - R - 8, CY - R - 8);
    // lamplight on the board
    ctx.fillStyle = 'rgba(255,233,168,0.07)'; ctx.fillRect(CX - 44, CY - 44, 89, 89);
    this.chalk(ctx);
    for (const d of this.stuck) if (d.flying >= 1) this.drawDart(ctx, d);

    for (const d of this.stuck) if (d.flying < 1) this.drawDart(ctx, d);
    this.hand(ctx);

    if (this.phase === 'aim') {
      const [ax, ay] = this.cross(), X = Math.round(CX + ax), Y = Math.round(CY + ay);
      const s = scoreAt(ax, ay), hot = s.mult >= 3;
      ctx.fillStyle = '#1c1c1c';
      ctx.fillRect(X - 6, Y, 4, 1); ctx.fillRect(X + 3, Y, 4, 1); ctx.fillRect(X, Y - 6, 1, 4); ctx.fillRect(X, Y + 3, 1, 4);
      ctx.fillStyle = hot ? '#ffe66b' : '#ffffff';
      ctx.fillRect(X - 5, Y - 1, 3, 1); ctx.fillRect(X + 3, Y - 1, 3, 1); ctx.fillRect(X - 1, Y - 5, 1, 3); ctx.fillRect(X - 1, Y + 3, 1, 3);
      ctx.fillRect(X, Y, 1, 1);
    }

    // darts left this round
    for (let i = 0; i < DARTS; i++) {
      const X = HX() - 8 + i * 7, used = i < this.dart, Y0 = CY + 62;
      ctx.fillStyle = used ? '#6a6a62' : '#d9463a'; ctx.fillRect(X, Y0, 3, 2);
      ctx.fillStyle = used ? '#6a6a62' : '#c9c9c0'; ctx.fillRect(X + 1, Y0 + 2, 1, 6);
    }
    drawText(ctx, `${this.score}`, HX(), CY + 52, '#f4f1e8', { scale: 2, center: true, outline: '#1c1c1c' });
    drawText(ctx, `ROUND ${Math.min(this.round + 1, ROUNDS)}/${ROUNDS}`, HX(), CY + 74, '#e9e6de', { center: true, outline: '#1c1c1c' });
    drawMsg(ctx, this.msg, '#1c1c1c');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), CY + 88, '#ffe66b', { center: true, outline: '#1c1c1c' });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), CY + 98, '#f4f1e8', { center: true, outline: '#1c1c1c' });
    }
  }

  status(): string {
    const sc = `${this.score} pts  ·  round ${Math.min(this.round + 1, ROUNDS)}/${ROUNDS}  ·  dart ${Math.min(this.dart + 1, DARTS)}/${DARTS}`;
    if (this.phase === 'over') return `${this.score} pts  ·  best ${this.best}  ·  click to play again`;
    if (this.phase === 'aim') return `${sc}  ·  click to throw`;
    return `${sc}  ·  best ${this.best}`;
  }
}

export const dartsGame: GameEntry = {
  id: 'darts', label: 'Darts',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('behind'), new Darts()), focus: [140, 380] }],
};
