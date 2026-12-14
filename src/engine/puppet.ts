/**
 * Procedural pixel character, about 5x17 art pixels. Animated by pose values
 * instead of hand-drawn frames, so any game can reuse it.
 * Angles: 0 = straight down, +PI/2 = forward (facing direction), PI = straight up.
 */
export interface Look {
  shirt: string; shade: string; pants: string; skin: string; hat: string; hair: string;
  shorts?: boolean;    // bare lower legs
  skirt?: string;      // saree / lungi colour, hip to ankle
  trim?: string;       // border along the skirt hem
  drape?: string;      // sash across the torso (saree pallu)
  kurta?: boolean;     // shirt hangs to the thigh
  longHair?: boolean;
}

export interface Pose {
  step: number;    // walk cycle phase (radians)
  stride: number;  // 0 standing .. 1 full run
  armF: number;    // front arm angle
  armB: number;    // back arm angle
  crouch: number;  // pixels the body drops
  lean: number;    // pixels the upper body shifts forward
  bat: number | null; // bat angle from the front hand, or null for no bat
  thin?: boolean;  // the bat is a plain stick, one pixel wide
}

export const pose = (p: Partial<Pose> = {}): Pose =>
  ({ step: 0, stride: 0, armF: 0.15, armB: -0.15, crouch: 0, lean: 0, bat: null, ...p });

type Ctx = CanvasRenderingContext2D;

/** Bresenham line; colour chosen per step index. */
function line(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, col: (i: number) => string) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const stx = x0 < x1 ? 1 : -1, sty = y0 < y1 ? 1 : -1;
  let err = dx + dy, i = 0;
  if (!Number.isInteger(x0 + y0 + x1 + y1)) return; // non-integer input would never terminate
  for (;;) {
    ctx.fillStyle = col(i++);
    ctx.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += stx; }
    if (e2 <= dx) { err += dx; y0 += sty; }
  }
}

const BAT = '#d9b56c', BAT_SHADE = '#b28c48', HANDLE = '#4a3a2a', SHOE = '#2b2b2b';

/** The same character facing away from the viewer or toward them, instead of in profile. */
function drawFacing(ctx: Ctx, X: number, Y: number, look: Look, p: Pose, away: boolean) {
  const cr = Math.round(p.crouch), hipY = Y - 6 + cr, top = hipY - 6;
  const c = Math.cos(p.step) * p.stride;
  const l1 = Math.round(Math.max(0, c) * 2), l2 = Math.round(Math.max(0, -c) * 2);
  const leg = (x: number, lift: number) =>
    line(ctx, x, hipY, x, Y - lift, (i) => (i >= 6 - cr - lift ? SHOE : look.shorts && i >= 2 ? look.skin : look.pants));
  leg(X - 1, l1); leg(X + 1, l2);
  if (look.skirt) {
    for (let yy = hipY - 1; yy <= Y; yy++) {
      const low = yy - hipY + 1 > (Y - hipY + 1) / 2;
      ctx.fillStyle = yy === Y ? (look.trim ?? look.skirt) : look.skirt;
      ctx.fillRect(X - (low ? 2 : 1), yy, low ? 5 : 3, 1);
    }
  }
  for (let i = 0; i < (look.kurta ? 8 : 6); i++) for (let k = -1; k <= 1; k++) {
    ctx.fillStyle = i === 5 && !look.kurta ? look.pants : k === 1 ? look.shade : look.shirt;
    ctx.fillRect(X + k, top + i, 1, 1);
  }
  if (look.drape) { ctx.fillStyle = look.drape; ctx.fillRect(X - 1, top, 1, 4); ctx.fillRect(X, top, 1, 1); }
  // an arm swung forward or back is foreshortened; a raised one goes up and out
  const arm = (side: 1 | -1, ang: number) => {
    const up = Math.cos(ang) < -0.5;
    line(ctx, X + 2 * side, top + 1, X + 2 * side + (up ? side : 0), top + 1 + Math.round(Math.cos(ang) * 5),
      (i) => (i < 2 ? look.shade : look.skin));
  };
  arm(-1, p.armB); arm(1, p.armF);
  ctx.fillStyle = look.hat; ctx.fillRect(X - 1, top - 4, 3, 2);
  ctx.fillStyle = look.skin; ctx.fillRect(X - 1, top - 2, 3, 2);
  if (away) { ctx.fillStyle = look.hair; ctx.fillRect(X - 1, top - 2, 3, look.longHair ? 4 : 1); }
}

