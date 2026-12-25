import { hash, sx, sy } from '../../engine/iso';
import { drawPuppet, drawShadow, pose, type Look } from '../../engine/puppet';
import { drawText } from '../../engine/font';

/**
 * The people watching: two rows behind a rope along the far sides of the green.
 * They turn to follow the ball, keep still while you putt, and clap, cheer or
 * hold their heads. A marshal holds up a QUIET board while you line up.
 */
export const ROPE_X = -83, ROPE_Y = -63;
export type Mood = 'clap' | 'cheer' | 'oh';

/** Rope posts, from the near left end round the far corner to the near right end. */
export const ropePosts = (): [number, number][] =>
  [[ROPE_X, 32], [ROPE_X, 14], [ROPE_X, -4], [ROPE_X, -22], [ROPE_X, -40], [-60, ROPE_Y], [-40, ROPE_Y], [-20, ROPE_Y], [0, ROPE_Y], [20, ROPE_Y], [40, ROPE_Y], [60, ROPE_Y]];

const TOPS: [string, string][] = [['#d9463a', '#b0342b'], ['#3a7bd5', '#2c5ea6'], ['#f2c230', '#c99a1e'], ['#f4f1e8', '#d4d0c4'], ['#7a5ab0', '#5e4390'], ['#e88a3a', '#c06c26'], ['#3f9c8a', '#2f7a6b'], ['#e58fa8', '#c26d87']];
const SKINS = ['#e0ac7e', '#c68d5f', '#8f5f3e', '#f0c8a0'], HAIRS = ['#3a2a20', '#1f1a18', '#6e4a2a', '#a9743a', '#b9b4aa'], CAPS = ['#f4f1e8', '#d9463a', '#34466e', '#e6d3a0'];
const LEGS = ['#34466e', '#4a4a4a', '#c9b48a', '#6e5a48'];
const pick = <T,>(a: T[], h: number) => a[Math.floor(h * a.length) % a.length];

interface Fan { x: number; y: number; look: Look; seed: number; keen: number }
function seat(): Fan[] {
  const out: Fan[] = [];
  const add = (x: number, y: number) => {
    const n = out.length, h = (k: number) => hash(n, k, 41);
    if (h(0) < 0.1) { out.push({ x, y, look: null as unknown as Look, seed: 0, keen: 0 }); return; }        // a gap here and there
    const [shirt, shade] = pick(TOPS, h(1)), hair = pick(HAIRS, h(2));
    out.push({ x: x + h(3) * 2 - 1, y: y + h(4) * 2 - 1, seed: h(5) * 6.28, keen: h(6),
      look: { shirt, shade, pants: pick(LEGS, h(7)), skin: pick(SKINS, h(8)), hair, hat: h(9) < 0.45 ? pick(CAPS, h(10)) : hair, shorts: h(11) < 0.3, longHair: h(12) < 0.4 } });
  };
  for (let x = -52; x <= 58; x += 8) add(x, -72);
  for (let y = -44; y <= 26; y += 8) add(-92, y);
  for (let x = -56; x <= 62; x += 8) add(x, -67);
  for (let y = -40; y <= 30; y += 8) add(-87, y);
  return out.filter((f) => f.look).sort((a, b) => a.x + a.y - b.x - b.y);
}

export class Gallery {
  private fans = seat();
  private mood: Mood | null = null;
  private t = 0; private now = 0; private share = 1;

  /** share: how many of them join in, 0..1. */
  react(mood: Mood, share = 1) { this.mood = mood; this.share = share; this.t = 0; }
  update(dt: number) {
    this.now += dt; this.t += dt;
    if (this.mood && this.t > (this.mood === 'oh' ? 1.2 : 2)) this.mood = null;
  }

  /** ballX: the ball's screen column, which they watch. hush: someone is lining up a putt. */
  draw(ctx: CanvasRenderingContext2D, ballX: number, hush: boolean) {
    const marshal = this.fans.reduce((a, b) => (Math.hypot(b.x - 4, b.y + 67) < Math.hypot(a.x - 4, a.y + 67) ? b : a));
    for (const f of this.fans) {
      const X = Math.round(sx(f.x, f.y)), Y = Math.round(sy(f.x, f.y)), off = ballX - X;
      const mood = f.keen <= this.share && this.t > f.seed * 0.03 ? this.mood : null;
      let hop = 0, armF = 0.12, armB = -0.12;
      const beat = Math.sin(this.now * 17 + f.seed);
      if (mood === 'cheer') { hop = Math.round(Math.abs(Math.sin(this.now * 9 + f.seed)) * 3); armF = 2.7 + beat * 0.25; armB = -2.7 + beat * 0.25; }
      else if (mood === 'clap') { armF = 1.25 + beat * 0.3; armB = 1.25 - beat * 0.3; }
      else if (mood === 'oh') { armF = 2.5; armB = 2.5; }
      else if (f.keen > 0.75) { armF = 0.9; armB = 0.7; }                                                  // arms folded
      if (f === marshal && hush) armF = 3;
      drawShadow(ctx, X, Y);
      drawPuppet(ctx, X, Y - hop, off >= 0 ? 1 : -1, f.look, pose({ armF, armB }), Math.abs(off) < 26 && mood !== 'clap' ? 'toward' : undefined);
    }
    if (hush) {
      const X = Math.round(sx(marshal.x, marshal.y)) + 2, Y = Math.round(sy(marshal.x, marshal.y)) - 17;
      ctx.fillStyle = '#6e5a48'; ctx.fillRect(X, Y - 5, 1, 7);
      ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 12, Y - 14, 25, 11);
      ctx.fillStyle = '#f4f1e8'; ctx.fillRect(X - 11, Y - 13, 23, 9);
      drawText(ctx, 'QUIET', X - 9, Y - 11, '#d9463a');
    }
  }
}
