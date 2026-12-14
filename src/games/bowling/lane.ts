/** One bowling lane: pin and ball physics (top-down circles), plus a scorecard. No drawing here. */

// lane geometry along world x (bowlers roll toward -x)
export const FOUL = 40;        // foul line
export const HEAD = -88;       // head pin
export const PIT = -107;       // past here things drop out of play
export const LW = 11;          // half the lane width
export const GUTTER = 13.5;    // outer edge of the gutter

const PIN_R = 1.3, DOWN_R = 1.5, BALL_R = 2.5;
const PIN_M = 1, BALL_M = 7;
const ROW = 4.6, GAP = 5.3;    // pin spacing along and across the lane
const SLIDE = 160;              // how quickly a fallen pin stops sliding
const KICK = 12.3;             // side walls of the pin deck

export interface Pin { x: number; y: number; vx: number; vy: number; down: boolean; gone: boolean; drop: number; ang: number }
export interface Ball { x: number; y: number; vx: number; vy: number; gutter: boolean; color: string }

export class Lane {
  pins: Pin[] = [];
  ball: Ball | null = null;
  /** seconds since the ball was released */
  rolling = 0;
  /** called on every knock: (speed of the impact, whether the ball was involved) */
  onHit: ((v: number, ball: boolean) => void) | null = null;

  constructor(public c: number) { this.rack(); }

  /** Set ten fresh pins; they lower into place. */
  rack() {
    this.pins = [];
    for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) {
      this.pins.push({ x: HEAD - r * ROW, y: this.c + (i - r / 2) * GAP, vx: 0, vy: 0, down: false, gone: false, drop: 1, ang: 0 });
    }
  }
  standing() { return this.pins.filter((p) => !p.down && !p.gone).length; }
  /** Sweep away whatever has fallen. */
  clearFallen() { this.pins = this.pins.filter((p) => !p.down && !p.gone); }

  roll(offset: number, speed: number, color: string) {
    this.ball = { x: FOUL - 1, y: this.c + offset, vx: -speed, vy: 0, gutter: Math.abs(offset) > LW, color };
    this.rolling = 0;
  }

  /** True once the ball is gone and the pins have stopped moving. */
  settled() {
    if (this.rolling > 5) return true;
    if (this.ball) return false;
    return this.pins.every((p) => !p.down || p.gone || Math.hypot(p.vx, p.vy) < 4);
  }

  step(dt: number) {
    for (const p of this.pins) if (p.drop > 0) p.drop = Math.max(0, p.drop - dt * 3);
    if (!this.ball && this.pins.every((p) => !p.down || p.gone || (p.vx === 0 && p.vy === 0))) return;
    this.rolling += dt;
    const n = 4, h = dt / n;
    for (let s = 0; s < n; s++) this.sub(h);
  }

  private sub(h: number) {
    const b = this.ball, c = this.c;
    if (b) {
      b.x += b.vx * h; b.y += b.vy * h;
      const off = b.y - c;
      if (b.x > HEAD + 6) {
        if (!b.gutter && Math.abs(off) > LW) b.gutter = true;
      } else if (!b.gutter && Math.abs(off) > KICK - BALL_R) {            // off the side wall by the pins
        b.y = c + Math.sign(off) * (KICK - BALL_R); b.vy *= -0.4;
      }
      if (b.gutter) { b.y += (c + Math.sign(off || 1) * (LW + 1.3) - b.y) * Math.min(1, h * 20); b.vy = 0; }
      if (b.x < PIT) this.ball = null;
    }
    for (const p of this.pins) {
      if (!p.down || p.gone) continue;
      p.x += p.vx * h; p.y += p.vy * h;
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 0) { const ns = Math.max(0, sp - SLIDE * h); p.vx *= ns / sp; p.vy *= ns / sp; }
      const off = p.y - c;
      if (Math.abs(off) > KICK) { p.y = c + Math.sign(off) * KICK; p.vy *= -0.5; }
      if (p.x < PIT) p.gone = true;
    }
    // ball against pins
    const ball = this.ball;
    if (ball && !ball.gutter) {
      for (const p of this.pins) {
        if (p.gone) continue;
        const v = this.collide(ball, p, BALL_R, p.down ? DOWN_R : PIN_R, BALL_M, PIN_M);
        if (v > 0) { if (!p.down) this.fall(p); this.onHit?.(v, true); }
      }
    }
    // pins against pins
    for (let i = 0; i < this.pins.length; i++) {
      const a = this.pins[i];
      if (a.gone || !a.down) continue;
      for (let j = 0; j < this.pins.length; j++) {
        const q = this.pins[j];
        if (i === j || q.gone || (q.down && j < i)) continue;
        const v = this.collide(a, q, DOWN_R, q.down ? DOWN_R : PIN_R, PIN_M, PIN_M, q.down ? 0 : 5);
        if (v > 0 && !q.down) { this.fall(q); this.onHit?.(v, false); }
      }
    }
  }

  private fall(p: Pin) { p.down = true; p.ang = Math.atan2(p.vy, p.vx); }

  /** Elastic-ish circle collision. Returns the closing speed if they hit (and were closing faster than `min`). */
  private collide(a: { x: number; y: number; vx: number; vy: number }, b: { x: number; y: number; vx: number; vy: number },
    ra: number, rb: number, ma: number, mb: number, min = 0): number {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), r = ra + rb;
    if (d >= r || d === 0) return 0;
    const nx = dx / d, ny = dy / d;
    const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (vn <= min) return 0;
    const j = 1.4 * vn / (1 / ma + 1 / mb);
    a.vx -= j / ma * nx; a.vy -= j / ma * ny;
    b.vx += j / mb * nx; b.vy += j / mb * ny;
    const push = r - d, wa = mb / (ma + mb);
    a.x -= nx * push * wa; a.y -= ny * push * wa;
    b.x += nx * push * (1 - wa); b.y += ny * push * (1 - wa);
    return vn;
  }
}

/** Standard bowling scoring over N frames, with the usual bonus balls in the last frame. */
export class Card {
  rolls: number[] = [];
  frame = 0;
  ball = 1;
  done = false;
  private first = 0;

  constructor(public frames: number) {}

  /** Record a roll. Returns whether the pins need re-racking before the next ball. */
  add(k: number): boolean {
    this.rolls.push(k);
    const last = this.frame === this.frames - 1;
    if (!last) {
      if (this.ball === 1 && k < 10) { this.first = k; this.ball = 2; return false; }
      this.frame++; this.ball = 1;
      return true;
    }
    if (this.ball === 1) { this.first = k; this.ball = 2; return k === 10; }
    if (this.ball === 2) {
      if (this.first === 10) { this.ball = 3; return k === 10; }
      if (this.first + k === 10) { this.ball = 3; return true; }
    }
    this.done = true;
    return true;
  }

  total(): number {
    let s = 0, i = 0;
    const r = this.rolls;
    for (let f = 0; f < this.frames && i < r.length; f++) {
      if (r[i] === 10) { s += 10 + (r[i + 1] ?? 0) + (r[i + 2] ?? 0); i += 1; }
      else {
        const a = r[i], b = r[i + 1] ?? 0;
        s += a + b + (a + b === 10 ? r[i + 2] ?? 0 : 0);
        i += 2;
      }
    }
    return s;
  }
}
