import type { Look } from '../../engine/puppet';
import { textPixels } from '../../engine/font';

export type Pt = [number, number];
type Ctx = CanvasRenderingContext2D;

export interface Drawable { key: number; draw: () => void }
export interface Spectator { x: number; y: number; z?: number; look: Look; back?: boolean }
export interface Score { runs: number; wkts: number; balls: number }

/** A place to play cricket: scenery, boundaries and who is standing around. The rules stay the same. */
export interface Venue {
  ground: HTMLCanvasElement;
  /** per pixel: 0 empty, 1 ground, 2 edge/lip, 3 building */
  mask: Uint8Array;
  inField(x: number, y: number): boolean;
  /** scoring boundary; k scales it (k < 1 is a tighter region) */
  inRope(x: number, y: number, k?: number): boolean;
  fielders: Pt[];
  spectators: Spectator[];
  kits(mode: 'bat' | 'bowl'): { field: (i: number) => Look; bat: (i: number) => Look; umpire: Look };
  bowlerEnd: 'stumps' | 'brick';
  /** solid walls the ball bounces off: beyond y < back and x < left, below this height */
  walls?: { back: number; left: number; height: number };
  bestKey: string;
  update?(dt: number): void;
  /** drawn right after the ground and any balcony spectators, before the players */
  drawBack?(ctx: Ctx, now: number, score: Score): void;
  /** depth-sorted with the players */
  props(ctx: Ctx, now: number, score: Score): Drawable[];
  /** drawn over the players (things strung high overhead) */
  drawOver?(ctx: Ctx, now: number): void;
}

/** Multiply a hex colour's brightness. */
export function shade(hex: string, k: number): string {
  const c = (i: number) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)));
  return '#' + [c(1), c(3), c(5)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/**
 * Text painted on an isometric wall. dir 1: wall running along +x (drops to the
 * right); dir -1: wall running along y (rises to the right). Skewed per glyph so
 * letters stay legible.
 */
export function wallText(ctx: Ctx, s: string, X: number, Y: number, color: string, dir: 1 | -1) {
  ctx.fillStyle = color;
  for (const [gx, gy] of textPixels(s)) ctx.fillRect(X + gx, Y + gy + dir * ((gx & ~3) >> 1), 1, 1);
}

export const SKIN = ['#e0ac7e', '#c98f62', '#a8724a', '#8a5a3a', '#f0c8a0'];
const SHIRTS = ['#c9584c', '#e8e2d0', '#6aa08c', '#e3a23c', '#7a6fb0', '#d77a9a', '#4f8fc0', '#8fb04e',
  '#e06a3a', '#f0d9a0', '#58a6a6', '#b05a7a', '#f4f1e8', '#d9c04a'];
const PANTS = ['#4a4a55', '#6b5a48', '#3a3a44', '#2f4a6a', '#7a7466', '#3f3f3f', '#8a7a5a'];
const HAIR = ['#1f1a17', '#2a211c', '#3a2a20', '#16130f'];
const CAPS = ['#d9b44a', '#c9584c', '#f4f1e8', '#4f8fc0', '#3f6a45'];
export const SAREES = ['#d6336c', '#e8a013', '#2a9d8f', '#7b3fa0', '#e4572e', '#1f7a8c', '#c2185b', '#3f8f3a'];

/** A varied everyday person. i picks the palette deterministically. */
export function person(i: number, o: Partial<Look> & { cap?: boolean } = {}): Look {
  const shirt = SHIRTS[(i * 5 + 1) % SHIRTS.length];
  const hair = HAIR[i % HAIR.length];
  const { cap, ...rest } = o;
  return {
    shirt, shade: shade(shirt, 0.8), pants: PANTS[(i * 3) % PANTS.length], skin: SKIN[(i * 2 + 1) % SKIN.length],
    hat: cap ? CAPS[i % CAPS.length] : hair, hair, ...rest,
  };
}

export function sareeWoman(i: number): Look {
  const s = SAREES[i % SAREES.length];
  const blouse = SAREES[(i + 3) % SAREES.length];
  return { shirt: blouse, shade: shade(blouse, 0.8), pants: s, skin: SKIN[(i + 1) % SKIN.length], hat: HAIR[0], hair: HAIR[0],
    skirt: s, trim: '#f2c94c', drape: s, longHair: true };
}

export function kurtaMan(i: number): Look {
  const k = ['#f4f1e8', '#e9d9a8', '#cfe0d0', '#e8c8b0'][i % 4];
  return { shirt: k, shade: shade(k, 0.82), pants: '#f1ede2', skin: SKIN[(i + 2) % SKIN.length], hat: HAIR[i % 4], hair: i % 2 ? '#9a9a9a' : HAIR[1], kurta: true };
}

export function lungiMan(i: number): Look {
  const l = ['#4f7fb0', '#7a9a5a', '#b0704f'][i % 3];
  return { shirt: '#f4f1e8', shade: '#d4d0c4', pants: l, skin: SKIN[(i + 3) % SKIN.length], hat: HAIR[2], hair: HAIR[2], skirt: l, trim: shade(l, 0.7) };
}

// formal cricket kits for the ground
const kit = (shirt: string, pants: string, hat: string) => (i: number): Look =>
  ({ shirt, shade: shade(shirt, 0.78), pants, skin: SKIN[i % 5], hat, hair: '#2a211c' });
export const blueKit = kit('#5f86bd', '#34466e', '#2c3a5e');
export const goldKit = kit('#e3be55', '#3f6a45', '#2f5236');
export const UMPIRE: Look = { shirt: '#f1efe6', shade: '#cfccc0', pants: '#2b2b2b', skin: SKIN[1], hat: '#f7f5ee', hair: '#888' };
