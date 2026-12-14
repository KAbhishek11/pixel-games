/** Tiny 3x5 bitmap font so in-scene text stays pixel-exact. */
const G: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '111101101101111', P: '110101110100100',
  Q: '010101101111011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010',
  '8': '111101111101111', '9': '111101111001110',
  '!': '010010010000010', '.': '000000000000010', '-': '000000111000000', '/': '001001010100100',
  '+': '000010111010000', ':': '000010000010000', ' ': '000000000000000',
};

export const textWidth = (s: string, scale = 1) => (s.length * 4 - 1) * scale;

/** Lit pixels of a string, in glyph space (x right, y down, 5 rows). */
export function textPixels(s: string): [number, number][] {
  const out: [number, number][] = [];
  const up = s.toUpperCase();
  for (let i = 0; i < up.length; i++) {
    const g = G[up[i]] ?? G[' '];
    for (let p = 0; p < 15; p++) if (g[p] === '1') out.push([i * 4 + (p % 3), (p / 3) | 0]);
  }
  return out;
}

/** On touch screens the prompts say tap, not click. */
export const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function drawText(
  ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string,
  opts: { scale?: number; outline?: string; center?: boolean } = {},
) {
  const k = opts.scale ?? 1;
  if (TOUCH) s = s.replace('CLICK', 'TAP');
  const px = textPixels(s);
  x = Math.round(opts.center ? x - textWidth(s, k) / 2 : x);
  y = Math.round(y);
  if (opts.outline) {
    ctx.fillStyle = opts.outline;
    for (const [gx, gy] of px) ctx.fillRect(x + gx * k - 1, y + gy * k - 1, k + 2, k + 2);
  }
  ctx.fillStyle = color;
  for (const [gx, gy] of px) ctx.fillRect(x + gx * k, y + gy * k, k, k);
}