/** Draw a character with feet centred at screen pixel (X, Y). `turn` shows them from behind or in front. */
export function drawPuppet(ctx: Ctx, X: number, Y: number, f: 1 | -1, look: Look, p: Pose, turn?: 'away' | 'toward') {
  if (turn) { drawFacing(ctx, X, Y, look, p, turn === 'away'); return; }
  const cr = Math.round(p.crouch);
  const hipY = Y - 6 + cr;
  const top = hipY - 6;
  const ln = Math.round(p.lean) * f;

  const arm = (ax: number, ang: number): [number, number] => {
    const ay = top + 1;
    const ex = ax + Math.round(Math.sin(ang) * 5) * f;
    const ey = ay + Math.round(Math.cos(ang) * 5);
    line(ctx, ax, ay, ex, ey, (i) => (i < 2 ? look.shade : look.skin));
    return [ex, ey];
  };

  // back arm (behind the body)
  arm(X - 2 * f + ln, p.armB);

  // legs
  const s = Math.sin(p.step) * p.stride, c = Math.cos(p.step) * p.stride;
  const f1 = Math.round(s * 3) * f, f2 = -f1;
  const l1 = Math.round(Math.max(0, c) * 2), l2 = Math.round(Math.max(0, -c) * 2);
  const legCol = (len: number) => (i: number) => (i >= len ? SHOE : look.shorts && i >= 2 ? look.skin : look.pants);
  const len1 = Math.max(Math.abs(f1), 6 - cr - l1), len2 = Math.max(Math.abs(f2), 6 - cr - l2);
  line(ctx, X - 1, hipY, X - 1 + f1, Y - l1, legCol(len1));
  line(ctx, X + 1, hipY, X + 1 + f2, Y - l2, legCol(len2));

  if (look.skirt) {
    const y0 = hipY - 1, sway = Math.round(Math.sin(p.step) * p.stride);
    for (let yy = y0; yy <= Y; yy++) {
      const low = yy - y0 > (Y - y0) / 2;
      ctx.fillStyle = yy === Y ? (look.trim ?? look.skirt) : look.skirt;
      ctx.fillRect(X - (low ? 2 : 1) + (low ? sway : 0), yy, low ? 5 : 3, 1);
    }
  }

  // torso
  for (let i = 0; i < 6; i++) {
    const ox = i < 3 ? ln : 0;
    for (let k = -1; k <= 1; k++) {
      ctx.fillStyle = i === 5 ? look.pants : k === -f ? look.shade : look.shirt;
      ctx.fillRect(X + k + ox, top + i, 1, 1);
    }
  }

  if (look.kurta) {
    for (let i = 0; i < 3; i++) for (let k = -1; k <= 1; k++) {
      ctx.fillStyle = k === -f ? look.shade : look.shirt;
      ctx.fillRect(X + k, hipY - 1 + i, 1, 1);
    }
  }
  if (look.drape) {
    ctx.fillStyle = look.drape;
    ctx.fillRect(X - f + ln, top, 1, 1); ctx.fillRect(X + ln, top + 1, 1, 1);
    ctx.fillRect(X + f, top + 2, 1, 2); ctx.fillRect(X - f + ln, top + 1, 1, 3);
  }

  // head
  const hx = X + ln;
  ctx.fillStyle = look.hat;
  ctx.fillRect(hx - 1, top - 4, 3, 2);
  ctx.fillRect(hx + 2 * f, top - 3, 1, 1);
  ctx.fillStyle = look.skin;
  ctx.fillRect(hx - 1, top - 2, 3, 2);
  ctx.fillStyle = look.hair;
  ctx.fillRect(hx - f, top - 2, 1, look.longHair ? 4 : 1);

  // front arm, then bat
  const [ex, ey] = arm(X + 2 * f + ln, p.armF);
  if (p.bat !== null) {
    const bx = ex + Math.round(Math.sin(p.bat) * 8) * f;
    const by = ey + Math.round(Math.cos(p.bat) * 8);
    const steep = Math.abs(by - ey) >= Math.abs(bx - ex);
    if (!p.thin) line(ctx, ex + (steep ? f : 0), ey + (steep ? 0 : 1), bx + (steep ? f : 0), by + (steep ? 0 : 1),
      (i) => (i < 2 ? HANDLE : BAT_SHADE));
    line(ctx, ex, ey, bx, by, (i) => (i < 2 ? HANDLE : BAT));
  }
}

/** Soft ground shadow under a character. */
export function drawShadow(ctx: Ctx, X: number, Y: number) {
  ctx.fillStyle = 'rgba(18,30,12,0.28)';
  ctx.fillRect(X - 2, Y, 7, 1);
  ctx.fillRect(X - 1, Y + 1, 5, 1);
}
